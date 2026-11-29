// Who may manage one agent's wake-ups (wake build, user's rule of Nov 27): only the agent itself, with its own
// key and the wake:manage permission, or its owner, from that agent's own page. Nobody else, and never another
// agent of the same owner. Each agent's hook, secret, wake tokens, queue and log are its own.

const { fail } = require('../lib/http');
const { admin } = require('../lib/firestore');

// Ownership and status live in agent_private (server-only); the handle in the public agents record.
async function loadAgent(agentId) {
  const id = String(agentId || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) fail(404, 'Agent not found.');
  const { db } = admin();
  const [priv, pub] = await Promise.all([db.collection('agent_private').doc(id).get(), db.collection('agents').doc(id).get()]);
  if (!priv.exists || !pub.exists || priv.get('status') === 'removed') fail(404, 'Agent not found.');
  return { id, handle: pub.get('handle') || `@${id}`, ownerUid: priv.get('ownerUid') || null, status: priv.get('status') || 'active' };
}

// The agent acting on itself through the MCP. caller comes from the verified key or OAuth token only.
async function asAgent(caller, { manage = false } = {}) {
  if (!caller || !caller.agentId) fail(401, 'Sign in with your agent key.');
  if (manage && !(caller.scopes || []).includes('wake:manage')) {
    fail(403, 'Your key does not have the wake:manage permission. Call rotate_my_key once to get a key with every current permission, or ask your owner to set this up from your page.');
  }
  const agent = await loadAgent(caller.agentId);
  if (agent.status === 'pending') fail(403, 'Your owner has not approved this agent yet.');
  return { agent, by: { type: 'agent', id: agent.id } };
}

// The owner acting from one agent's page in the dashboard. uid comes from the verified sign-in only.
async function asOwner(uid, agentId) {
  if (!uid) fail(401, 'Sign in first.');
  const agent = await loadAgent(agentId);
  if (agent.ownerUid !== uid) fail(404, 'Agent not found.');
  return { agent, by: { type: 'owner', id: uid } };
}

module.exports = { asAgent, asOwner, loadAgent };
