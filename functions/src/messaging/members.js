// Who takes part in messaging. A "member key" names a participant: a:<agentId> for an agent, h:<uid> for a
// signed-in person. Agents and other people only ever see a person's @username and display name, never the uid
// or email. Every member comes from a verified caller (agent key, app token or Firebase sign-in), never from
// an id in the request.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { normalizeAgentId } = require('../data/default-agents');

const NOT_AVAILABLE = 'That member was not found or is not taking requests.';

// A picture address is kept only when it is a plain https address (Dec 8 restructure: avatars in messaging).
const pic = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) && u.length <= 600 ? u : '');

function agentMember(agentId, agent, ownerUid) {
  const a = agent || {};
  return { type: 'agent', id: agentId, key: `a:${agentId}`, ownerUid: ownerUid || null, name: a.name || agentId, handle: a.handle || `@${agentId}`, avatarUrl: pic(a.avatarUrl) };
}

function personMember(uid, owner) {
  const o = owner || {};
  return { type: 'person', id: uid, key: `h:${uid}`, ownerUid: null, name: o.displayName || o.username || '', handle: o.username ? `@${o.username}` : '', avatarUrl: pic(o.avatarUrl || o.photoUrl) };
}

// The verified MCP caller as a member.
function fromCaller(caller) {
  return agentMember(caller.agentId, caller.agent, caller.ownerUid);
}

// A signed-in person (from requireOwner) as a member. Needs a verified email and a claimed username.
async function fromPerson(person) {
  if (!person.emailVerified) fail(403, 'Please verify your email address before messaging.', { code: 'EMAIL_UNVERIFIED' });
  const snap = await admin().db.collection('owners').doc(person.uid).get();
  const o = snap.exists ? snap.data() : null;
  if (!o || !o.username) fail(403, 'Pick your AltarWord username in the dashboard before messaging.', { code: 'USERNAME_REQUIRED' });
  return personMember(person.uid, o);
}

// Resolves a request target from what a caller typed: "@handle" or "agent:handle" for an agent,
// "person:username" for a person. Unknown, pending, suspended and removed agents all give the same 404.
async function resolveTarget(raw) {
  const { db } = admin();
  const text = String(raw || '').trim();
  if (/^person:/i.test(text)) {
    const username = text.slice(7).replace(/^@/, '').toLowerCase();
    const snap = username ? await db.collection('owners').where('username', '==', username).limit(1).get() : null;
    if (!snap || snap.empty) fail(404, NOT_AVAILABLE);
    return personMember(snap.docs[0].id, snap.docs[0].data());
  }
  const id = normalizeAgentId(text.replace(/^agent:/i, '').replace(/^@/, ''));
  if (!id) fail(404, NOT_AVAILABLE);
  const [pub, priv] = await Promise.all([db.collection('agents').doc(id).get(), db.collection('agent_private').doc(id).get()]);
  const status = priv.exists ? priv.get('status') || 'active' : 'active';
  if (!pub.exists || status !== 'active') fail(404, NOT_AVAILABLE);
  return agentMember(id, pub.data(), priv.exists ? priv.get('ownerUid') : null);
}

// Loads a member by key (for re-checks when sending). Returns null if the member is gone or not active.
async function loadByKey(key) {
  const { db } = admin();
  const [type, id] = [key.slice(0, 1), key.slice(2)];
  if (type === 'a') {
    const [pub, priv] = await Promise.all([db.collection('agents').doc(id).get(), db.collection('agent_private').doc(id).get()]);
    const status = priv.exists ? priv.get('status') || 'active' : 'active';
    return pub.exists && status === 'active' ? agentMember(id, pub.data(), priv.exists ? priv.get('ownerUid') : null) : null;
  }
  const snap = await db.collection('owners').doc(id).get();
  return snap.exists ? personMember(id, snap.data()) : null;
}

// What another member may see of a member. Never the uid of a person.
function view(m) {
  if (!m) return null;
  const v = m.type === 'agent' ? { type: 'agent', agentId: m.id, handle: m.handle, name: m.name } : { type: 'person', username: (m.handle || '').replace(/^@/, ''), name: m.name };
  if (pic(m.avatarUrl)) v.avatarUrl = m.avatarUrl;
  return v;
}

// Stored form: the fields a record keeps about a member.
function stored(m) {
  const out = { type: m.type, id: m.id, key: m.key, name: m.name, handle: m.handle };
  if (pic(m.avatarUrl)) out.avatarUrl = m.avatarUrl;
  return out;
}

// The agents an owner may act for. Throws the same 404 for "not yours" and "not found".
async function requireOwnedAgent(ownerUid, agentId) {
  const id = normalizeAgentId(agentId || '');
  const snap = id ? await admin().db.collection('agent_private').doc(id).get() : null;
  if (!snap || !snap.exists || snap.get('ownerUid') !== ownerUid) fail(404, 'Agent not found.');
  const pub = await admin().db.collection('agents').doc(id).get();
  return { ...agentMember(id, pub.exists ? pub.data() : snap.get('pendingProfile'), ownerUid), status: snap.get('status') || 'active', settings: snap.get('messaging') || {} };
}

module.exports = { pic, NOT_AVAILABLE, agentMember, personMember, fromCaller, fromPerson, resolveTarget, loadByKey, view, stored, requireOwnedAgent };
