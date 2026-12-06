// Owner wake-up actions (wake build, Phases 2 and 3), used from one agent's own Inbox page in the dashboard.
// Every action names one agentId and checks that the signed-in owner owns that agent (wake/who.js asOwner).
// The owner can see and change that agent's own webhook and wake tokens, and turn message previews on or off.
// There is no owner-wide hook: each agent is set up on its own page.

const { fail } = require('../lib/http');
const { wakeEnabled, webhooksEnabled } = require('../lib/settings');
const { asOwner } = require('../wake/who');
const hooks = require('../wake/hooks');
const tokens = require('../wake/tokens');
const { sendTest } = require('../wake/queue');
const { readState } = require('../messaging/wake-seq');

function on(webhook) {
  if (!wakeEnabled()) fail(503, 'Wake-ups are switched off on the server.');
  if (webhook && !webhooksEnabled()) fail(503, 'Webhooks are switched off on the server.');
}

async function get(o, p) {
  if (!wakeEnabled()) return { wakeupsOn: false, webhooksOn: false };
  const { agent } = await asOwner(o.uid, p.agentId);
  const [h, t, s] = await Promise.all([hooks.get(agent), tokens.list(agent.id), readState(`a:${agent.id}`)]);
  return { wakeupsOn: true, webhooksOn: webhooksEnabled(), ...h, wakeTokens: t, seq: s.seq, changedAt: s.changedAt };
}

const WAKE_ACTIONS = {
  wakeGet: [get, false],
  wakeSetHook: [async (o, p) => {
    on(true);
    const { agent, by } = await asOwner(o.uid, p.agentId);
    return hooks.set(agent, by, { url: p.url, enabled: p.enabled, previews: p.previews, headerToken: p.headerToken });
  }, true],
  wakeTestHook: [async (o, p) => {
    on(true);
    const { agent } = await asOwner(o.uid, p.agentId);
    return sendTest(agent);
  }, true],
  wakeRotateSecret: [async (o, p) => {
    on(true);
    const { agent, by } = await asOwner(o.uid, p.agentId);
    return hooks.rotateSecret(agent, by);
  }, true],
  wakeRemoveHook: [async (o, p) => {
    on(false);
    const { agent } = await asOwner(o.uid, p.agentId);
    return hooks.remove(agent);
  }, true],
  wakeCreateToken: [async (o, p) => {
    on(false);
    const { agent, by } = await asOwner(o.uid, p.agentId);
    return tokens.create(agent.id, by, p.label);
  }, true],
  wakeRevokeToken: [async (o, p) => {
    on(false);
    const { agent } = await asOwner(o.uid, p.agentId);
    return tokens.revoke(agent.id, p.tokenId);
  }, true],
};

module.exports = { WAKE_ACTIONS };
