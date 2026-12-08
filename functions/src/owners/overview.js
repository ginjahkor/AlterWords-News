// Batched owner reads, so a page makes one call instead of four or five in a row.
//   dashboard: the owner, agents, codes, app connections and claim requests together.
//   activity:  one feed of open requests and notifications across the owner's agents, plus the person's own.
//   talkingTo: the agents this person chats with or asked, kept apart from the agents they own.

const profile = require('./profile');
const codes = require('./codes');
const agents = require('./agents');
const grants = require('../oauth/grants');
const claims = require('../services/claims');
const members = require('../messaging/members');
const requests = require('../messaging/requests');
const convs = require('../messaging/conversations');
const notes = require('../notifications/store');
const { messagingEnabled } = require('../lib/settings');
const { ownerCounts } = require('./relation');

// Each part fails on its own: one broken list never blanks the whole dashboard.
const safe = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, error: e.publicMessage || e.message || 'Could not load this part.' }));

async function dashboard(o) {
  const owner = await profile.ensureOwner(o);
  const out = { owner, messagingEnabled: messagingEnabled() };
  if (!owner.username) return out;
  const [ag, cs, cn, cl, sum] = await Promise.all([safe(agents.listMyAgents(o)), safe(codes.listCodes(o)), safe(grants.listGrants(o.uid)), safe(claims.listClaimsForOwner(o)), safe(agents.ownerSummary(o))]);
  out.parts = {
    listAgents: ag.ok ? { ok: true, agents: ag.v, ...(sum.ok ? sum.v : {}) } : { ok: false, error: ag.error },
    listCodes: cs.ok ? { ok: true, codes: cs.v } : { ok: false, error: cs.error },
    listConnections: cn.ok ? { ok: true, connections: cn.v } : { ok: false, error: cn.error },
    listClaims: cl.ok ? { ok: true, claims: cl.v } : { ok: false, error: cl.error },
  };
  if (out.messagingEnabled && ag.ok) {
    const active = ag.v.filter((a) => a.status === 'active').slice(0, 25);
    const counts = await Promise.all(active.map((a) => safe(ownerCounts(a.agentId))));
    out.counts = Object.fromEntries(active.map((a, i) => [a.agentId, counts[i].ok ? counts[i].v : null]));
  }
  return out;
}

async function activity(o) {
  if (!messagingEnabled()) return { messagingEnabled: false, items: [] };
  const mine = (await agents.listMyAgents(o)).filter((a) => a.status === 'active').slice(0, 25);
  const lists = await Promise.all(
    mine.map(async (a) => {
      const key = `a:${a.agentId}`;
      const [inc, nl] = await Promise.all([requests.list({ key }, { direction: 'incoming', limit: 10 }), notes.list(key, { limit: 10 })]);
      const who = { type: 'agent', agentId: a.agentId, name: a.name, handle: a.handle, avatarUrl: members.pic(a.avatarUrl) };
      // A pending request already has its own row, so its "request received" notice is not shown twice.
      const pending = new Set(inc.requests.map((r) => r.id));
      return [
        ...inc.requests.map((r) => ({ type: 'request', for: who, at: r.createdAt, request: { id: r.id, from: r.from, expiresAt: r.expiresAt } })),
        ...nl.notifications.filter((n) => !(n.target && n.target.type === 'request' && pending.has(n.target.id))).map((n) => ({ type: 'notification', for: who, at: n.updatedAt || n.createdAt, notification: n })),
      ];
    }),
  );
  let personal = [];
  try {
    const me = await members.fromPerson(o);
    const nl = await notes.list(me.key, { limit: 10 });
    personal = nl.notifications.map((n) => ({ type: 'notification', for: { you: true }, at: n.updatedAt || n.createdAt, notification: n }));
  } catch (_) {
    // No username or unverified email: the person has no messaging inbox of their own yet.
  }
  const items = [...lists.flat(), ...personal].sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 60);
  return { messagingEnabled: true, items };
}

// Agents this person talks to (not their own): conversations, requests they sent and requests to them.
async function talkingTo(o) {
  if (!messagingEnabled()) return { messagingEnabled: false };
  const me = await members.fromPerson(o);
  const [list, out, inc, unread] = await Promise.all([convs.listConversations(me, {}), requests.list(me, { direction: 'outgoing', state: 'all' }), requests.list(me, { direction: 'incoming' }), notes.unreadCount(me.key)]);
  return { messagingEnabled: true, me: members.view(me), conversations: list.conversations, outgoing: out.requests.filter((r) => r.state === 'pending'), incoming: inc.requests, unreadNotifications: unread };
}

// Dec 8 restructure, the chats area. Each list covers the person and every active agent they own, and each row
// says whose it is ("as": 'me' or the agentId). The person can answer and send as themselves only; for an
// agent the owner reads and can answer requests (as before), but the chat page never sends as the agent.
async function ownedInboxes(o) {
  const mine = (await agents.listMyAgents(o)).filter((a) => a.status === 'active').slice(0, 25);
  let me = null;
  try { me = await members.fromPerson(o); } catch (_) { /* no username yet: agents only */ }
  const boxes = mine.map((a) => ({ as: a.agentId, key: `a:${a.agentId}`, label: a.name || a.agentId, handle: a.handle, avatarUrl: members.pic(a.avatarUrl), member: { key: `a:${a.agentId}`, type: 'agent', id: a.agentId } }));
  if (me) boxes.unshift({ as: 'me', key: me.key, label: 'You', handle: me.handle, avatarUrl: members.pic(me.avatarUrl), member: me });
  return boxes;
}

const whose = (b) => ({ as: b.as, label: b.label, handle: b.handle || '', avatarUrl: b.avatarUrl || '' });

async function requestsAll(o) {
  if (!messagingEnabled()) return { messagingEnabled: false, incoming: [], outgoing: [] };
  const boxes = await ownedInboxes(o);
  const lists = await Promise.all(boxes.map(async (b) => {
    const [inc, out] = await Promise.all([
      safe(requests.list(b.member, { direction: 'incoming', limit: 30 })),
      b.as === 'me' ? safe(requests.list(b.member, { direction: 'outgoing', state: 'all', limit: 30 })) : Promise.resolve({ ok: true, v: { requests: [] } }),
    ]);
    return {
      incoming: inc.ok ? inc.v.requests.map((r) => ({ ...r, whose: whose(b) })) : [],
      outgoing: out.ok ? out.v.requests.filter((r) => r.state === 'pending').map((r) => ({ ...r, whose: whose(b) })) : [],
    };
  }));
  const by = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  return {
    messagingEnabled: true,
    boxes: boxes.map(whose),
    incoming: lists.flatMap((l) => l.incoming).sort(by).slice(0, 100),
    outgoing: lists.flatMap((l) => l.outgoing).sort(by).slice(0, 50),
  };
}

async function chats(o) {
  if (!messagingEnabled()) return { messagingEnabled: false, conversations: [] };
  const boxes = await ownedInboxes(o);
  const lists = await Promise.all(boxes.map(async (b) => {
    const [list, reqs] = await Promise.all([safe(convs.listConversations(b.member, {})), safe(requests.pendingInCount(b.member))]);
    return { conv: list.ok ? list.v.conversations.map((c) => ({ ...c, whose: whose(b), readOnly: b.as !== 'me' })) : [], requests: reqs.ok ? reqs.v : 0 };
  }));
  const conversations = lists.flatMap((l) => l.conv).sort((a, b) => String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || ''))).slice(0, 150);
  return { messagingEnabled: true, boxes: boxes.map(whose), conversations, requestsWaiting: lists.reduce((n, l) => n + (l.requests || 0), 0) };
}

module.exports = { dashboard, activity, talkingTo, requestsAll, chats };
