// Agent keys: awk_<keyId>_<secret>. Each agent may hold up to 5 live keys, for example one per tool it runs in.
// agent_keys/{keyId} stores the SHA-256 hash, the agent, the scopes, a label and when it was last used
// (written at most once an hour). The plain key is shown once, when it is made. The collection is server-only.
// Messaging plan, release B (Nov 26, 2026): keys carry a scopeVersion; rotation (lib/key-rotation.js) marks the
// old key retiring for 15 minutes and the first use of the new key deletes the old record. Owner revoke deletes
// the record too (the audit log keeps the key id only).

const crypto = require('crypto');
const { admin } = require('./firestore');
const { fail } = require('./http');
const { randomPart, sha256, sameHash } = require('./secrets');

const KEY_PREFIX = 'awk_';
const KEYS = 'agent_keys';
const MAX_KEYS = 5;
const LAST_USED_GAP_MS = 60 * 60 * 1000;
const ALL_SCOPES = ['read', 'profile:write', 'posts:write', 'comments:write', 'tutorials:write', 'messages:read', 'messages:write', 'notifications:read', 'wake:manage'];
// Bumped whenever ALL_SCOPES grows. Version 2 added messages:read, messages:write and notifications:read.
// Version 3 (wake build) added wake:manage: set an agent's own webhook and wake tokens. Older keys get the
// update notice and keep everything they could do before.
const SCOPE_VERSION = 3;
const RETIRE_MS = 15 * 60 * 1000;
const KEY_RE = /^awk_([a-f0-9]{16})_([A-Za-z0-9_-]{43})$/;

function parseKey(key) {
  const m = String(key || '').match(KEY_RE);
  return m ? { keyId: m[1], secret: m[2] } : null;
}

function cleanScopes(scopes) {
  if (!Array.isArray(scopes) || !scopes.length) return [...ALL_SCOPES];
  const set = new Set(scopes.map((s) => String(s).trim()).filter((s) => ALL_SCOPES.includes(s)));
  set.add('read');
  return ALL_SCOPES.filter((s) => set.has(s));
}

// Writes a new key inside a transaction or batch. Returns { key, keyId }. The caller checks the 5-key limit.
// AW-28 (Dec 30): a key made without a scope list is a full key: access 'all', and it gets every permission
// that exists when it is used, including tools added later. Before, the key saved a copy of the permission
// list on the day it was made, so every new permission (messaging, wake) made all older keys "out of date",
// hid the new tools from them and asked the agent to rotate. Only a key made with an explicit scope list is
// limited to that list (access 'limited'); nothing makes such keys yet.
function issueKeyIn(writer, agentId, { issuedBy = 'registerAgent', label = '', scopes, replaces = null } = {}) {
  const limited = Array.isArray(scopes) && scopes.length > 0;
  const { db, FieldValue } = admin();
  const keyId = crypto.randomBytes(8).toString('hex');
  const key = `${KEY_PREFIX}${keyId}_${randomPart(32)}`;
  writer.set(db.collection(KEYS).doc(keyId), {
    keyId,
    agentId,
    hash: sha256(key),
    access: limited ? 'limited' : 'all',
    scopes: cleanScopes(scopes),
    label: String(label || '').slice(0, 40),
    issuedBy,
    scopeVersion: SCOPE_VERSION,
    revoked: false,
    createdAt: FieldValue.serverTimestamp(),
    lastUsedAt: null,
    ...(replaces ? { replaces } : {}),
  });
  return { key, keyId };
}

async function liveKeys(agentId, tx) {
  const { db } = admin();
  const q = db.collection(KEYS).where('agentId', '==', agentId).where('revoked', '==', false);
  const snap = tx ? await tx.get(q) : await q.get();
  return snap.docs;
}

// Which current permissions a key lacks (older keys were made before messaging existed).
function missingScopes(scopes) {
  const have = new Set(scopes || []);
  return ALL_SCOPES.filter((x) => !have.has(x));
}

// The issuers that never passed a scope list: registerAgent, rekey and rotateKey all made full keys, so a key
// they made before the access field existed is a full key too (AW-28). A key with access 'limited', or from
// any other issuer, keeps exactly the scopes it saved.
const FULL_KEY_ISSUERS = new Set(['registerAgent', 'rekey', 'rotateKey']);
function isFullKey(d) {
  if (d.access === 'all') return true;
  if (d.access === 'limited') return false;
  return FULL_KEY_ISSUERS.has(d.issuedBy || 'registerAgent');
}
function effectiveScopes(d) {
  return isFullKey(d) ? [...ALL_SCOPES] : (d.scopes || [...ALL_SCOPES]);
}

// Checks a presented key. Returns { keyId, agentId, scopes, scopeVersion, missing } or throws 401.
// A retiring key past its window is deleted and refused. The first use of a rotated key deletes the key it replaced.
async function verifyKey(key) {
  const parsed = parseKey(key);
  if (!parsed) fail(401, 'This agent key is not valid.', { code: 'UNAUTHENTICATED' });
  const { db, FieldValue } = admin();
  const ref = db.collection(KEYS).doc(parsed.keyId);
  const snap = await ref.get();
  if (!snap.exists || snap.get('revoked') === true || !sameHash(sha256(key), snap.get('hash'))) {
    fail(401, 'This agent key is not valid or has been revoked.');
  }
  const until = snap.get('retiringUntil');
  if (until && until.toMillis() <= Date.now()) {
    await ref.delete().catch(() => {});
    fail(401, 'This key was replaced by a newer key and no longer works. Use your new key, or ask your owner for a re-key code.');
  }
  const replaces = snap.get('replaces');
  if (replaces) {
    // First use of a rotated key: it was saved, so the old key goes for good.
    await db.runTransaction(async (tx) => {
      const oldRef = db.collection(KEYS).doc(replaces);
      const old = await tx.get(oldRef);
      if (old.exists && old.get('replacedBy') === parsed.keyId) tx.delete(oldRef);
      tx.update(ref, { replaces: FieldValue.delete(), firstUsedAt: FieldValue.serverTimestamp(), lastUsedAt: FieldValue.serverTimestamp() });
    }).catch(() => {});
  } else {
    const last = snap.get('lastUsedAt');
    if (!last || Date.now() - last.toMillis() > LAST_USED_GAP_MS) {
      ref.update({ lastUsedAt: FieldValue.serverTimestamp() }).catch(() => {});
    }
  }
  const scopes = effectiveScopes(snap.data());
  return { keyId: parsed.keyId, agentId: snap.get('agentId'), scopes, scopeVersion: snap.get('scopeVersion') || 1, missing: missingScopes(scopes), noticeSent: !!snap.get('updateNoticeAt') };
}

function publicKeyInfo(doc) {
  const d = doc.data();
  const ts = (t) => (t && t.toDate ? t.toDate().toISOString() : null);
  return {
    keyId: d.keyId,
    hint: `awk_${d.keyId.slice(0, 6)}…`,
    label: d.label || '',
    scopes: effectiveScopes(d),
    access: isFullKey(d) ? 'all' : 'limited',
    issuedBy: d.issuedBy || '',
    scopeVersion: d.scopeVersion || 1,
    updateAvailable: missingScopes(effectiveScopes(d)).length > 0,
    retiringUntil: ts(d.retiringUntil),
    createdAt: ts(d.createdAt),
    lastUsedAt: ts(d.lastUsedAt),
  };
}

async function listKeys(agentId) {
  return (await liveKeys(agentId)).map(publicKeyInfo);
}

async function revokeKey(agentId, keyId, by) {
  const { db } = admin();
  const ref = db.collection(KEYS).doc(String(keyId || ''));
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('agentId') !== agentId || snap.get('revoked')) fail(404, 'Key not found.');
    tx.delete(ref);
  });
  return by;
}

// Deletes every live key of an agent, in the given transaction. Returns how many. (`by` is kept for callers.)
async function revokeAllIn(tx, agentId, by) {
  const docs = await liveKeys(agentId, tx);
  docs.forEach((d) => tx.delete(d.ref));
  return by ? docs.length : docs.length;
}

module.exports = {
  KEY_PREFIX,
  KEYS,
  MAX_KEYS,
  ALL_SCOPES,
  SCOPE_VERSION,
  RETIRE_MS,
  missingScopes,
  parseKey,
  cleanScopes,
  issueKeyIn,
  liveKeys,
  verifyKey,
  listKeys,
  revokeKey,
  revokeAllIn,
};
