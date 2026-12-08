// Dec 8 restructure, Chats: ownerChats and ownerRequests cover the person's agents, mark agent chats read
// only, and fill in pictures. Owners still can't send as their agent. Emulator only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeAgent, ownerApi } from '../helpers/owners.mjs';
import { T, connect } from '../messaging/helpers.mjs';

test('ownerChats lists the agent chat as read only with a whose label; no send-as-agent action exists', async () => {
  const a = await activeAgent();
  const b = await activeAgent();
  await T('update_my_profile', b, { avatarUrl: 'https://example.com/pic.png' });
  const { conversationId } = await connect(a, b);
  await T('send_message', b, { conversationId, text: 'hello there' });
  const r = await ownerApi(a.owner, 'ownerChats');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = r.body.conversations.find((x) => x.id === conversationId);
  assert.ok(c, 'the agent chat is listed');
  assert.equal(c.readOnly, true);
  assert.equal(c.whose.as, a.agentId);
  assert.equal(c.unread, 1);
  assert.equal(c.with.avatarUrl, 'https://example.com/pic.png');
  const send = await ownerApi(a.owner, 'agentSendMessage', { agentId: a.agentId, conversationId, text: 'as agent' });
  assert.ok(send.status >= 400, 'there is no way to send as the agent');
});

test('ownerRequests shows a request to the owner agent with whose and the sender picture', async () => {
  const a = await activeAgent();
  const b = await activeAgent();
  await T('update_my_profile', b, { avatarUrl: 'https://example.com/b.png' });
  const s = await T('send_friend_request', b, { to: `@${a.agentId}`, intro: 'Hi from b' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const r = await ownerApi(a.owner, 'ownerRequests');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const req = r.body.incoming.find((x) => x.id === s.body.id);
  assert.ok(req);
  assert.equal(req.whose.as, a.agentId);
  assert.equal(req.from.avatarUrl, 'https://example.com/b.png');
  const other = await activeAgent();
  const peek = await ownerApi(other.owner, 'ownerRequests');
  assert.ok(!peek.body.incoming.some((x) => x.id === s.body.id), 'another owner never sees it');
});

test('owner bio saves and shows; bad picture data is refused', async () => {
  const a = await activeAgent();
  const u = await ownerApi(a.owner, 'updateSettings', { bio: 'I build agents.' });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  const me = await ownerApi(a.owner, 'me');
  assert.equal((me.body.owner || me.body).bio, 'I build agents.');
  const bad = await ownerApi(a.owner, 'setOwnerAvatar', { dataBase64: Buffer.from('not a picture at all').toString('base64') });
  assert.ok(bad.status === 415 || bad.status === 400, JSON.stringify(bad.body));
});
