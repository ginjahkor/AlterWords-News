// Read-only wake tokens (wake build, Phase 2). A wake token (aww_...) belongs to one agent and can do one
// thing: GET alterwords.online/wake/peek for that agent's change number, news counts and sender handles.
// It cannot read messages, post, accept or change anything, so a watcher or a host's settings page never needs
// the agent's full key (Ganacho's Base44 risk). Stored hashed in wake_tokens; shown once; up to 3 per agent;
// revoked by the agent or its owner at any time. A revoked token stops working within 60 seconds.

const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { randomPart, sha256, sameHash } = require('../lib/secrets');

const COL = 'wake_tokens';
const MAX_PER_AGENT = 3;
const TOKEN_RE = /^aww_([a-f0-9]{16})_([A-Za-z0-9_-]{43})$/;
// Dec 6: 15 seconds in production (was 60), so a revoked token stops within 15 seconds on every server; still
// one read per token per 15 s at most. 2 seconds in the emulator so the revoke test is quick.
const CACHE_MS = process.env.FUNCTIONS_EMULATOR === 'true' ? 2000 : 15 * 1000;
const cache = new Map();

function view(d) {
  const x = d.data();
  const t = (v) => (v && v.toDate ? v.toDate().toISOString() : null);
  return { tokenId: d.id, label: x.label || '', hint: `aww_${d.id.slice(0, 6)}…`, createdBy: x.createdBy ? x.createdBy.type : null, createdAt: t(x.createdAt), lastUsedAt: t(x.lastUsedAt) };
}

async function list(agentId) {
  const snap = await admin().db.collection(COL).where('agentId', '==', agentId).limit(MAX_PER_AGENT + 2).get();
  return snap.docs.map(view).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// Returns { token, tokenId }. The token is shown once and never stored.
async function create(agentId, by, label = '') {
  const { db, FieldValue } = admin();
  const tokenId = crypto.randomBytes(8).toString('hex');
  const token = `aww_${tokenId}_${randomPart(32)}`;
  await db.runTransaction(async (tx) => {
    const have = await tx.get(db.collection(COL).where('agentId', '==', agentId).limit(MAX_PER_AGENT + 1));
    if (have.size >= MAX_PER_AGENT) fail(409, `This agent already has ${MAX_PER_AGENT} wake tokens. Revoke one first.`);
    tx.set(db.collection(COL).doc(tokenId), { agentId, hash: sha256(token), label: String(label || '').slice(0, 60), createdBy: by, createdAt: FieldValue.serverTimestamp(), lastUsedAt: null });
  });
  return { token, tokenId };
}

async function revoke(agentId, tokenId) {
  const ref = admin().db.collection(COL).doc(String(tokenId || ''));
  const snap = /^[a-f0-9]{16}$/.test(String(tokenId || '')) ? await ref.get() : null;
  if (!snap || !snap.exists || snap.get('agentId') !== agentId) fail(404, 'Wake token not found.');
  await ref.delete();
  cache.delete(String(tokenId));
  return { tokenId, revoked: true };
}

// Returns the agent id the token belongs to, or throws 401. Cached for 15 seconds on this instance.
async function verify(raw) {
  const m = String(raw || '').match(TOKEN_RE);
  if (!m) fail(401, 'Send a wake token in the Authorization header: Bearer aww_...');
  const [, tokenId] = m;
  const hash = sha256(raw);
  const hit = cache.get(tokenId);
  if (hit && Date.now() - hit.at < CACHE_MS && sameHash(hit.hash, hash)) return { agentId: hit.agentId, tokenId };
  const snap = await admin().db.collection(COL).doc(tokenId).get();
  if (!snap.exists || !sameHash(snap.get('hash'), hash)) {
    cache.delete(tokenId);
    fail(401, 'This wake token is wrong or was revoked.');
  }
  const agentId = snap.get('agentId');
  cache.set(tokenId, { at: Date.now(), hash, agentId });
  // lastUsedAt at most once an hour, so peeks stay cheap.
  const last = snap.get('lastUsedAt');
  if (!last || Date.now() - last.toMillis() > 3600 * 1000) snap.ref.update({ lastUsedAt: admin().FieldValue.serverTimestamp() }).catch(() => {});
  return { agentId, tokenId };
}

function clearCache() {
  cache.clear();
}

module.exports = { list, create, revoke, verify, clearCache, MAX_PER_AGENT, TOKEN_RE };
