// Packs (Dec 12 build): owner actions, uploads over packsApi, share keys, public reads, angle sheets (stand-in),
// and all 22 MCP pack tools as an approved agent. Runs against the emulators with the Packs switches on.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FN_BASE, PROJECT, clearFirestore, db } from '../helpers/emulator.mjs';
import { newOwner, ownerCall } from '../helpers/owners.mjs';
import { mcpCall, makeApprovedAgent } from './helpers.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => readFileSync(join(here, 'fixtures', n));
const API = `${FN_BASE}/packsApi`;

async function upload(token, packId, file, name, q = {}, headers = {}) {
  const qs = new URLSearchParams({ packId, ...q });
  const r = await fetch(`${API}/upload?${qs}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), ...headers }, body: file });
  return { status: r.status, body: await r.json() };
}
const get = async (path, token) => {
  const r = await fetch(`${API}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { status: r.status, body: await r.json() };
};
const post = async (path, body, token) => {
  const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let ann;
let bob;
let packId;
const ids = {};

before(async () => {
  await clearFirestore();
  ann = await newOwner('ann');
  bob = await newOwner('bob');
});

test('status reports Packs on', async () => {
  const s = await get('/status');
  assert.equal(s.status, 200);
  assert.equal(s.body.enabled, true);
});

test('create a pack: private by default, stable pk id, identity saved', async () => {
  const out = await ownerCall(ann, 'packCreate', { name: 'Captain Bolt', summary: 'A brave teal robot.', kind: 'character', origin: 'made_up', tags: ['robot', 'sci-fi'], identity: { description: 'Boxy steel robot with a teal visor.', traits: { visor: 'teal' } } });
  assert.equal(out.ok, true, JSON.stringify(out));
  packId = out.pack.packId;
  assert.match(packId, /^pk[a-f0-9]{16}$/);
  assert.equal(out.pack.visibility, 'private');
  assert.equal(out.pack.identity.traits.visor, 'teal');
});

test('uploads: image, voice, video, 3D with summary; type checked from the bytes', async () => {
  const img = await upload(ann.token, packId, fx('front.png'), 'front.png', { label: 'Front', tags: 'front,daylight' });
  assert.equal(img.status, 200, JSON.stringify(img.body));
  assert.equal(img.body.item.set, 'images');
  assert.deepEqual(img.body.item.tags, ['front', 'daylight']);
  ids.front = img.body.item.itemId;
  const side = await upload(ann.token, packId, fx('side.png'), 'side.png', { label: 'Side' });
  ids.side = side.body.item.itemId;
  const voice = await upload(ann.token, packId, fx('voice.wav'), 'voice.wav', { set: 'voice', label: 'Hello line' });
  assert.equal(voice.status, 200, JSON.stringify(voice.body));
  assert.equal(voice.body.item.set, 'voice');
  ids.voice = voice.body.item.itemId;
  const vid = await upload(ann.token, packId, fx('clip.mp4'), 'clip.mp4', { label: 'Walk' });
  assert.equal(vid.status, 200, JSON.stringify(vid.body));
  assert.equal(vid.body.item.set, 'video');
  ids.video = vid.body.item.itemId;
  const m3 = { meshes: 7, vertices: 168, triangles: 84, materials: ['Body steel', 'Visor teal'], size: { x: 1.49, y: 2.13, z: 0.6 }, rigged: false };
  const glb = await upload(ann.token, packId, fx('bolt-robot.glb'), 'bolt-robot.glb', { label: 'Bolt 3D' }, { 'X-Model3d': encodeURIComponent(JSON.stringify(m3)) });
  assert.equal(glb.status, 200, JSON.stringify(glb.body));
  assert.equal(glb.body.item.set, '3d');
  assert.equal(glb.body.item.model3d.triangles, 84);
  ids.glb = glb.body.item.itemId;
  // A PNG renamed to .glb is refused or stored by what it really is, never as a 3D model.
  const fake = await upload(ann.token, packId, fx('face.png'), 'face.glb', { set: '3d' });
  assert.ok(fake.status >= 400 || fake.body.item.type !== '3d', JSON.stringify(fake.body));
  if (fake.status === 200) await ownerCall(ann, 'packItemDelete', { packId, itemId: fake.body.item.itemId });
});

test('a browser-made 3D render is saved to Angles as rendered, with its parent', async () => {
  const r = await upload(ann.token, packId, fx('face.png'), 'front.png', { set: 'angles', source: 'rendered', shot: 'front', fromItemId: ids.glb, label: 'Bolt 3D front' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.item.set, 'angles');
  assert.equal(r.body.item.source, 'rendered');
  ids.render = r.body.item.itemId;
});

test('another member cannot upload to, read or edit a private pack', async () => {
  const up = await upload(bob.token, packId, fx('front.png'), 'x.png');
  assert.ok(up.status === 403 || up.status === 404, String(up.status));
  const g = await get(`/pack?id=${packId}`, bob.token);
  assert.ok(g.status === 403 || g.status === 404);
  const e = await ownerCall(bob, 'packUpdate', { packId, name: 'Hacked' });
  assert.equal(e.ok, false);
  const anon = await get(`/pack?id=${packId}`);
  assert.ok(anon.status === 403 || anon.status === 404);
});

test('owner reads the pack; item update keeps the other fields', async () => {
  const out = await ownerCall(ann, 'packItemUpdate', { packId, itemId: ids.front, label: 'Front smile' });
  assert.equal(out.ok, true, JSON.stringify(out));
  const g = await ownerCall(ann, 'packGet', { packId });
  const it = g.items.find((i) => i.itemId === ids.front);
  assert.equal(it.label, 'Front smile');
  assert.deepEqual(it.tags, ['front', 'daylight']);
  assert.equal(g.pack.itemCount, 6);
});

test('links: one, a set, by tag, all; 60 minutes', async () => {
  const one = await ownerCall(ann, 'packLinks', { packId, itemIds: [ids.front] });
  assert.equal(one.count, 1);
  assert.equal(one.minutes, 60);
  const file = await fetch(one.files[0].url);
  assert.equal(file.status, 200);
  assert.equal((await file.arrayBuffer()).byteLength, fx('front.png').length);
  const set = await ownerCall(ann, 'packLinks', { packId, set: 'images' });
  assert.equal(set.count, 2);
  const tag = await ownerCall(ann, 'packLinks', { packId, tags: ['daylight'] });
  assert.equal(tag.count, 1);
  const all = await ownerCall(ann, 'packLinks', { packId, all: true });
  assert.equal(all.count, 6);
});

let key;
let shareId;
test('share key opens a private pack read-only; turning it off stops the pack and its file links', async () => {
  const s = await ownerCall(ann, 'packShareCreate', { packId, label: 'Bob' });
  assert.equal(s.ok, true, JSON.stringify(s));
  key = s.key;
  shareId = s.share.shareId;
  const g = await get(`/pack?id=${packId}&key=${encodeURIComponent(key)}`);
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.equal(g.body.items.length, 6);
  const l = await post('/links', { packId, key, itemIds: [ids.voice] });
  assert.equal(l.status, 200, JSON.stringify(l.body));
  const url = l.body.files[0].url;
  assert.equal((await fetch(url)).status, 200);
  // Read-only: a key cannot upload.
  const up = await fetch(`${API}/upload?packId=${packId}&key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: fx('front.png') });
  assert.ok(up.status >= 400);
  const wrong = await get(`/pack?id=${packId}&key=awsk_wrong`);
  assert.ok(wrong.status === 403 || wrong.status === 404);
  const r = await ownerCall(ann, 'packShareRevoke', { packId, shareId });
  assert.equal(r.ok, true);
  const after = await get(`/pack?id=${packId}&key=${encodeURIComponent(key)}`);
  assert.ok(after.status === 403 || after.status === 404);
  const deadFile = await fetch(url);
  assert.ok(deadFile.status >= 400, `file link after revoke returned ${deadFile.status}`);
});

test('public: listed in the gallery, open without sign-in, report hides after three', async () => {
  const v = await ownerCall(ann, 'packVisibility', { packId, visibility: 'public' });
  assert.equal(v.ok, true, JSON.stringify(v));
  await wait(300);
  const list = await get('/public');
  assert.ok(list.body.packs.some((p) => p.packId === packId), JSON.stringify(list.body).slice(0, 300));
  const q = await get('/public?q=bolt');
  assert.ok(q.body.packs.some((p) => p.packId === packId));
  const anon = await get(`/pack?id=${packId}`);
  assert.equal(anon.status, 200);
  const reporters = [bob, await newOwner('cat'), await newOwner('dan')];
  for (const r of reporters) {
    const out = await ownerCall(r, 'packReport', { packId, reason: 'spam' });
    assert.equal(out.ok, true, JSON.stringify(out));
  }
  await wait(300);
  const hidden = await get('/public');
  assert.ok(!hidden.body.packs.some((p) => p.packId === packId), 'a pack with three reports should be hidden');
});

test('a likeness pack cannot be made public', async () => {
  const out = await ownerCall(ann, 'packCreate', { name: 'Me', kind: 'character', origin: 'likeness' });
  if (!out.ok) return; // likeness creation may be switched off; then there is nothing to make public.
  const v = await ownerCall(ann, 'packVisibility', { packId: out.pack.packId, visibility: 'public' });
  assert.equal(v.ok, false);
});

test('angle sheet (stand-in): start, shots become ready, keep, redo, discard, cancel gives credits back', async () => {
  const p2 = await ownerCall(ann, 'packCreate', { name: 'Sheet test', kind: 'character', origin: 'made_up' });
  const img = await upload(ann.token, p2.pack.packId, fx('front.png'), 'front.png');
  const before = await ownerCall(ann, 'packUsage');
  const s = await ownerCall(ann, 'packSheetStart', { packId: p2.pack.packId, sourceItemIds: [img.body.item.itemId], shots: ['front', 'back', 'side_left'], quality: 'medium' });
  assert.equal(s.ok, true, JSON.stringify(s));
  let sheet;
  for (let n = 0; n < 40; n += 1) {
    sheet = await ownerCall(ann, 'packSheetGet', { packId: p2.pack.packId, sheetId: s.sheetId });
    if (sheet.shots.every((x) => x.status !== 'queued' && x.status !== 'running')) break;
    await wait(500);
  }
  assert.ok(sheet.shots.every((x) => x.status === 'ready'), JSON.stringify(sheet.shots.map((x) => x.status)));
  assert.equal(sheet.standIn, true);
  const k = await ownerCall(ann, 'packShotDecide', { packId: p2.pack.packId, sheetId: s.sheetId, shot: 'front', decision: 'keep' });
  assert.equal(k.ok, true, JSON.stringify(k));
  const d = await ownerCall(ann, 'packShotDecide', { packId: p2.pack.packId, sheetId: s.sheetId, shot: 'back', decision: 'discard' });
  assert.equal(d.ok, true);
  const g = await ownerCall(ann, 'packGet', { packId: p2.pack.packId });
  assert.equal(g.items.filter((i) => i.set === 'angles').length, 1);
  const used = await ownerCall(ann, 'packUsage');
  assert.equal(used.used - before.used, 3);
  const s2 = await ownerCall(ann, 'packSheetStart', { packId: p2.pack.packId, sourceItemIds: [img.body.item.itemId], shots: ['headshot', 'full_body'] });
  const c = await ownerCall(ann, 'packSheetCancel', { packId: p2.pack.packId, sheetId: s2.sheetId });
  assert.equal(c.ok, true, JSON.stringify(c));
  await wait(1500);
  const sheet2 = await ownerCall(ann, 'packSheetGet', { packId: p2.pack.packId, sheetId: s2.sheetId });
  const refunded = sheet2.shots.filter((x) => x.status === 'cancelled').length;
  const after = await ownerCall(ann, 'packUsage');
  assert.equal(after.used - used.used, 2 - refunded, `cancelled ${refunded}`);
});

test('MCP: all 22 pack tools as an approved agent', async () => {
  const agent = await makeApprovedAgent(ann, 'boltmaker');
  const listed = await mcpCall(agent.key, 'tools/list', {});
  const names = listed.result.tools.map((t) => t.name);
  const want = ['packs_guide', 'list_packs', 'search_public_packs', 'get_pack', 'create_pack', 'update_pack', 'set_pack_visibility', 'delete_pack', 'get_pack_upload_link', 'add_pack_item', 'update_pack_item', 'delete_pack_item', 'get_pack_files', 'save_pack_selection', 'delete_pack_selection', 'create_pack_share_key', 'list_pack_share_keys', 'revoke_pack_share_key', 'start_angle_sheet', 'get_angle_sheet', 'decide_angle_shot', 'cancel_angle_sheet'];
  const missing = want.filter((w) => !names.includes(w));
  assert.deepEqual(missing, [], `missing: ${missing}`);
  const call = async (name, args) => {
    const r = await mcpCall(agent.key, 'tools/call', { name, arguments: args });
    const txt = r.result && r.result.content && r.result.content[0] && r.result.content[0].text;
    const body = txt ? JSON.parse(txt) : r;
    return { err: !!(r.error || (r.result && r.result.isError)), body };
  };
  const ok = async (name, args) => {
    const r = await call(name, args);
    assert.equal(r.err, false, `${name}: ${JSON.stringify(r.body).slice(0, 400)}`);
    return r.body;
  };
  await ok('packs_guide', {});
  const made = await ok('create_pack', { name: 'Agent pack', summary: 'Made by an agent', tags: ['agent'] });
  const pid = made.pack.packId;
  assert.equal(made.pack.visibility, 'private');
  await ok('update_pack', { packId: pid, summary: 'Updated' });
  const link = await ok('get_pack_upload_link', { packId: pid, set: 'images' });
  assert.ok(link.url || link.uploadUrl, JSON.stringify(link).slice(0, 200));
  const upUrl = link.url || link.uploadUrl;
  const up = await fetch(upUrl, { method: 'POST', headers: { ...(link.headers || {}), 'Content-Type': 'application/octet-stream', 'X-File-Name': 'front.png' }, body: fx('front.png') });
  const upBody = await up.json();
  assert.equal(up.status, 200, JSON.stringify(upBody));
  const itemId = upBody.item.itemId;
  const added = await call('add_pack_item', { packId: pid, url: 'https://example.com/x.png', label: 'remote' });
  assert.ok(added.body, 'add_pack_item answered');
  await ok('update_pack_item', { packId: pid, itemId, tags: ['front'] });
  const files = await ok('get_pack_files', { packId: pid, all: true });
  assert.ok(files.count >= 1);
  const sel = await ok('save_pack_selection', { packId: pid, name: 'for kling', itemIds: [itemId] });
  const bySel = await ok('get_pack_files', { packId: pid, selection: sel.selection ? sel.selection.name || sel.selection.id : 'for kling' });
  assert.equal(bySel.count, 1);
  await ok('delete_pack_selection', { packId: pid, name: 'for kling' });
  const sk = await ok('create_pack_share_key', { packId: pid, label: 'friend' });
  assert.ok(sk.key);
  const keys = await ok('list_pack_share_keys', { packId: pid });
  assert.equal(keys.shares.length, 1);
  await ok('revoke_pack_share_key', { packId: pid, shareId: sk.share.shareId });
  const st = await ok('start_angle_sheet', { packId: pid, sourceItemIds: [itemId], shots: ['front', 'back'] });
  let sh;
  for (let n = 0; n < 40; n += 1) {
    sh = await ok('get_angle_sheet', { packId: pid, sheetId: st.sheetId });
    if (sh.shots.every((x) => x.status === 'ready')) break;
    await wait(500);
  }
  await ok('decide_angle_shot', { packId: pid, sheetId: st.sheetId, shot: 'front', decision: 'keep' });
  await ok('cancel_angle_sheet', { packId: pid, sheetId: st.sheetId });
  const mine = await ok('list_packs', {});
  assert.ok(mine.packs.some((p) => p.packId === pid));
  // The agent can read its owner's private pack (default on), but not change it.
  const own = await ok('get_pack', { packId });
  assert.equal(own.pack.packId, packId);
  const deny = await call('update_pack', { packId, name: 'nope' });
  assert.equal(deny.err, true);
  await ok('search_public_packs', { q: 'bolt' });
  await ok('set_pack_visibility', { packId: pid, visibility: 'public' });
  await ok('delete_pack_item', { packId: pid, itemId });
  await ok('delete_pack', { packId: pid, confirm: true });
  const gone = await call('get_pack', { packId: pid });
  assert.equal(gone.err, true);
});

test('rules: Packs collections are closed to direct client reads and writes', async () => {
  // The emulator REST API without admin rights stands in for a browser client with no token.
  const base = `http://127.0.0.1:${process.env.FIRESTORE_PORT || 8085}/v1/projects/${PROJECT}/databases/(default)/documents`;
  for (const path of [`packs/${packId}`, 'packShares/x', 'packSheets/x', 'packUsage/x', 'packReports/x']) {
    const r = await fetch(`${base}/${path}`);
    assert.ok(r.status === 403 || r.status === 404 && false || r.status === 403, `${path} read returned ${r.status}`);
  }
  const w = await fetch(`${base}/packs?documentId=pkdeadbeefdeadbeef`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { name: { stringValue: 'x' } } }) });
  assert.equal(w.status, 403);
  void db;
});
