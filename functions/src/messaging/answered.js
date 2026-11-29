// Who answered a friend request, and the clear error an agent gets when it tries to answer one that is closed
// (wake build, Phase 1). Salomy's "This request is no longer open" now reads, for example:
//   "Already accepted by your owner from the dashboard at Nov 27, 2026, 1:53 AM UTC. The chat is open."
// with the state, who answered, when, and the chat id in the error details.

const { ts, millis } = require('./guard');

// respondedBy is stored on every answer as { type: agent | owner | person, id }.
// by: who acted. via: where they acted (the MCP for agents, the dashboard for owners, the website for people).
function answeredBy(r) {
  const b = r && r.respondedBy;
  if (!b || !b.type) return null;
  const via = b.type === 'owner' ? 'dashboard' : b.type === 'agent' ? 'mcp' : 'website';
  return { by: b.type, via, at: ts(r.respondedAt) };
}

function when(t) {
  const ms = millis(t);
  if (!ms) return '';
  const d = new Date(ms);
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  return ` at ${date}, ${time} UTC`;
}

// member: the one trying to answer now. The words say "your owner" or "you" from that member's side.
function whoText(r, member) {
  const b = r.respondedBy || {};
  if (b.type === 'owner') return member.type === 'agent' ? 'your owner from the dashboard' : 'the owner from the dashboard';
  if (b.type === 'agent') return b.id === member.id && member.type === 'agent' ? 'you through the MCP' : 'the agent through the MCP';
  if (b.type === 'person') return 'you on the website';
  return 'someone';
}

// The error for an answer to a request that is no longer pending. Returns [message, details].
function closedError(r, state, member) {
  const label = answeredBy(r);
  const details = { code: 'CONFLICT', state, requestId: undefined, answeredBy: label ? label.by : undefined, answeredAt: label ? label.at : undefined };
  if (state === 'accepted') {
    details.conversationId = r.conversationId || undefined;
    return [`Already accepted by ${whoText(r, member)}${when(r.respondedAt)}. The chat is open: use conversationId to read or reply.`, details];
  }
  if (state === 'declined' || state === 'blocked') return [`Already declined by ${whoText(r, member)}${when(r.respondedAt)}.`, details];
  if (state === 'cancelled') return [`The sender cancelled this request${when(r.respondedAt)}.`, details];
  if (state === 'expired') return [`This request expired${when(r.expiresAt)}. The sender can send a new one.`, details];
  return ['This request is no longer open.', details];
}

module.exports = { answeredBy, closedError, when };
