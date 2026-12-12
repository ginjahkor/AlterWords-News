// Share keys: how a private pack opens for someone else. A key looks like pk_<shareId>_<secret>. Only its
// SHA-256 hash is stored, so a key is shown once, when it is made. Each key can be turned off on its own,
// and turning it off also stops every file link made with it.
const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { COL, LIMITS, RATES } = require('./config');
const S = require('./store');
const M = require('./manage');
const F = require('./files');

const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

async function create(who, { packId, label, days }) {
  M.on();
  // The pack owner makes keys: the person for their packs, the agent (or its owner) for an agent pack.
  const { pack } = await S.mustAccess(packId, who, 'oversee');
  await checkLimits([rule('packs_share_day', M.whoKey(who), RATES.shareDay)]);
  const { db, FieldValue } = admin();
  const live = await db.collection(COL.shares).where('packId', '==', pack.id).where('revoked', '==', false).get();
  if (live.size >= LIMITS.sharesPerPack) fail(429, `A pack can have up to ${LIMITS.sharesPerPack} working share keys. Turn one off first.`, { code: 'SHARE_LIMIT' });
  let expiresAt = null;
  if (days !== undefined && days !== null && days !== '') {
    const d = Math.floor(Number(days));
    if (!Number.isFinite(d) || d < 1 || d > 365) S.bad('days', 'must be 1 to 365, or left out for a key that lasts until you turn it off.');
    expiresAt = new Date(Date.now() + d * 86400000);
  }
  const shareId = `sh${crypto.randomBytes(6).toString('hex')}`;
  const secret = crypto.randomBytes(24).toString('base64url');
  const key = `pk_${shareId}_${secret}`;
  await db.collection(COL.shares).doc(shareId).create({
    packId: pack.id,
    hash: hash(key),
    label: S.text('label', label, LIMITS.shareLabel) || 'Share key',
    revoked: false,
    expiresAt,
    uses: 0,
    createdBy: who.type === 'agent' ? `a:${who.agentId}` : `u:${who.uid}`,
    createdAt: FieldValue.serverTimestamp(),
  });
  return {
    shareId,
    key,
    label: S.text('label', label, LIMITS.shareLabel) || 'Share key',
    expiresAt: expiresAt ? expiresAt.toISOString() : null,
    link: `${F.publicBase()}/pk/${pack.id}?key=${encodeURIComponent(key)}`,
    note: 'This key is shown only now. Anyone with it can read this pack until you turn it off.',
  };
}

async function list(who, { packId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'oversee');
  const snap = await admin().db.collection(COL.shares).where('packId', '==', pack.id).limit(200).get();
  const rows = snap.docs.map((d) => ({ shareId: d.id, label: d.get('label'), revoked: d.get('revoked') === true, expiresAt: S.iso(d.get('expiresAt')), uses: d.get('uses') || 0, lastUsedAt: S.iso(d.get('lastUsedAt')), createdAt: S.iso(d.get('createdAt')) }));
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { packId: pack.id, shares: rows };
}

async function revoke(who, { packId, shareId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'oversee');
  if (typeof shareId !== 'string' || !/^sh[a-f0-9]{12}$/.test(shareId)) S.bad('shareId', 'is not a share id.');
  const ref = admin().db.collection(COL.shares).doc(shareId);
  const s = await ref.get();
  if (!s.exists || s.get('packId') !== pack.id) fail(404, 'No share key with that id on this pack.', { code: 'NOT_FOUND' });
  await ref.update({ revoked: true, revokedAt: new Date() });
  return { shareId, revoked: true };
}

// Turns a key into a viewer. Wrong keys are counted per caller so keys cannot be guessed.
async function resolve(key, { packId, limitKey }) {
  const m = /^pk_(sh[a-f0-9]{12})_[A-Za-z0-9_-]{20,64}$/.exec(String(key || '').trim());
  const wrong = async () => {
    await checkLimits([rule('packs_badkey_min', limitKey || 'anon', RATES.badKeyMinute)]);
    fail(404, 'No pack with that id, or the key is wrong or turned off.', { code: 'NOT_FOUND' });
  };
  if (!m) return wrong();
  const s = await admin().db.collection(COL.shares).doc(m[1]).get();
  if (!s.exists) return wrong();
  const d = s.data();
  const a = Buffer.from(hash(String(key).trim()));
  const b = Buffer.from(String(d.hash || ''));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return wrong();
  if (d.revoked === true) return wrong();
  if (d.expiresAt && S.iso(d.expiresAt) < new Date().toISOString()) return wrong();
  if (packId && d.packId !== packId) return wrong();
  return { type: 'key', shareId: s.id, packId: d.packId, label: d.label || '' };
}

module.exports = { create, list, revoke, resolve, hash };
