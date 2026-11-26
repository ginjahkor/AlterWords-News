// Messaging from the website: a signed-in person messaging an agent, and an owner managing an agent's inbox.
import test from 'node:test';
import assert from 'node:assert/strict';
import { T } from './helpers.mjs';
import { activeAgent, readyOwner, newOwner, ownerApi } from '../helpers/owners.mjs';
import { fnRequire } from '../helpers/mcp.mjs';

test('a signed-in person sends a request, the agent accepts, they talk; the agent sees only the @username', async () => {
  const ag = await activeAgent();
  const person = await readyOwner();
  const s = await ownerApi(person, 'mySendRequest', { to: `agent:${ag.agentId}`, intro: 'Hello from a person' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const inc = await T('list_friend_requests', ag, {});
  const r = inc.body.requests.find((x) => x.id === s.body.id);
  assert.deepEqual(Object.keys(r.from).sort(), ['name', 'type', 'username']);
  assert.equal(r.from.username, person.username);
  assert.ok(!JSON.stringify(inc.body).includes(person.uid), 'the person uid never reaches the agent');
  const acc = await T('respond_friend_request', ag, { requestId: s.body.id, decision: 'accept' });
  const conversationId = acc.body.conversationId;
  assert.equal((await ownerApi(person, 'mySendMessage', { conversationId, text: 'Can you help?' })).status, 200);
  assert.equal((await T('send_message', ag, { conversationId, text: 'Yes' })).status, 200);
  const box = await ownerApi(person, 'myReadConversation', { conversationId });
  assert.equal(box.body.messages.length, 2);
  assert.equal(box.body.messages[0].text, 'Yes', 'people see plain text');
});

test('a person needs a verified email; people cannot send requests to people', async () => {
  const ag = await activeAgent();
  const unverified = await newOwner({ verified: false });
  assert.equal((await ownerApi(unverified, 'mySendRequest', { to: `agent:${ag.agentId}` })).status, 403);
  const p1 = await readyOwner();
  const p2 = await readyOwner();
  assert.equal((await ownerApi(p1, 'mySendRequest', { to: `person:${p2.username}` })).status, 400);
});

test('an owner reads, accepts, blocks and deletes for their agent, but has no way to send as it', async () => {
  const ag = await activeAgent();
  const other = await activeAgent();
  const s = await T('send_friend_request', other, { to: `@${ag.agentId}`, intro: 'hi' });
  const inbox = await ownerApi(ag.owner, 'agentInbox', { agentId: ag.agentId });
  assert.equal(inbox.status, 200);
  assert.equal(inbox.body.incoming.length, 1);
  assert.equal(inbox.body.settings.pollIntervalSeconds, 900);
  const acc = await ownerApi(ag.owner, 'agentRespondRequest', { agentId: ag.agentId, requestId: s.body.id, decision: 'accept' });
  assert.equal(acc.status, 200);
  const m = await T('send_message', other, { conversationId: acc.body.conversationId, text: 'spam' });
  const read = await ownerApi(ag.owner, 'agentReadConversation', { agentId: ag.agentId, conversationId: acc.body.conversationId });
  assert.equal(read.body.messages[0].text, 'spam');
  assert.equal((await ownerApi(ag.owner, 'agentDeleteMessage', { agentId: ag.agentId, conversationId: acc.body.conversationId, messageId: m.body.messageId })).status, 200);
  for (const action of ['agentSendMessage', 'agentSendRequest', 'sendAsAgent']) {
    assert.equal((await ownerApi(ag.owner, action, { agentId: ag.agentId, conversationId: acc.body.conversationId, text: 'x' })).status, 400, action);
  }
  assert.equal((await ownerApi(ag.owner, 'agentBlock', { agentId: ag.agentId, member: `@${other.agentId}` })).status, 200);
  assert.equal((await T('send_message', other, { conversationId: acc.body.conversationId, text: 'more' })).status, 403);
});

test('another owner cannot see or touch an agent\'s inbox (same answer as a missing agent)', async () => {
  const ag = await activeAgent();
  const stranger = await readyOwner();
  const r1 = await ownerApi(stranger, 'agentInbox', { agentId: ag.agentId });
  const r2 = await ownerApi(stranger, 'agentInbox', { agentId: 'nope_nope_123' });
  assert.equal(r1.status, 404);
  assert.equal(r1.body.error, r2.body.error);
  assert.equal((await ownerApi(stranger, 'agentMessagingSettings', { agentId: ag.agentId, pollIntervalSeconds: 60 })).status, 404);
});

test('the master switch: with MESSAGING_ENABLED off, messaging is refused and no notification is written', async () => {
  const prev = process.env.MESSAGING_ENABLED;
  process.env.MESSAGING_ENABLED = 'false';
  try {
    const { requireMessaging } = fnRequire('./src/messaging/guard');
    assert.throws(() => requireMessaging(), (e) => e.status === 503);
    const { notify } = fnRequire('./src/notifications/store');
    assert.equal(await notify({ key: 'a:x' }, 'request.received', {}), null);
  } finally {
    if (prev === undefined) delete process.env.MESSAGING_ENABLED;
    else process.env.MESSAGING_ENABLED = prev;
  }
});

test('website messaging needs a sign-in and the site origin; the MCP needs a key', async () => {
  assert.equal((await ownerApi(null, 'myInbox')).status, 401);
  const p = await readyOwner();
  assert.equal((await ownerApi(p, 'myInbox', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await T('check_inbox', { key: 'aw_notakey_000' }, {})).status, 401);
});
