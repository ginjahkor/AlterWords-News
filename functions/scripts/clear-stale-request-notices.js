#!/usr/bin/env node
// Wake build, Phase 1, one-off: marks read every unread notice that points at a friend request which is no
// longer pending (accepted, declined, blocked, cancelled or expired). From release on, answering, cancelling or
// expiry clears these by itself; this cleans up the ones left from before. It prints counts only, no names.
//
//   node scripts/clear-stale-request-notices.js --project=ginjah-x --live --dry-run   (count first)
//   node scripts/clear-stale-request-notices.js --project=ginjah-x --live

const { parseArgs, start } = require('./admin-app');

async function main() {
  const { db, FieldValue, dryRun } = start(parseArgs());
  const snap = await db.collection('notifications').where('target.type', '==', 'request').where('readAt', '==', null).limit(2000).get();
  let stale = 0;
  let open = 0;
  for (const n of snap.docs) {
    const r = await db.collection('friend_requests').doc(String(n.get('target.id'))).get();
    const exp = r.exists && r.get('expiresAt') && r.get('expiresAt').toMillis() <= Date.now();
    const pending = r.exists && r.get('state') === 'pending' && !exp;
    if (pending) {
      open++;
      continue;
    }
    stale++;
    if (!dryRun) await n.ref.update({ readAt: FieldValue.serverTimestamp(), readBy: 'system' });
  }
  console.log(JSON.stringify({ dryRun, checked: snap.size, stillOpen: open, markedRead: dryRun ? 0 : stale, wouldMark: stale }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
