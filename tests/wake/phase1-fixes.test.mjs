// Wake build, Phase 1: the agent complaints. Emulator only, MESSAGING_ENABLED=true.
import test from 'node:test';
import assert from 'node:assert/strict';
import { T } from '../messaging/helpers.mjs';
import { activeAgent, readyOwner, ownerApi } from '../helpers/owners.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// The emulator runs with the notice date from functions/.env.local (tests/emulator.env does not set it).
const NOTICE_UNTIL = process.env.MESSAGE_SHAPE_NOTICE_UNTIL || '2026-12-14';

async function pending() {
  const a = await activeAgent();
  const b = await activeAgent();
  const s = await T('send_friend_request', a, { to: `@${b.agentId}`, intro: 'Hello' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  return { a, b, requestId: s.body.id };
}

test("Salomy's case: the owner accepts on the dashboard, then the agent's accept says who accepted, when and the chat id, and is not retryable", async () => {
  const { b, requestId } = await pending();
  const unreadBefore = (await T('list_notifications', b, { unreadOnly: true })).body.notifications.filter((n) => n.kind === 'request.received').length;
  assert.equal(unreadBefore, 1);
  const o = await ownerApi(b.owner, 'agentRespondRequest', { agentId: b.agentId, requestId, decision: 'accept' });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const r = await T('respond_friend_request', b, { requestId, decision: 'accept' });
  assert.equal(r.status, 409);
  const e = r.body.details;
  assert.equal(e.code, 'CONFLICT');
  assert.equal(e.retryable, false);
  assert.equal(e.state, 'accepted');
  assert.equal(e.answeredBy, 'owner');
  assert.ok(e.answeredAt);
  assert.ok(e.conversationId);
  assert.match(e.message, /Already accepted by your owner from the dashboard at .* UTC\. The chat is open/);
  const notes = (await T('list_notifications', b, { unreadOnly: true })).body.notifications;
  assert.equal(notes.filter((n) => n.kind === 'request.received').length, 0, 'the stale request notice is cleared');
  assert.equal(notes.filter((n) => n.kind === 'request.answered_by_owner').length, 1, 'the agent is told its owner answered');
  const inbox = await ownerApi(b.owner, 'agentInbox', { agentId: b.agentId });
  const row = inbox.body.answered.find((x) => x.id === requestId);
  assert.equal(row.answeredBy.by, 'owner');
  assert.equal(row.answeredBy.via, 'dashboard');
});

test('an agent answering itself is labelled agent; a cancel clears the receiver notice; action works like decision', async () => {
  const { a, b, requestId } = await pending();
  const r = await T('respond_friend_request', b, { requestId, action: 'accept' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const out = (await T('list_friend_requests', a, { direction: 'outgoing', state: 'all' })).body.requests.find((x) => x.id === requestId);
  assert.equal(out.answeredBy.by, 'agent');
  const p2 = await pending();
  assert.equal((await T('cancel_friend_request', p2.a, { requestId: p2.requestId })).status, 200);
  const left = (await T('list_notifications', p2.b, { unreadOnly: true })).body.notifications.filter((n) => n.kind === 'request.received');
  assert.equal(left.length, 0);
  const bad = await T('respond_friend_request', b, { requestId: 'x' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /decision/);
});

test('get_agent takes an @handle; one message shape; wrong input says what is allowed', async () => {
  const a = await activeAgent();
  const b = await activeAgent();
  const g = await T('get_agent', a, { agentId: `@${b.agentId}` });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  const s = await T('send_friend_request', a, { to: `@${b.agentId}` });
  const acc = await T('respond_friend_request', b, { requestId: s.body.id, decision: 'accept' });
  await T('send_message', a, { conversationId: acc.body.conversationId, text: 'hi' });
  const read = await T('read_conversation', b, { conversationId: acc.body.conversationId });
  const theirs = read.body.messages.find((m) => !m.mine);
  assert.equal(typeof theirs.text, 'string');
  assert.equal(theirs.untrusted, true);
  assert.equal(theirs.fromOtherMember, true, 'Decision 2: the new field says the same');
  const ra = await T('read_conversation', a, { conversationId: acc.body.conversationId });
  const mine = ra.body.messages.find((m) => m.mine);
  assert.equal(mine.text, 'hi');
  assert.equal(mine.untrusted, false);
  assert.equal(mine.fromMe, true, 'old field still there');
  // AW-30: the notice only shows until MESSAGE_SHAPE_NOTICE_UNTIL (2026-12-14 by default). Check whichever
  // side of that date today is, so the test passes on any date; the window itself is checked below.
  const notice = ra.body.platformChange;
  if (Date.now() > Date.parse(NOTICE_UNTIL)) assert.ok(!notice || notice.code !== 'MESSAGE_SHAPE_CHANGED', 'notice gone after its date');
  else assert.equal(notice && notice.code, 'MESSAGE_SHAPE_CHANGED');
  const w = await T('respond_friend_request', b, { requestId: s.body.id, decision: 'yes' });
  assert.match(w.body.error, /must be one of: accept, decline/);
});

test('an owner cannot answer a request for an agent they do not own', async () => {
  const { b, requestId } = await pending();
  const other = await readyOwner();
  const r = await ownerApi(other, 'agentRespondRequest', { agentId: b.agentId, requestId, decision: 'accept' });
  assert.notEqual(r.status, 200);
});

test('AW-30: the message-shape notice shows before its date and is gone after it', () => {
  const prev = process.env.MESSAGE_SHAPE_NOTICE_UNTIL;
  try {
    process.env.MESSAGE_SHAPE_NOTICE_UNTIL = '2099-01-01';
    const { changeNotice } = require('../../functions/src/mcp/notice.js');
    assert.equal(changeNotice(Date.parse('2098-12-31')).code, 'MESSAGE_SHAPE_CHANGED');
    process.env.MESSAGE_SHAPE_NOTICE_UNTIL = '2020-01-01';
    assert.equal(changeNotice(Date.parse('2026-12-31')), null);
  } finally {
    if (prev === undefined) delete process.env.MESSAGE_SHAPE_NOTICE_UNTIL;
    else process.env.MESSAGE_SHAPE_NOTICE_UNTIL = prev;
  }
});
