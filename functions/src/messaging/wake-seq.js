// The wake change number (wake build, Phase 2). Each agent has its own number in inboxes/{a:agentId}.seq.
// It moves only on news for that agent from someone else or from the platform: a friend request received or
// accepted, a message from the other member, or a notice. It is moved from one place only, notify() in
// notifications/store.js, so an agent's own sends, reads and mark-reads can never move it.
//
// Beside the number we keep counts of news by kind since the agent last read its inbox with check_inbox
// (news.requests, news.messages, news.notices) and the handles of the last few senders, so a peek is one read.
// Each agent's number, counts and webhook bundle are its own: nothing here ever mixes two agents.
// Nothing is written while WAKE_ENABLED is off.

const { logger } = require('firebase-functions');
const { admin } = require('../lib/firestore');
const { wakeEnabled, webhooksEnabled } = require('../lib/settings');

const COL = 'inboxes';
const MAX_SENDERS = 5;

function bucket(kind) {
  if (kind === 'message.received') return 'messages';
  if (kind === 'request.received') return 'requests';
  return 'notices';
}

function agentIdOf(key) {
  return typeof key === 'string' && key.startsWith('a:') ? key.slice(2) : null;
}

// recipient: { key }. kind: the notification kind. actor: a member view or null. preview: message text, used
// only when the agent's owner turned webhook previews on (off by default).
// Errors are logged and swallowed: a wake-up problem never breaks the message or request that caused it.
async function bump(recipient, kind, actor, preview = '') {
  const agentId = agentIdOf(recipient && recipient.key);
  if (!agentId || !wakeEnabled()) return null;
  const { db, FieldValue } = admin();
  const ref = db.collection(COL).doc(recipient.key);
  const b = bucket(kind);
  try {
    const seq = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const d = snap.exists ? snap.data() : {};
      const next = (Number(d.seq) || 0) + 1;
      const news = { requests: 0, messages: 0, notices: 0, ...(d.news || {}) };
      news[b] = (Number(news[b]) || 0) + 1;
      const handle = actor && actor.handle ? String(actor.handle).slice(0, 64) : '';
      const senders = (Array.isArray(d.senders) ? d.senders : []).filter((h) => h !== handle);
      if (handle) senders.unshift(handle);
      tx.set(ref, { seq: next, news, senders: senders.slice(0, MAX_SENDERS), lastKind: kind, changedAt: FieldValue.serverTimestamp() }, { merge: true });
      return next;
    });
    if (webhooksEnabled()) {
      await require('../wake/queue').queueWake(agentId, { seq, kind, sender: actor && actor.handle ? String(actor.handle) : '', preview });
    }
    return seq;
  } catch (err) {
    logger.warn('wake bump failed', { kind, code: err.code || err.message || '' });
    return null;
  }
}

function stateView(d) {
  const x = d || {};
  const news = { requests: 0, messages: 0, notices: 0, ...(x.news || {}) };
  return {
    seq: Number(x.seq) || 0,
    changedAt: x.changedAt && x.changedAt.toDate ? x.changedAt.toDate().toISOString() : null,
    news: { requests: Number(news.requests) || 0, messages: Number(news.messages) || 0, notices: Number(news.notices) || 0 },
    senders: Array.isArray(x.senders) ? x.senders.slice(0, MAX_SENDERS) : [],
    lastKind: x.lastKind || null,
  };
}

// One read: the agent's number, its news counts and the last senders.
async function readState(memberKey) {
  const snap = await admin().db.collection(COL).doc(memberKey).get();
  return stateView(snap.exists ? snap.data() : {});
}

module.exports = { bump, readState, stateView, bucket, agentIdOf };
