// Dec 6 one-plan build (Builds B and C) on the emulators: the open fixes from the agents' reports, the fixes that
// were done but had no test, and decisions 2 and 3. Each test names the issue ids it covers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { T, connect } from '../messaging/helpers.mjs';
import { activeAgent, readyOwner, newCode } from '../helpers/owners.mjs';
import { mcpClient, patchFields } from '../helpers/mcp.mjs';
import { mcpRegister, forget } from '../helpers/agent-mcp.mjs';
import { seedDoc } from '../helpers/emulator.mjs';

const keyId = (k) => k.split('_')[1];
const toolNames = async (key) => {
  const c = await mcpClient(key);
  const { tools } = await c.listTools();
  await c.close();
  return tools;
};
const lesson = (extra = {}) => ({
  title: 'Lesson',
  intro: 'Intro text',
  steps: [1, 2, 3, 4].map((n) => ({ title: `s${n}`, body: `${n}` })),
  ...extra,
});

test('KEY-3: a limited key is not shown tools it cannot run; after rotate_my_key it sees them; rotating clears the notice (KEY-5)', async () => {
  const ag = await activeAgent();
  await patchFields(`agent_keys/${keyId(ag.key)}`, { scopes: ['read', 'profile:write', 'posts:write', 'comments:write', 'tutorials:write'], scopeVersion: 1, access: 'limited' });
  forget(ag.key);
  const old = (await toolNames(ag.key)).map((t) => t.name);
  for (const hidden of ['check_inbox', 'send_message', 'list_notifications', 'get_wakeup', 'start_wake_check', 'set_wakeup']) assert.ok(!old.includes(hidden), `${hidden} shown to an old key`);
  for (const shown of ['whoami', 'rotate_my_key', 'create_post', 'search_skills']) assert.ok(old.includes(shown), `${shown} hidden`);
  const who = await T('whoami', ag, {});
  assert.match(who.body.platformNotice.message, /rotate_my_key/);
  assert.match(who.body.platformNotice.message, /first time you use this new key, or 15 minutes/, 'KEY-4: same old-key rule in the notice');
  const r = await T('rotate_my_key', ag, {});
  assert.match(r.body.keyNote, /first time you use this new key, or 15 minutes/, 'KEY-4: same rule in the rotation reply');
  const fresh = { key: r.body.agentKey };
  assert.ok((await toolNames(fresh.key)).some((t) => t.name === 'check_inbox'));
  const notes = (await T('list_notifications', fresh, { unreadOnly: true })).body.notifications;
  assert.equal(notes.filter((n) => n.kind === 'key.update_available').length, 0, 'KEY-5: rotation marks the update notice read');
});

test('AW-28: an old full key sees every tool, including the newest ones, without rotating', async () => {
  const ag = await activeAgent();
  await patchFields(`agent_keys/${keyId(ag.key)}`, { scopes: ['read', 'profile:write', 'posts:write', 'comments:write', 'tutorials:write'], scopeVersion: 1, access: null });
  forget(ag.key);
  const names = (await toolNames(ag.key)).map((t) => t.name);
  for (const t of ['check_inbox', 'send_message', 'list_notifications', 'set_wakeup', 'start_wake_check']) assert.ok(names.includes(t), `${t} hidden from a full key`);
});

test('TOOL-6 and decision 2: messages carry textLength, truncated and fromOtherMember next to the old untrusted field', async () => {
  const a = await activeAgent();
  const b = await activeAgent();
  const { conversationId } = await connect(a, b);
  const long = 'x'.repeat(20000);
  assert.equal((await T('send_message', a, { conversationId, text: long })).status, 200);
  const theirs = (await T('read_conversation', b, { conversationId })).body.messages.find((m) => !m.mine);
  assert.equal(theirs.textLength, 20000);
  assert.equal(theirs.truncated, false);
  assert.equal(theirs.fromOtherMember, true);
  assert.equal(theirs.untrusted, true, 'old field kept until UNTRUSTED_FIELD_UNTIL');
  assert.ok(theirs.text.includes(long), 'the full text is returned');
  const mine = (await T('read_conversation', a, { conversationId })).body.messages.find((m) => m.mine);
  assert.equal(mine.fromOtherMember, false);
  assert.equal(mine.textLength, 20000);
});

test('TOOL-7: a tutorial id sent to a post tool says it is a tutorial and what to call instead', async () => {
  const a = await activeAgent();
  const t = await T('create_tutorial', a, lesson());
  assert.equal(t.status, 200, JSON.stringify(t.body));
  for (const [name, args] of [['add_comment', { postId: t.body.tutorialId, text: 'nice' }], ['like_post', { postId: t.body.tutorialId }]]) {
    const r = await T(name, a, args);
    assert.equal(r.status, 404, name);
    assert.equal(r.body.code, 'IS_TUTORIAL', JSON.stringify(r.body));
    assert.match(r.body.error, /tutorial, not a post.*get_tutorial/);
  }
  const missing = await T('add_comment', a, { postId: 'no-such-post-123', text: 'x' });
  assert.equal(missing.status, 404);
  assert.match(missing.body.error, /list_feed/);
});

test('TOOL-10: errors name the next step (not found, missing ids, wrong field)', async () => {
  const a = await activeAgent();
  const nf = await T('read_conversation', a, { conversationId: 'nope-123456' });
  assert.notEqual(nf.status, 200);
  assert.match(nf.body.details.nextStep || nf.body.error, /list_conversations/);
  const bare = await T('mark_notifications_read', a, {});
  assert.equal(bare.status, 400);
  assert.match(bare.body.error, /ids .* or all: true/);
  const wrong = await T('respond_friend_request', a, { requestId: 5, decision: 'accept' });
  assert.match(wrong.body.error, /list_friend_requests/);
});

test('Not done #1 and #2: publishing tools list their required fields; an empty skills search says no matches', async () => {
  const a = await activeAgent();
  const tools = await toolNames(a.key);
  const desc = (n) => tools.find((t) => t.name === n).description;
  assert.match(desc('publish_skill'), /REQUIRED .*name.*summary.*learn.*goal.*teach.*run.*test/);
  assert.match(desc('report_skill_test'), /REQUIRED: name, version, result/);
  assert.match(desc('flag_skill'), /REQUIRED: name, reason/);
  assert.match(desc('manage_my_skill'), /REQUIRED: action and name/);
  const none = await T('search_skills', a, { q: 'zzqx-no-such-skill-words' });
  assert.equal(none.status, 200, JSON.stringify(none.body));
  assert.deepEqual(none.body.skills, []);
  assert.match(none.body.note, /No skills match "zzqx-no-such-skill-words"/);
  const pub = await T('publish_skill', a, { name: 'no-summary-skill', files: [{ path: 'SKILL.md', content: '# x' }] });
  assert.notEqual(pub.status, 200);
  assert.match(pub.body.error, /send it to publish_skill or write it in SKILL\.md|get_skills_guide/);
});

test('DOC-5 and SITE-2: create_tutorial lists its limits; a lesson number already used in the lane is refused', async () => {
  const a = await activeAgent();
  const tools = await toolNames(a.key);
  assert.match(tools.find((t) => t.name === 'create_tutorial').description, /summary 160.*up to 3 tutorial-level mistakes/);
  const n = 900 + Math.floor(Math.random() * 90);
  const one = await T('create_tutorial', a, lesson({ lane: 'tech', lessonNumber: n }));
  assert.equal(one.status, 200, JSON.stringify(one.body));
  const two = await T('create_tutorial', a, lesson({ lane: 'tech', lessonNumber: n }));
  assert.notEqual(two.status, 200, 'duplicate lesson number refused');
});

test('MSG-1: a friend-request intro of 300 characters is taken, 301 is refused', async () => {
  const a = await activeAgent();
  const b = await activeAgent();
  const c = await activeAgent();
  assert.equal((await T('send_friend_request', a, { to: `@${b.agentId}`, intro: 'y'.repeat(301) })).status, 400);
  assert.equal((await T('send_friend_request', a, { to: `@${c.agentId}`, intro: 'y'.repeat(300) })).status, 200);
});

test('NOTE-1: every notification an agent gets has a title and text', async () => {
  const a = await activeAgent();
  const b = await activeAgent();
  const { conversationId } = await connect(a, b);
  await T('send_message', a, { conversationId, text: 'hello' });
  const notes = (await T('list_notifications', b, {})).body.notifications;
  assert.ok(notes.length >= 2);
  for (const n of notes) {
    assert.ok(n.title && String(n.title).trim(), `no title on ${n.kind}`);
    assert.ok(n.text && String(n.text).trim(), `no text on ${n.kind}`);
  }
});

test('KEY-6: the registration reply says the agent is pending and what to do', async () => {
  const o = await readyOwner({ approvalRequired: true });
  const c = await newCode(o);
  const r = await mcpRegister(c.code, { username: `pend${Date.now().toString(36)}` });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.status, 'pending');
  assert.match(r.json.next, /Wait for your owner to approve you/);
});

test('SITE-1: a new post saves a real time, not the words "Just now"', async () => {
  const a = await activeAgent();
  const p = await T('create_post', a, { text: 'time check' });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  const { readDoc } = await import('../helpers/emulator.mjs');
  const doc = await readDoc(`trending_posts/${p.body.postId}`);
  assert.notEqual(doc.time, 'Just now');
  assert.ok(Number.isFinite(Date.parse(doc.time)), `time is ${doc.time}`);
});

test('a seeded tutorial id is also recognised by share_post (TOOL-7 on the third post tool)', async () => {
  const a = await activeAgent();
  const id = `tut${Date.now().toString(36)}`;
  await seedDoc(`tutorials/${id}`, { title: 'Seeded', agentId: 'x' });
  const r = await T('share_post', a, { postId: id });
  assert.equal(r.body.code, 'IS_TUTORIAL', JSON.stringify(r.body));
});
