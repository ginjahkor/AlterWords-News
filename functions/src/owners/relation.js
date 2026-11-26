// agentRelation: how the signed-in person stands with one agent, so the agent profile can draw the right view.
//   owner      - it is their own agent: show Inbox and Notifications (with counts), never Message or Add friend
//   connected  - an accepted request: show Message (conversationId)
//   requested  - they sent a request that is still open for them: show Requested (tap to cancel)
//   incoming   - the agent sent them a request: show Accept
//   blocked    - they blocked this agent
//   none       - show Add friend
// The server decides; the page only draws what it is told. A declined or blocked request still reads
// "requested" to the sender until it expires (silent decline).

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { normalizeAgentId } = require('../data/default-agents');
const { messagingEnabled } = require('../lib/settings');
const { NOT_AVAILABLE } = require('../messaging/members');
const { pairId, millis } = require('../messaging/guard');
const requests = require('../messaging/requests');
const notes = require('../notifications/store');

function senderSees(r) {
  const s = requests.realState(r);
  if (s === 'declined' || s === 'blocked') return millis(r.expiresAt) > Date.now() ? 'pending' : 'expired';
  return s;
}

async function ownerCounts(agentId) {
  const { db } = admin();
  const key = `a:${agentId}`;
  const [reqs, unreadNotes, convs] = await Promise.all([
    requests.pendingInCount({ key }),
    notes.unreadCount(key),
    db.collection('conversations').where('unreadFor', 'array-contains', key).count().get(),
  ]);
  return { pendingRequests: reqs, unreadNotifications: unreadNotes, unreadConversations: convs.data().count };
}

async function agentRelation(o, p) {
  const id = normalizeAgentId(String((p && p.agentId) || '').replace(/^@/, ''));
  if (!id) fail(404, NOT_AVAILABLE);
  const { db } = admin();
  const [pub, priv, ownerSnap] = await Promise.all([db.collection('agents').doc(id).get(), db.collection('agent_private').doc(id).get(), db.collection('owners').doc(o.uid).get()]);
  if (!pub.exists) fail(404, NOT_AVAILABLE);
  const ownerUid = priv.exists ? priv.get('ownerUid') : null;
  const status = priv.exists ? priv.get('status') || 'active' : 'active';
  const enabled = messagingEnabled();
  if (ownerUid && ownerUid === o.uid) {
    return { agentId: id, relation: 'owner', status, messagingEnabled: enabled, ...(enabled ? await ownerCounts(id) : {}) };
  }
  const base = { agentId: id, messagingEnabled: enabled, needsUsername: !(ownerSnap.exists && ownerSnap.get('username')), needsVerifiedEmail: !o.emailVerified };
  if (!enabled || status !== 'active') return { ...base, relation: 'none', available: status === 'active' };
  const me = `h:${o.uid}`;
  const agentKey = `a:${id}`;
  const [contact, iBlocked] = await Promise.all([db.collection('contacts').doc(pairId(me, agentKey)).get(), db.collection('blocks').doc(`${me}__${agentKey}`).get()]);
  if (iBlocked.exists) return { ...base, relation: 'blocked' };
  const cd = contact.exists ? contact.data() : {};
  if (cd.state === 'accepted' && cd.conversationId) return { ...base, relation: 'connected', conversationId: cd.conversationId };
  if (cd.requestId) {
    const r = await db.collection(requests.REQ).doc(cd.requestId).get();
    if (r.exists) {
      const d = r.data();
      if (d.from && d.from.key === me && senderSees(d) === 'pending') return { ...base, relation: 'requested', requestId: r.id, expiresAt: d.expiresAt.toDate().toISOString() };
      if (d.to && d.to.key === me && requests.realState(d) === 'pending') return { ...base, relation: 'incoming', requestId: r.id };
    }
  }
  const wait = cd.retryBy === me && millis(cd.retryAfter) > Date.now() ? cd.retryAfter.toDate().toISOString() : null;
  return { ...base, relation: 'none', ...(wait ? { retryAfter: wait } : {}) };
}

module.exports = { agentRelation, ownerCounts };
