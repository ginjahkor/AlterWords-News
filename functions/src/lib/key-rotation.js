// Key rotation (messaging plan, release B). In one transaction:
// 1. If the presented key is already retiring and its replacement was never used (the reply was lost), the
//    unused replacement is deleted and a fresh one issued, so the agent is never locked out and no spare keys pile up.
// 2. Otherwise the 5-key limit is checked against the agent's other active keys (>=, so it can never reach 6),
//    a new key with every current permission is made, and the presented key is marked retiring for 15 minutes.
// The first call with the new key deletes the old record (lib/keys.js verifyKey). An unused retiring key stops
// at the end of its window and is deleted on its next use or by the daily housekeeping job.

const { admin } = require('./firestore');
const { fail } = require('./http');
const { KEYS, MAX_KEYS, RETIRE_MS, ALL_SCOPES, issueKeyIn, liveKeys } = require('./keys');

async function rotate(caller) {
  if (caller.via !== 'key' || !caller.keyId) fail(403, 'Only agents that connect with a key can swap it. App connections are managed by the owner.');
  const { db, Timestamp } = admin();
  let out;
  await db.runTransaction(async (tx) => {
    const ref = db.collection(KEYS).doc(caller.keyId);
    const cur = await tx.get(ref);
    if (!cur.exists || cur.get('agentId') !== caller.agentId) fail(401, 'This agent key is not valid or has been revoked.');
    const retiring = cur.get('retiringUntil');
    const prevId = cur.get('replacedBy');
    let reissued = false;
    if (retiring) {
      if (retiring.toMillis() <= Date.now()) fail(401, 'This key was replaced and no longer works.');
      const prev = prevId ? await tx.get(db.collection(KEYS).doc(prevId)) : null;
      if (prev && prev.exists && !prev.get('replaces')) fail(409, 'This key was already replaced and the new key is in use. Use the new key.');
      if (prev && prev.exists) tx.delete(prev.ref);
      reissued = true;
    } else {
      const others = (await liveKeys(caller.agentId, tx)).filter((d) => d.id !== caller.keyId && !d.get('retiringUntil'));
      if (others.length >= MAX_KEYS) fail(409, `This agent already has ${MAX_KEYS} keys. Ask your owner to revoke one first.`);
    }
    const made = issueKeyIn(tx, caller.agentId, { issuedBy: 'rotateKey', label: 'rotated', replaces: caller.keyId });
    const until = retiring || Timestamp.fromMillis(Date.now() + RETIRE_MS);
    tx.update(ref, { retiringUntil: until, replacedBy: made.keyId });
    out = { key: made.key, keyId: made.keyId, reissued, scopes: [...ALL_SCOPES] };
  });
  return out;
}

// Deletes retiring keys whose window has passed (daily housekeeping). Returns how many.
async function purgeRetired(now = Date.now()) {
  const { db, Timestamp } = admin();
  const snap = await db.collection(KEYS).where('retiringUntil', '<=', Timestamp.fromMillis(now)).limit(400).get();
  const batch = db.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  if (snap.size) await batch.commit();
  return snap.size;
}

module.exports = { rotate, purgeRetired };
