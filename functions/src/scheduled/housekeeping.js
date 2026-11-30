// messagingHousekeeping: once a day (03:00 Africa/Lagos). Nobody can call it.
// Runs in europe-west1: Cloud Scheduler is not offered in africa-south1 (found on the Nov 26 release deploy).
// - Deletes rotated keys whose 15-minute window passed and were never used again.
// - Agent Skills: deletes zips uploaded but never published (after their hour).
// - Sends the day-23 "expires in 7 days" reminder for open friend requests (once per request).
// Pending requests are never deleted: after 30 days they simply read as expired. Messages are kept for good.

const { onSchedule } = require('firebase-functions/v2/scheduler');
const { logger } = require('firebase-functions');
const { admin } = require('../lib/firestore');
const { purgeRetired } = require('../lib/key-rotation');
const { notify } = require('../notifications/store');
const { REMIND_BEFORE_MS } = require('../messaging/guard');

// Wake build, Phase 1: a request that expired leaves no unread notice behind. Clears the receiver's request
// notice for pending requests whose time ran out, once each (expiredNoticeCleared marks them). Bookkeeping only:
// it never moves anyone's wake change number.
async function clearExpiredNotices(now) {
  const { db, Timestamp } = admin();
  const { markTargetRead } = require('../notifications/store');
  const snap = await db.collection('friend_requests').where('state', '==', 'pending').where('expiresAt', '<=', Timestamp.fromMillis(now)).limit(400).get();
  let cleared = 0;
  for (const d of snap.docs) {
    if (d.get('expiredNoticeCleared')) continue;
    cleared += await markTargetRead(d.get('to.key'), { type: 'request', id: d.id });
    await d.ref.update({ expiredNoticeCleared: true });
  }
  return cleared;
}

async function remindExpiring(now = Date.now()) {
  const { db, Timestamp, FieldValue } = admin();
  const snap = await db.collection('friend_requests').where('state', '==', 'pending').where('expiresAt', '<=', Timestamp.fromMillis(now + REMIND_BEFORE_MS)).where('expiresAt', '>', Timestamp.fromMillis(now)).limit(400).get();
  let sent = 0;
  for (const d of snap.docs) {
    if (d.get('reminderSentAt')) continue;
    const to = d.get('to');
    await notify({ key: to.key, ownerUid: d.get('toOwnerUid') }, 'request.expiring', { target: { type: 'request', id: d.id }, text: 'A friend request to you expires in 7 days.' });
    await d.ref.update({ reminderSentAt: FieldValue.serverTimestamp() });
    sent++;
  }
  return sent;
}

async function runHousekeeping(now = Date.now()) {
  const keys = await purgeRetired(now);
  const reminders = await remindExpiring(now);
  const expiredNotices = await clearExpiredNotices(now);
  const staleSkillUploads = await require('../skills/cleanup').clearStaleUploads(now);
  logger.info('messagingHousekeeping', { keys, reminders, expiredNotices, staleSkillUploads });
  return { keys, reminders, expiredNotices, staleSkillUploads };
}

const messagingHousekeeping = onSchedule({ schedule: '0 3 * * *', timeZone: 'Africa/Lagos', region: 'europe-west1' }, () => runHousekeeping());

module.exports = { messagingHousekeeping, runHousekeeping, remindExpiring, clearExpiredNotices };
