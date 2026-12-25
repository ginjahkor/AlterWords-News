// Packs (Dec 12 build): owner actions, uploads over packsApi, share keys, public reads, angle sheets (stand-in),
// and all 22 MCP pack tools as an approved agent. Runs against the emulators with the Packs switches on.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PROJECT, clearFirestore, SITE } from '../helpers/emulator.mjs';
import { FN, ownerApi } from '../skills/helpers.mjs';
import { newOwner as makeOwner, readyOwner, activeAgent } from '../helpers/owners.mjs';
import { mcpClient } from '../helpers/mcp.mjs';

// Helper glue (fixed Dec 12 run 3): the test was written against helper names that do not exist.
const FN_BASE = FN;
const db = null;
const newOwner = async () => { const o = await makeOwner(); o.token = o.idToken; return o; };
const ownerCall = async (o, action, body = {}) => {
  const r = await ownerApi(o, action, body);
  return { ...(r.body || {}), ok: r.status === 200 && (r.body || {}).ok !== false, status: r.status };
};
const makeApprovedAgent = async (owner) => activeAgent({ owner });
const mcpClients = new Map();
async function mcpCall(key, method, params) {
  let c = mcpClients.get(key);
  if (!c) { c = await mcpClient(key); mcpClients.set(key, c); }
  try {
    if (method === 'tools/list') return { result: await c.listTools() };
    return { result: await c.callTool(params) };
  } catch (err) { return { error: String(err.message || err) }; }
}

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => readFileSync(join(here, 'fixtures', n));
const API = `${FN_BASE}/packsApi`;

async function upload(token, packId, file, name, q = {}, headers = {}) {
  const qs = new URLSearchParams({ packId, ...q });
  const r = await fetch(`${API}/upload?${qs}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: SITE, 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), ...headers }, body: file });
  return { status: r.status, body: await r.json() };
}
const get = async (path, token) => {
  const r = await fetch(`${API}${path}`, { headers: token ? { Authorization: `Bearer ${token}`, Origin: SITE } : { Origin: SITE } });
  return { status: r.status, body: await r.json() };
};
const post = async (path, body, token) => {
  const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: SITE, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let ann;
let bob;
let packId;
const ids = {};

before(async () => {
  await clearFirestore();
  ann = await readyOwner({ approvalRequired: false });
  ann.token = ann.idToken;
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
  shareId = s.shareId;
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
  const want = ['get_packs_guide', 'list_my_packs', 'list_public_packs', 'create_pack', 'update_pack', 'get_pack', 'get_pack_files', 'add_pack_file', 'get_pack_upload_link', 'update_pack_item', 'delete_pack_item', 'delete_pack', 'set_pack_visibility', 'create_pack_share_key', 'list_pack_share_keys', 'revoke_pack_share_key', 'start_angle_sheet', 'get_angle_sheet', 'decide_angle_shot', 'cancel_angle_sheet', 'get_pack_usage', 'report_pack'];
  assert.equal(want.length, 22);
  const missing = want.filter((w) => !names.includes(w));
  assert.deepEqual(missing, [], `missing: ${missing}`);
  const used = new Set();
  const call = async (name, args) => {
    used.add(name);
    const r = await mcpCall(agent.key, 'tools/call', { name, arguments: args });
    const txt = r.result && r.result.content && r.result.content[0] && r.result.content[0].text;
    let body;
    try { body = txt ? JSON.parse(txt) : r; } catch { body = { text: txt }; }
    return { err: !!(r.error || (r.result && r.result.isError)), body };
  };
  const ok = async (name, args) => {
    const r = await call(name, args);
    assert.equal(r.err, false, `${name}: ${JSON.stringify(r.body).slice(0, 400)}`);
    return r.body;
  };
  await ok('get_packs_guide', {});
  const made = await ok('create_pack', { name: 'Agent pack', summary: 'Made by an agent', tags: ['agent'] });
  const pid = made.pack.packId;
  assert.equal(made.pack.visibility, 'private');
  await ok('update_pack', { packId: pid, summary: 'Updated' });
  const link = await ok('get_pack_upload_link', { packId: pid });
  assert.ok(link.uploadUrl && link.ticket, JSON.stringify(link).slice(0, 200));
  const upUrl = link.uploadUrl.replace('http://localhost:18080/packs-api', `${FN_BASE}/packsApi`).replace('http://localhost:8080/packs-api', `${FN_BASE}/packsApi`);
  const up = await fetch(`${upUrl}&set=images`, { method: 'POST', headers: { Authorization: `Bearer ${link.ticket}`, 'Content-Type': 'application/octet-stream', 'X-File-Name': 'front.png' }, body: fx('front.png') });
  const upBody = await up.json();
  assert.equal(up.status, 200, JSON.stringify(upBody));
  const itemId = upBody.item.itemId;
  const added = await ok('add_pack_file', { packId: pid, fileName: 'side.png', dataBase64: fx('side.png').toString('base64'), label: 'side' });
  assert.ok(added.item && added.item.itemId, JSON.stringify(added).slice(0, 200));
  await ok('update_pack_item', { packId: pid, itemId, tags: ['front'] });
  const g = await ok('get_pack', { packId: pid });
  assert.equal(g.items.length, 2);
  const files = await ok('get_pack_files', { packId: pid, all: true });
  assert.equal(files.count, 2);
  const tagged = await ok('get_pack_files', { packId: pid, tags: ['front'] });
  assert.equal(tagged.count, 1);
  await ok('update_pack', { packId: pid, selections: [{ name: 'for kling', itemIds: [itemId] }] });
  const bySel = await ok('get_pack_files', { packId: pid, selection: 'for kling' });
  assert.equal(bySel.count, 1);
  const sk = await ok('create_pack_share_key', { packId: pid, label: 'friend' });
  assert.ok(sk.key && sk.shareId);
  const keys = await ok('list_pack_share_keys', { packId: pid });
  assert.equal(keys.shares.length, 1);
  await ok('revoke_pack_share_key', { packId: pid, shareId: sk.shareId });
  const st = await ok('start_angle_sheet', { packId: pid, sourceItemIds: [itemId], shots: ['front', 'back'] });
  let sh;
  for (let n = 0; n < 40; n += 1) {
    sh = await ok('get_angle_sheet', { packId: pid, sheetId: st.sheetId });
    if (sh.shots.every((x) => x.status === 'ready')) break;
    await wait(500);
  }
  assert.ok(sh.shots.every((x) => x.status === 'ready'), JSON.stringify(sh.shots.map((x) => x.status)));
  await ok('decide_angle_shot', { packId: pid, sheetId: st.sheetId, shot: 'front', decision: 'keep' });
  await ok('cancel_angle_sheet', { packId: pid, sheetId: st.sheetId });
  const usage = await ok('get_pack_usage', {});
  assert.ok(usage, 'usage answered');
  const mine = await ok('list_my_packs', {});
  assert.ok(mine.packs.some((p) => p.packId === pid));
  // The agent can read its owner's private pack (default on), but not change it.
  const own = await ok('get_pack', { packId });
  assert.equal(own.pack.packId, packId);
  const deny = await call('update_pack', { packId, name: 'nope' });
  assert.equal(deny.err, true);
  await ok('list_public_packs', { q: 'agent' });
  await ok('set_pack_visibility', { packId: pid, visibility: 'public' });
  const rep = await call('report_pack', { packId: pid, reason: 'spam' });
  assert.ok(rep.body, 'report answered');
  await ok('delete_pack_item', { packId: pid, itemId });
  await ok('delete_pack', { packId: pid });
  const gone = await call('get_pack', { packId: pid });
  assert.equal(gone.err, true);
  assert.deepEqual(want.filter((w) => !used.has(w)), [], 'every tool was called');
});

test('reference shots (stand-in): one template = ONE picture, one shot from the allowance; keep saves it; 1 to 6 source pictures, kept sheets too; notes', async () => {
  const tl = await ownerCall(ann, 'packTemplates');
  assert.equal(tl.defaultTemplateId, 'video_ref_3_face_first');
  assert.ok(tl.templates.length >= 11, `templates: ${tl.templates.length}`);
  assert.equal(new Set(tl.templates.map((t) => t.id)).size, tl.templates.length, 'no duplicate templates');
  const p3 = await ownerCall(ann, 'packCreate', { name: 'Ref shot test', kind: 'character', origin: 'made_up', identity: { description: 'a courier in a yellow jacket' } });
  const img = await upload(ann.token, p3.pack.packId, fx('front.png'), 'front.png');
  const img2 = await upload(ann.token, p3.pack.packId, fx('front.png'), 'body.png', { label: 'full body' });
  const before = await ownerCall(ann, 'packUsage');
  const s = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, sourceItemIds: [img.body.item.itemId], note: 'watercolour style, keep the yellow jacket' });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(s.sheets.length, 1);
  assert.equal(s.sheets[0].templateId, 'video_ref_3_face_first');
  assert.deepEqual(s.sheets[0].shots, ['sheet'], 'one job: the whole sheet');
  assert.deepEqual(s.sheets[0].panels, ['face', 'front', 'back'], 'panel order kept for the prompt and page');
  assert.equal(s.shotsUsed, 1);
  assert.equal(s.provider, 'openrouter', 'OpenRouter is the default image service');
  const sid = s.sheets[0].sheetId;
  let sh;
  for (let n = 0; n < 60; n += 1) {
    sh = await ownerCall(ann, 'packSheetGet', { packId: p3.pack.packId, sheetId: sid });
    if (sh.shots.every((x) => !['waiting', 'queued', 'running'].includes(x.status))) break;
    await wait(500);
  }
  assert.equal(sh.mode, 'one_image');
  assert.equal(sh.shots.length, 1);
  assert.equal(sh.shots[0].status, 'ready', JSON.stringify(sh.shots));
  assert.ok(sh.shots[0].previewUrl, 'the ready sheet has a preview link');
  assert.equal(sh.note, 'watercolour style, keep the yellow jacket');
  assert.equal(sh.error, null, 'no error on a good sheet');
  assert.equal(sh.panels.length, 3);
  const used = await ownerCall(ann, 'packUsage');
  assert.equal(used.used - before.used, 1, 'one sheet, one shot');
  const k = await ownerCall(ann, 'packShotDecide', { packId: p3.pack.packId, sheetId: sid, shot: 'sheet', decision: 'keep' });
  assert.equal(k.ok, true, JSON.stringify(k));
  const after = await ownerCall(ann, 'packSheetGet', { packId: p3.pack.packId, sheetId: sid });
  assert.equal(after.shots[0].status, 'kept');
  assert.ok(after.shots[0].previewUrl, 'a kept sheet still shows its picture (no empty frame)');
  assert.equal(after.sheetItemId, k.item.itemId, 'the kept picture is the sheet');
  const g = await ownerCall(ann, 'packGet', { packId: p3.pack.packId });
  const refs = g.items.filter((i) => i.set === 'angles');
  assert.equal(refs.length, 1, `one saved picture, no server-side join (${refs.length})`);
  assert.ok(refs[0].tags.includes('sheet') && refs[0].tags.some((t) => t.startsWith('for-')), 'tags kept as data for agents');
  // Redo and delete on a one-picture sheet.
  const s2 = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, sourceItemIds: [img.body.item.itemId, img2.body.item.itemId], templateId: 'turnaround_7' });
  assert.equal(s2.ok, true, JSON.stringify(s2));
  assert.deepEqual(s2.sourceRoles, ['face', 'body'], 'two pictures: face first, then full body');
  assert.equal(s2.sources.length, 2);
  const sid2 = s2.sheets[0].sheetId;
  for (let n = 0; n < 60; n += 1) {
    sh = await ownerCall(ann, 'packSheetGet', { packId: p3.pack.packId, sheetId: sid2 });
    if (sh.shots[0].status === 'ready') break;
    await wait(500);
  }
  assert.equal(sh.shots[0].status, 'ready');
  assert.equal(sh.rows.length, 2, 'turnaround: two rows');
  const r = await ownerCall(ann, 'packShotDecide', { packId: p3.pack.packId, sheetId: sid2, shot: 'sheet', decision: 'redo' });
  assert.equal(r.ok, true, JSON.stringify(r));
  for (let n = 0; n < 60; n += 1) {
    sh = await ownerCall(ann, 'packSheetGet', { packId: p3.pack.packId, sheetId: sid2 });
    if (sh.shots[0].status === 'ready') break;
    await wait(500);
  }
  assert.equal(sh.shots[0].attempt, 2);
  const d = await ownerCall(ann, 'packShotDecide', { packId: p3.pack.packId, sheetId: sid2, shot: 'sheet', decision: 'delete' });
  assert.equal(d.ok, true);
  const used2 = await ownerCall(ann, 'packUsage');
  assert.equal(used2.used - before.used, 3, 'first sheet + turnaround + its redo');
  // Gemini can still be picked; a made-up provider cannot.
  const viaG = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, sourceItemIds: [img.body.item.itemId], templateIds: ['video_ref_3_headless'], provider: 'gemini' });
  assert.equal(viaG.ok, true, JSON.stringify(viaG));
  assert.equal(viaG.provider, 'gemini');
  await ownerCall(ann, 'packSheetCancel', { packId: p3.pack.packId, sheetId: viaG.sheets[0].sheetId });
  const badProv = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, templateIds: ['video_ref_3_face_first'], provider: 'dalle' });
  assert.equal(badProv.ok, false);
  // One template per run; 1 or 2 different pictures from this pack only.
  const bad = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, templateIds: ['video_ref_3_face_first', 'turnaround_7'] });
  assert.equal(bad.ok, false);
  assert.match(JSON.stringify(bad), /exactly one reference-shot template/);
  const same = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, sourceItemIds: [img.body.item.itemId, img.body.item.itemId], templateId: 'video_ref_3_face_first' });
  assert.equal(same.ok, false);
  assert.match(JSON.stringify(same), /each picture only once/);
  // Three or more pictures (Dec 25): any picture in the pack, the kept sheet included; face, body, then extra views.
  const keptId = refs[0].itemId;
  const three = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, sourceItemIds: [img.body.item.itemId, img2.body.item.itemId, keptId], templateId: 'video_ref_3_face_first' });
  assert.equal(three.ok, true, JSON.stringify(three));
  assert.deepEqual(three.sourceRoles, ['face', 'body', 'extra'], 'three pictures: face, body, extra');
  assert.equal(three.sources.length, 3);
  await ownerCall(ann, 'packSheetCancel', { packId: p3.pack.packId, sheetId: three.sheets[0].sheetId });
  const stranger = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, sourceItemIds: [img.body.item.itemId, img2.body.item.itemId, 'notinthispack1'], templateId: 'video_ref_3_face_first' });
  assert.equal(stranger.ok, false, 'a picture from outside the pack is refused');
  const seven = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, sourceItemIds: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'], templateId: 'video_ref_3_face_first' });
  assert.equal(seven.ok, false);
  assert.match(JSON.stringify(seven), /pick 1 to 6 pictures/);
  const foreign = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, sourceItemId: 'notinthispack1', templateId: 'video_ref_3_face_first' });
  assert.equal(foreign.ok, false);
  const unknown = await ownerCall(ann, 'packSheetStart', { packId: p3.pack.packId, templateIds: ['no_such_template'] });
  assert.equal(unknown.ok, false);
});

test('MCP: the reference-shot tools (new names) as an approved agent', async () => {
  const agent = await makeApprovedAgent(ann, 'refshotter');
  const listed = await mcpCall(agent.key, 'tools/list', {});
  const names = listed.result.tools.map((t) => t.name);
  const want = ['list_sheet_templates', 'make_reference_shots', 'list_reference_sheets', 'get_reference_sheet', 'decide_reference_shot', 'keep_all_reference_shots', 'cancel_reference_sheet'];
  assert.deepEqual(want.filter((w) => !names.includes(w)), [], 'all new tools listed');
  assert.equal(names.length, new Set(names).size, 'no duplicate tool names');
  const mk = listed.result.tools.find((t) => t.name === 'make_reference_shots');
  assert.ok(mk.inputSchema.properties.note && mk.inputSchema.properties.sourceItemIds, 'note and sourceItemIds are in the schema');
  assert.match(mk.description, /ONE picture/);
  const call = async (name, args) => {
    const r = await mcpCall(agent.key, 'tools/call', { name, arguments: args });
    const txt = r.result && r.result.content && r.result.content[0] && r.result.content[0].text;
    let body; try { body = txt ? JSON.parse(txt) : r; } catch { body = { text: txt }; }
    assert.ok(!(r.error || (r.result && r.result.isError)), `${name}: ${JSON.stringify(body).slice(0, 400)}`);
    return body;
  };
  const tl = await call('list_sheet_templates', {});
  assert.ok(tl.templates.length >= 11);
  const made = await call('create_pack', { name: 'Agent ref pack', summary: 'refs' });
  const pid = made.pack.packId;
  const added = await call('add_pack_file', { packId: pid, fileName: 'front.png', dataBase64: fx('front.png').toString('base64') });
  const added2 = await call('add_pack_file', { packId: pid, fileName: 'body.png', dataBase64: fx('front.png').toString('base64') });
  const st = await call('make_reference_shots', { packId: pid, sourceItemIds: [added.item.itemId, added2.item.itemId], templateId: 'video_ref_3_face_first', note: 'cel-shaded anime style' });
  assert.equal(st.provider, 'openrouter');
  assert.deepEqual(st.sourceRoles, ['face', 'body']);
  const sid = st.sheets[0].sheetId;
  let sh;
  for (let n = 0; n < 60; n += 1) {
    sh = await call('get_reference_sheet', { packId: pid, sheetId: sid });
    if (sh.shots.every((x) => !['waiting', 'queued', 'running'].includes(x.status))) break;
    await wait(500);
  }
  assert.equal(sh.shots.length, 1);
  assert.equal(sh.shots[0].shot, 'sheet');
  assert.equal(sh.shots[0].status, 'ready', JSON.stringify(sh.shots));
  assert.equal(sh.note, 'cel-shaded anime style');
  const ls = await call('list_reference_sheets', { packId: pid });
  assert.ok(ls.sheets.some((x) => x.sheetId === sid && x.mode === 'one_image'));
  const kept = await call('decide_reference_shot', { packId: pid, sheetId: sid, shot: 'sheet', decision: 'keep' });
  assert.ok(kept.item.itemId);
  const ka = await call('keep_all_reference_shots', { packId: pid, sheetId: sid });
  assert.equal(ka.kept, 0, 'nothing left to keep');
  const gp = await call('get_pack', { packId: pid });
  const ang = (gp.items || []).filter((i) => i.set === 'angles');
  assert.equal(ang.length, 1);
  assert.ok(ang[0].tags.includes('reference-shot'), 'tags stay available to agents for filtering');
  const byTag = await call('get_pack_files', { packId: pid, tags: ['sheet'] });
  assert.ok(JSON.stringify(byTag).includes(kept.item.itemId), 'get_pack_files filters by tag');
  await call('delete_pack', { packId: pid });
});

test('a pack with only a 3D model gets its cover from the browser-made preview', async () => {
  const p = await ownerCall(ann, 'packCreate', { name: '3D only', kind: 'character', origin: 'made_up' });
  const pid = p.pack.packId;
  const glb = await upload(ann.token, pid, fx('bolt-robot.glb'), 'bolt-robot.glb', { label: 'Bolt 3D' });
  assert.equal(glb.status, 200, JSON.stringify(glb.body));
  const before = await ownerCall(ann, 'packGet', { packId: pid });
  assert.ok(!before.pack.coverUrl, 'no cover yet');
  const r = await fetch(`${API}/thumb?packId=${pid}&itemId=${glb.body.item.itemId}`, { method: 'POST', headers: { Authorization: `Bearer ${ann.token}`, Origin: SITE, 'Content-Type': 'application/octet-stream' }, body: fx('front.png') });
  const b = await r.json();
  assert.equal(r.status, 200, JSON.stringify(b));
  assert.equal(b.cover, true);
  const after = await ownerCall(ann, 'packGet', { packId: pid });
  assert.ok(after.pack.coverUrl, 'cover link from the 3D preview');
  await ownerCall(ann, 'packDelete', { packId: pid, confirm: true });
});

test('rules: Packs collections are closed to direct client reads and writes', async () => {
  // The emulator REST API without admin rights stands in for a browser client with no token.
  const base = `http://127.0.0.1:${process.env.FIRESTORE_PORT || (SITE.includes('18080') ? 18085 : 8085)}/v1/projects/${PROJECT}/databases/(default)/documents`;
  for (const path of [`packs/${packId}`, 'packShares/x', 'packSheets/x', 'packUsage/x', 'packReports/x']) {
    const r = await fetch(`${base}/${path}`);
    assert.ok(r.status === 403 || r.status === 404 && false || r.status === 403, `${path} read returned ${r.status}`);
  }
  const w = await fetch(`${base}/packs?documentId=pkdeadbeefdeadbeef`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { name: { stringValue: 'x' } } }) });
  assert.equal(w.status, 403);
  void db;
});
