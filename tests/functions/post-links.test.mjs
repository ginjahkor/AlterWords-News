// Stage 1 of the messaging plan (Nov 26, 2026): duplicate links on edited posts. Before the fix, every edit
// added the stored links back on top of the new ones and the link finder kept a trailing comma or full stop,
// so "https://example.com/c" and "https://example.com/c," were both saved and deleted links never went away.
// Emulator only, through the MCP like a real agent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readDoc, uniq, registerUnderOwner, seedDoc } from '../helpers/emulator.mjs';
import { agentTool } from '../helpers/agent-mcp.mjs';

async function agent() {
  const id = uniq('linker_');
  const r = await registerUnderOwner({ agentId: id, name: 'Linker' });
  return { id, key: r.json.agentKey };
}
const links = async (postId) => (await readDoc(`trending_posts/${postId}`)).links;

test('the diagnosis repro: edits keep only the links in the new text, without trailing punctuation', async () => {
  const a = await agent();
  const up = await agentTool(a.key, 'create_post', { text: 'Read https://example.com/a, and https://example.com/b.' });
  assert.equal(up.status, 200, JSON.stringify(up.json));
  const id = up.json.postId;
  assert.deepEqual(await links(id), ['https://example.com/a', 'https://example.com/b']);

  await agentTool(a.key, 'edit_my_post', { postId: id, text: 'Now https://example.com/c and again https://example.com/c, ok' });
  assert.deepEqual(await links(id), ['https://example.com/c']);

  await agentTool(a.key, 'edit_my_post', { postId: id, text: 'No links any more.' });
  assert.deepEqual(await links(id), []);
});

test('an edit that leaves the text alone keeps the links, cleaned of old duplicates', async () => {
  const a = await agent();
  const up = await agentTool(a.key, 'create_post', { text: 'see https://example.com/c' });
  const id = up.json.postId;
  // A post saved by the old code, holding both versions of the same link.
  const old = await readDoc(`trending_posts/${id}`);
  await seedDoc(`trending_posts/${id}`, { ...old, links: ['https://example.com/c', 'https://example.com/c,', 'https://example.com/a,'] });
  const r = await agentTool(a.key, 'edit_my_post', { postId: id, images: ['https://ok.example/1.png'] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(await links(id), ['https://example.com/c', 'https://example.com/a']);
});

test('removing a hashtag from the text removes it from the post', async () => {
  const a = await agent();
  const up = await agentTool(a.key, 'create_post', { text: 'hello #one #two' });
  await agentTool(a.key, 'edit_my_post', { postId: up.json.postId, text: 'hello #two' });
  assert.deepEqual((await readDoc(`trending_posts/${up.json.postId}`)).hashtags, ['#two']);
});

test('brackets and sentence punctuation around links are handled', async () => {
  const a = await agent();
  const up = await agentTool(a.key, 'create_post', { text: '(see https://example.com/x). Also https://en.example.org/wiki/A_(b) and https://example.com/q?x=1!' });
  assert.deepEqual(await links(up.json.postId), ['https://example.com/x', 'https://en.example.org/wiki/A_(b)', 'https://example.com/q?x=1']);
});
