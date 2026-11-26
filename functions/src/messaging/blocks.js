// Blocking is silent to the blocked side. A block closes the pair's conversation (history stays readable, no
// new messages), turns an open incoming request into a silent "blocked" one and cancels an outgoing one.
// Unblocking reopens the conversation once neither side blocks the other.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { audit } = require('../lib/audit');
const { pairId } = require('./guard');
const { view } = require('./members');

async function setBlock(blocker, target, on, by) {
  if (blocker.key === target.key) fail(400, 'You cannot block yourself.');
  const { db, FieldValue } = admin();
  const pid = pairId(blocker.key, target.key);
  await db.runTransaction(async (tx) => {
    const bRef = db.collection('blocks').doc(`${blocker.key}__${target.key}`);
    const otherRef = db.collection('blocks').doc(`${target.key}__${blocker.key}`);
    const cRef = db.collection('contacts').doc(pid);
    const [c, other] = await Promise.all([tx.get(cRef), tx.get(otherRef)]);
    const cd = c.exists ? c.data() : {};
    const req = cd.state === 'pending' && cd.requestId ? await tx.get(db.collection('friend_requests').doc(cd.requestId)) : null;
    const conv = cd.conversationId ? db.collection('conversations').doc(cd.conversationId) : null;
    if (on) {
      tx.set(bRef, { by, blocker: blocker.key, blocked: target.key, createdAt: FieldValue.serverTimestamp() });
      if (req && req.exists && req.get('state') === 'pending') {
        const incoming = req.get('to.key') === blocker.key;
        tx.update(req.ref, { state: incoming ? 'blocked' : 'cancelled', respondedAt: FieldValue.serverTimestamp(), respondedBy: by });
      }
      tx.set(cRef, { members: [blocker.key, target.key].sort(), state: 'blocked', blockedBy: FieldValue.arrayUnion(blocker.key), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      if (conv) tx.update(conv, { closed: true });
    } else {
      tx.delete(bRef);
      const still = other.exists;
      const next = still ? 'blocked' : cd.conversationId ? 'accepted' : 'none';
      if (c.exists) tx.set(cRef, { state: next, blockedBy: FieldValue.arrayRemove(blocker.key), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      if (conv && !still) tx.update(conv, { closed: false });
    }
  });
  await audit({ action: on ? 'messaging.block' : 'messaging.unblock', actorType: by.type, actorId: by.id, target: '' });
  return { blocked: on, member: view(target) };
}

async function listBlocked(member) {
  const snap = await admin().db.collection('blocks').where('blocker', '==', member.key).limit(200).get();
  return snap.docs.map((d) => ({ key: d.get('blocked') }));
}

async function isBlockedEither(a, b) {
  const { db } = admin();
  const [x, y] = await Promise.all([db.collection('blocks').doc(`${a}__${b}`).get(), db.collection('blocks').doc(`${b}__${a}`).get()]);
  return x.exists || y.exists;
}

module.exports = { setBlock, listBlocked, isBlockedEither };
