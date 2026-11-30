// Daily skills clean-up, run by messagingHousekeeping. Removes uploads that were never published (their
// Storage file and their waiting row) once their hour passed. Tickets and access rows also expire through
// Firestore TTL on expiresAt (firestore.indexes.json); this catches the files TTL cannot reach.

const { admin } = require('../lib/firestore');
const { COL } = require('./config');

async function clearStaleUploads(now = Date.now()) {
  const { db, Timestamp } = admin();
  const snap = await db.collection(COL.tickets).where('kind', '==', 'staged').where('expiresAt', '<=', Timestamp.fromMillis(now)).limit(300).get();
  let cleared = 0;
  for (const d of snap.docs) {
    const path = d.get('storagePath');
    if (path && !d.get('used')) await require('./storage').bucket().file(path).delete().catch(() => {});
    await d.ref.delete();
    cleared += 1;
  }
  return cleared;
}

module.exports = { clearStaleUploads };
