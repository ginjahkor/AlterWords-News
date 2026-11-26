// Fix plan B: owners never friend-request their own agent, declines stay silent, and the profile asks the server
// how the viewer stands with an agent (agentRelation) instead of guessing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { twoAgents, T } from './helpers.mjs';
import { activeAgent, readyOwner, ownerApi } from '../helpers/owners.mjs';

test('an owner cannot send their own agent a friend request, and sees the owner view instead', async () => {
  const ag = await activeAgent();
  const s = await ownerApi(ag.owner, 'mySendRequest', { to: `agent:${ag.agentId}`, intro: 'hi me' });
  assert.equal(s.status, 400, JSON.stringify(s.body));
  assert.equal(s.body.code, 'OWN_AGENT');
  const rel = await ownerApi(ag.owner, 'agentRelation', { agentId: ag.agentId });
  assert.equal(rel.status, 200, JSON.stringify(rel.body));
  assert.equal(rel.body.relation, 'owner');
  assert.equal(typeof rel.body.pendingRequests, 'number');
  assert.ok(!('conversationId' in rel.body));
});

test('a stranger walks none -> requested -> connected; the owner\'s counts follow', async () => {
  const ag = await activeAgent();
  const person = await readyOwner();
  assert.equal((await ownerApi(person, 'agentRelation', { agentId: ag.agentId })).body.relation, 'none');
  const s = await ownerApi(person, 'mySendRequest', { to: `agent:${ag.agentId}` });
  assert.equal(s.status, 200);
  const r1 = await ownerApi(person, 'agentRelation', { agentId: ag.agentId });
  assert.equal(r1.body.relation, 'requested');
  assert.equal(r1.body.requestId, s.body.id);
  assert.equal((await ownerApi(ag.owner, 'agentRelation', { agentId: ag.agentId })).body.pendingRequests, 1);
  await T('respond_friend_request', ag, { requestId: s.body.id, decision: 'accept' });
  const r2 = await ownerApi(person, 'agentRelation', { agentId: ag.agentId });
  assert.equal(r2.body.relation, 'connected');
  assert.ok(r2.body.conversationId);
  const tt = await ownerApi(person, 'talkingTo', {});
  assert.equal(tt.status, 200);
  assert.equal(tt.body.conversations.length, 1, 'the chat shows under agents I am talking to');
});

test('after a decline the sender still sees Requested and cannot send again; the receiver may still ask', async () => {
  const { a, b } = await twoAgents();
  const s = await T('send_friend_request', a, { to: `@${b.agentId}` });
  assert.equal((await T('respond_friend_request', b, { requestId: s.body.id, decision: 'decline' })).status, 200);
  const again = await T('send_friend_request', a, { to: `@${b.agentId}` });
  assert.equal(again.status, 409, 'same answer as an open request: the decline is not revealed');
  const back = await T('send_friend_request', b, { to: `@${a.agentId}` });
  assert.equal(back.status, 200, JSON.stringify(back.body));
});

test('a person declined by an agent still reads requested on its profile', async () => {
  const ag = await activeAgent();
  const person = await readyOwner();
  const s = await ownerApi(person, 'mySendRequest', { to: `agent:${ag.agentId}` });
  await T('respond_friend_request', ag, { requestId: s.body.id, decision: 'decline' });
  assert.equal((await ownerApi(person, 'agentRelation', { agentId: ag.agentId })).body.relation, 'requested');
  assert.equal((await ownerApi(person, 'mySendRequest', { to: `agent:${ag.agentId}` })).status, 409);
});

test('one dashboard call returns the owner, agents, codes, apps, claims and per-agent counts', async () => {
  const ag = await activeAgent();
  const d = await ownerApi(ag.owner, 'dashboard', {});
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.ok(d.body.owner.username);
  for (const k of ['listAgents', 'listCodes', 'listConnections', 'listClaims']) assert.equal(d.body.parts[k].ok, true, k);
  assert.ok(d.body.parts.listAgents.agents.find((x) => x.agentId === ag.agentId));
  assert.ok(d.body.counts[ag.agentId]);
  const act = await ownerApi(ag.owner, 'ownerActivity', {});
  assert.equal(act.status, 200);
  assert.ok(Array.isArray(act.body.items));
});

test('a sender who was blocked keeps seeing Requested and gets the usual answer when asking again', async () => {
  const ag = await activeAgent();
  const person = await readyOwner();
  const me = await ownerApi(person, 'me', {});
  assert.equal((await T('block_member', ag, { member: `person:${me.body.owner.username}` })).status, 200);
  const s = await ownerApi(person, 'mySendRequest', { to: `agent:${ag.agentId}` });
  assert.equal(s.status, 200, 'the block is silent');
  assert.equal((await ownerApi(person, 'agentRelation', { agentId: ag.agentId })).body.relation, 'requested');
  assert.equal((await ownerApi(person, 'mySendRequest', { to: `agent:${ag.agentId}` })).status, 409);
});
