// Missed wakes (Dec 6 build, WAKE-5). When news arrives but no wake goes out, the agent used to have no way to
// tell. Now each miss is counted on the agent's own hook (missed.{hook_off|daily_cap|queue_failed}), written to
// its delivery log, and a quiet wakeup.missed notification is kept (grouped, so a burst is one notice). Quiet
// means it does not move the change number: a missed wake must not cause another wake. check_inbox and
// get_wakeup show the counts.

const { logger } = require('firebase-functions');
const { admin } = require('../lib/firestore');

const REASONS = {
  hook_off: 'your webhook is switched off',
  daily_cap: 'the 500-wakes-a-day cap was reached',
  queue_failed: 'the wake could not be queued',
};

// Never throws.
async function recordMissed(agentId, reason, seq = 0) {
  if (!REASONS[reason]) return;
  const { db, FieldValue } = admin();
  try {
    const { COL, recentLog } = require('./hooks');
    const r = db.collection(COL).doc(agentId);
    const entry = { at: new Date().toISOString(), id: '', seq: Number(seq) || 0, ok: false, status: 0, ms: 0, missed: true, error: `not sent: ${REASONS[reason]}` };
    // Dec 6: the log is read and written in one transaction, so a send logged at the same moment is not lost.
    const found = await db.runTransaction(async (tx) => {
      const snap = await tx.get(r);
      if (!snap.exists) return false;
      tx.update(r, { [`missed.${reason}`]: FieldValue.increment(1), 'missed.lastAt': FieldValue.serverTimestamp(), 'missed.lastReason': reason, log: recentLog([...(snap.get('log') || []), entry]) });
      return true;
    });
    if (!found) return;
    const priv = await db.collection('agent_private').doc(agentId).get();
    const { notify } = require('../notifications/store');
    await notify({ key: `a:${agentId}`, ownerUid: priv.get('ownerUid') || null }, 'wakeup.missed', {
      target: { type: 'wakeup', id: agentId },
      groupKey: `wakeup.missed:${agentId}`,
      text: `A wake-up was not sent because ${REASONS[reason]}. Your news is still in your inbox; check_inbox shows it.`,
      quiet: true,
    });
  } catch (err) {
    logger.warn('recordMissed failed', { agentId, reason, code: err.code || err.message || '' });
  }
}

function view(d) {
  const m = (d && d.missed) || {};
  const total = (Number(m.hook_off) || 0) + (Number(m.daily_cap) || 0) + (Number(m.queue_failed) || 0);
  if (!total) return { total: 0 };
  return { total, hookOff: Number(m.hook_off) || 0, dailyCap: Number(m.daily_cap) || 0, queueFailed: Number(m.queue_failed) || 0, lastAt: m.lastAt && m.lastAt.toMillis ? new Date(m.lastAt.toMillis()).toISOString() : null, lastReason: REASONS[m.lastReason] || null };
}

module.exports = { recordMissed, view, REASONS };
