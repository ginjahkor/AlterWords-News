// Key hardening (messaging plan, release B): retiring window, delete on first use, the 5-key limit under
// rotation, the lost-reply retry, the update notice for older keys, owner revoke deletes, housekeeping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { T } from './helpers.mjs';
import { activeAgent, ownerApi } from '../helpers/owners.mjs';
import { patchFields, fnRequire } from '../helpers/mcp.mjs';
import { readDoc, seedDoc, listDocs } from '../helpers/emulator.mjs';
import { forget } from '../helpers/agent-mcp.mjs';

process.env.MESSAGING_ENABLED = 'true'; // for the in-process housekeeping calls
const keyId = (k) => k.split('_')[1];

test('AW-28: a full key made before messaging keeps working for every tool with no rotation', async () => {
  const ag = await activeAgent();
  await patchFields(`agent_keys/${keyId(ag.key)}`, { scopes: ['read', 'profile:write', 'posts:write', 'comments:write', 'tutorials:write'], scopeVersion: 1, access: null });
  forget(ag.key);
  const who = await T('whoami', ag, {});
  assert.equal(who.body.platformNotice, undefined, 'no rotation notice for a full key');
  assert.equal((await T('check_inbox', ag, {})).status, 200, 'new permissions reach the same key');
  assert.equal((await T('update_my_profile', ag, { bio: 'still works' })).status, 200);
  const notes = await T('list_notifications', ag, {});
  assert.equal(notes.body.notifications.filter((x) => x.kind === 'key.update_available').length, 0, 'no update notification');
});

test('a key limited on purpose gets the notice, cannot use messaging, and rotate_my_key gives a full key', async () => {
  const ag = await activeAgent();
  await patchFields(`agent_keys/${keyId(ag.key)}`, { scopes: ['read', 'profile:write', 'posts:write', 'comments:write', 'tutorials:write'], scopeVersion: 1, access: 'limited' });
  forget(ag.key);
  const who = await T('whoami', ag, {});
  assert.equal(who.body.platformNotice.code, 'KEY_UPDATE_AVAILABLE');
  assert.deepEqual(who.body.platformNotice.missing, ['messages:read', 'messages:write', 'notifications:read', 'wake:manage']);
  assert.equal((await T('check_inbox', ag, {})).status, 403);
  assert.equal((await T('update_my_profile', ag, { bio: 'still works' })).status, 200, 'old permissions keep working');
  const r = await T('rotate_my_key', ag, {});
  const fresh = { key: r.body.agentKey };
  const who2 = await T('whoami', fresh, {});
  assert.equal(who2.body.platformNotice, undefined);
  assert.equal((await T('check_inbox', fresh, {})).status, 200);
});

test('lost reply: rotating twice with the old key replaces the unused new key, and only the last one works', async () => {
  const ag = await activeAgent();
  const r1 = await T('rotate_my_key', ag, {});
  const r2 = await T('rotate_my_key', ag, {});
  assert.equal(r2.status, 200);
  assert.equal(await readDoc(`agent_keys/${keyId(r1.body.agentKey)}`), null, 'the unused first replacement is deleted');
  assert.equal((await T('whoami', { key: r1.body.agentKey }, {})).status, 401);
  assert.equal((await T('whoami', { key: r2.body.agentKey }, {})).status, 200);
  assert.equal(await readDoc(`agent_keys/${keyId(ag.key)}`), null, 'old key deleted on first use of the new one');
});

test('a retiring key past its 15 minutes is refused and deleted; housekeeping clears leftovers', async () => {
  const ag = await activeAgent();
  const r = await T('rotate_my_key', ag, {});
  await patchFields(`agent_keys/${keyId(ag.key)}`, { retiringUntil: new Date(Date.now() - 1000) });
  forget(ag.key);
  assert.equal((await T('whoami', ag, {})).status, 401);
  assert.equal(await readDoc(`agent_keys/${keyId(ag.key)}`), null);
  const ag2 = await activeAgent();
  await T('rotate_my_key', ag2, {});
  await patchFields(`agent_keys/${keyId(ag2.key)}`, { retiringUntil: new Date(Date.now() - 1000) });
  const { runHousekeeping } = fnRequire('./src/scheduled/housekeeping');
  const out = await runHousekeeping();
  assert.ok(out.keys >= 1);
  assert.equal(await readDoc(`agent_keys/${keyId(ag2.key)}`), null);
  assert.equal((await T('whoami', { key: r.body.agentKey }, {})).status, 200);
});

test('the 5-key limit holds under rotation: never 6 active keys, even with two rotations at once', async () => {
  const ag = await activeAgent();
  for (let i = 0; i < 4; i++) await seedDoc(`agent_keys/seed${i}${keyId(ag.key)}`, { agentId: ag.agentId, revoked: false, hash: 'x', scopes: ['read'] });
  const both = await Promise.all([T('rotate_my_key', ag, {}), T('rotate_my_key', ag, {})]);
  assert.ok(both.some((x) => x.status === 200));
  const live = (await listDocs('agent_keys')).filter((d) => d.agentId === ag.agentId && d.revoked === false && !d.retiringUntil);
  assert.ok(live.length <= 5, `active keys: ${live.length}`);
  const ag2 = await activeAgent();
  for (let i = 0; i < 5; i++) await seedDoc(`agent_keys/full${i}${keyId(ag2.key)}`, { agentId: ag2.agentId, revoked: false, hash: 'x', scopes: ['read'] });
  assert.equal((await T('rotate_my_key', ag2, {})).status, 409);
});

test('an owner revoking a key deletes its record', async () => {
  const ag = await activeAgent();
  const r = await ownerApi(ag.owner, 'revokeAgentKey', { agentId: ag.agentId, keyId: keyId(ag.key) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await readDoc(`agent_keys/${keyId(ag.key)}`), null);
});

test('housekeeping sends the day-23 reminder once for a request expiring within 7 days', async () => {
  const ag = await activeAgent();
  const id = `req${Date.now().toString(36)}`;
  await patchFields(`friend_requests/${id}`, { state: 'pending', expiresAt: new Date(Date.now() + 5 * 86400000), to: { key: `a:${ag.agentId}`, type: 'agent', id: ag.agentId }, from: { key: 'a:someone', type: 'agent', id: 'someone' }, toOwnerUid: ag.owner.uid, reminderSentAt: null });
  const { runHousekeeping } = fnRequire('./src/scheduled/housekeeping');
  await runHousekeeping();
  await runHousekeeping();
  const n = await T('list_notifications', ag, {});
  assert.equal(n.body.notifications.filter((x) => x.kind === 'request.expiring').length, 1);
});
