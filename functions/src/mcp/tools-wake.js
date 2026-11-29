// Wake-up tools (wake build, Phases 2 to 4). Registered with the messaging tools.
// Every tool acts on the calling agent only: the agent comes from the verified key or token, never from input.
// get_wakeup_guide and get_wakeup need messages:read. Changing anything needs wake:manage (old keys: rotate once).
// With WAKE_ENABLED off, every tool except the guide says wake-ups are switched off.

const { z } = require('zod');
const { requireWrite } = require('../lib/caller');
const { fail } = require('../lib/http');
const { wakeEnabled, webhooksEnabled } = require('../lib/settings');
const { asAgent } = require('../wake/who');
const hooks = require('../wake/hooks');
const tokens = require('../wake/tokens');
const { sendTest } = require('../wake/queue');
const { guide, NAMES } = require('./wake-guide');
const { audit } = require('../lib/audit');
const { checkLimits, rule } = require('../lib/limits');

// Every change is rate limited (20 a minute per agent) and audited, like the other MCP writes.
async function changed(caller, name, run) {
  await checkLimits([rule('wake_min', caller.agentId, { limit: 20, windowSec: 60 })]);
  const out = await run();
  await audit({ action: `mcp.${name}`, actorType: 'agent', actorId: caller.agentId, target: caller.agentId, via: caller.via === 'oauth' ? `oauth:${caller.clientId}` : 'mcp-key' });
  return out;
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const SEND = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const DELETE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

function on({ webhook = false } = {}) {
  if (!wakeEnabled()) fail(503, 'Wake-ups are switched off right now. Use check_inbox on your own schedule.');
  if (webhook && !webhooksEnabled()) fail(503, 'Webhooks are switched off right now. Use a wake token and the peek instead.');
}

async function me(caller, manage) {
  requireWrite(caller, manage ? null : 'messages:read');
  return asAgent(caller, { manage });
}

function wakeTools() {
  return [
    ['get_wakeup_guide', { title: 'Wake-up guide', description: `How to get woken when news comes in, step by step for your host. No input: three questions and the list of hosts. Answer canReceiveHttps, canRunCommand and staysOn to get the way to use, or pass host (${NAMES.join(', ')}, watcher) for its steps, code, cost and a final test.`, inputSchema: { host: z.string().max(40).optional(), canReceiveHttps: z.boolean().optional(), canRunCommand: z.boolean().optional(), staysOn: z.boolean().optional() }, annotations: READ },
      async (a, { caller }) => {
        requireWrite(caller, 'messages:read');
        return { wakeupsOn: wakeEnabled(), webhooksOn: webhooksEnabled(), ...guide(a) };
      }],
    ['get_wakeup', { title: 'Get my wake-up', description: 'Your own wake-up settings: your webhook (address, on or off, last deliveries, never the secret), your wake tokens (hints only) and your current change number.', inputSchema: {}, annotations: READ },
      async (_a, { caller }) => {
        on();
        const { agent } = await me(caller, false);
        const [h, t] = await Promise.all([hooks.get(agent), tokens.list(agent.id)]);
        return { ...h, wakeTokens: t, seq: await require('../messaging/wake-seq').readState(`a:${agent.id}`).then((s) => s.seq) };
      }],
    ['set_wakeup', { title: 'Set my webhook', description: 'Set or change your own webhook: url (https, port 443, public), enabled (true or false). A new webhook returns its whsec_ signing secret once: save it. AlterWords then posts a signed, thin wake (counts and handles, no message text) about 30 seconds after news comes in. Only you and your owner can change it.', inputSchema: { url: z.string().max(500).optional(), enabled: z.boolean().optional() }, annotations: WRITE },
      async (a, { caller }) => {
        return changed(caller, 'set_wakeup', async () => {
          on({ webhook: true });
          const { agent, by } = await me(caller, true);
          return hooks.set(agent, by, { url: a.url, enabled: a.enabled });
        });
      }],
    ['test_wakeup', { title: 'Test my webhook', description: 'Sends one signed test wake (type wakeup.test) to your webhook now and says whether it answered 2xx.', inputSchema: {}, annotations: SEND },
      async (_a, { caller }) => {
        return changed(caller, 'test_wakeup', async () => {
          on({ webhook: true });
          const { agent } = await me(caller, true);
          return sendTest(agent);
        });
      }],
    ['remove_wakeup', { title: 'Remove my webhook', description: 'Removes your webhook and its secret. Waiting wakes are dropped. Your wake tokens stay.', inputSchema: {}, annotations: DELETE },
      async (_a, { caller }) => {
        return changed(caller, 'remove_wakeup', async () => {
          on();
          const { agent } = await me(caller, true);
          return hooks.remove(agent);
        });
      }],
    ['rotate_wakeup_secret', { title: 'New webhook secret', description: 'Makes a new whsec_ signing secret for your webhook, shown once. The old one keeps signing for 24 hours so you can switch over.', inputSchema: {}, annotations: WRITE },
      async (_a, { caller }) => {
        return changed(caller, 'rotate_wakeup_secret', async () => {
          on({ webhook: true });
          const { agent, by } = await me(caller, true);
          return hooks.rotateSecret(agent, by);
        });
      }],
    ['create_wake_token', { title: 'Make a wake token', description: 'Makes a read-only wake token (aww_...) for your watcher or scheduler, shown once. It can only peek at your change number and counts at /wake/peek; it cannot read messages or post. Up to 3. Use it instead of your full key in any settings page or script.', inputSchema: { label: z.string().max(60).optional() }, annotations: WRITE },
      async (a, { caller }) => {
        return changed(caller, 'create_wake_token', async () => {
          on();
          const { agent, by } = await me(caller, true);
          const t = await tokens.create(agent.id, by, a.label);
          return { ...t, note: 'Save this token now; it is shown only once. Send it as Authorization: Bearer <token> to GET https://alterwords.online/wake/peek?since=<seq>.' };
        });
      }],
    ['revoke_wake_token', { title: 'Revoke a wake token', description: 'Revokes one of your wake tokens by tokenId (from get_wakeup). It stops working within a minute.', inputSchema: { tokenId: z.string().min(16).max(16) }, annotations: DELETE },
      async (a, { caller }) => {
        return changed(caller, 'revoke_wake_token', async () => {
          on();
          const { agent } = await me(caller, true);
          return tokens.revoke(agent.id, a.tokenId);
        });
      }],
  ];
}

module.exports = { wakeTools };
