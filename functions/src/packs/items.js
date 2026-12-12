// Files in a pack: adding, changing, deleting, the pack page with every item, and the signed links agents take.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { COL, LIMITS, RATES, SETS, SET_LIMITS, PHOTO_UPLOADS_MAX, SET_LABEL } = require('./config');
const S = require('./store');
const F = require('./files');
const M = require('./manage');

// Which sets accept which kind of file.
const SET_FAMILIES = { images: ['image'], angles: ['image'], video: ['video'], voice: ['audio'], audio: ['audio'], '3d': ['3d'] };
const DEFAULT_SET = { image: 'images', video: 'video', audio: 'audio', '3d': '3d' };

// The summary of a 3D model the browser reads when it loads it (counts, size, materials, animations).
// The server checks its shape and keeps it, so agents can read what a model holds without downloading it.
function model3d(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) S.bad('model3d', 'must be an object.');
  const num = (k, max = 1e9) => {
    if (v[k] === undefined || v[k] === null) return null;
    const n = Number(v[k]);
    if (!Number.isFinite(n) || n < 0 || n > max) S.bad(`model3d.${k}`, 'must be a number.');
    return Math.round(n * 1000) / 1000;
  };
  const list = (k, max) => (Array.isArray(v[k]) ? v[k].slice(0, max).map((x) => S.text(`model3d.${k}`, String(x), 60)) : []);
  const dims = v.size && typeof v.size === 'object' ? ['x', 'y', 'z'].reduce((o, k) => ({ ...o, [k]: Number.isFinite(Number(v.size[k])) ? Math.round(Number(v.size[k]) * 1000) / 1000 : null }), {}) : null;
  return {
    meshes: num('meshes', 1e6),
    vertices: num('vertices'),
    triangles: num('triangles'),
    materials: list('materials', 40),
    textures: num('textures', 1e4),
    animations: list('animations', 40),
    size: dims,
    units: S.text('model3d.units', v.units, 20) || 'model units',
    upAxis: S.text('model3d.upAxis', v.upAxis, 4) || 'y',
    rigged: v.rigged === true,
    description: S.text('model3d.description', v.description, 600),
  };
}

async function counts(packId) {
  const items = await S.listItems(packId);
  const c = Object.fromEntries(SETS.map((s) => [s, 0]));
  let bytes = 0;
  let photos = 0;
  for (const it of items) {
    c[it.set] = (c[it.set] || 0) + 1;
    bytes += it.bytes || 0;
    if (it.set === 'images' && (it.source || 'upload') === 'upload') photos += 1;
  }
  return { c, bytes, total: items.length, photos, items };
}

// Adds one file. buf is the raw bytes; the type is read from the bytes. opts: set, label, tags, notes, model3d,
// source ('upload', 'generated', 'rendered', 'standin'), shot, sheetId, parentItemId, thumb (a small preview).
async function add(who, packId, buf, fileName, opts = {}) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  await checkLimits([rule('packs_upload_day', M.whoKey(who), RATES.uploadDay)]);
  if (!Buffer.isBuffer(buf) || !buf.length) fail(400, 'file: no file was sent.', { field: 'file' });
  const kind = F.sniff(buf, fileName);
  if (!kind) fail(415, 'file: this type is not accepted. Use JPG, PNG or WebP pictures; MP4, MOV or WebM video; MP3, WAV, M4A, OGG or FLAC audio; GLB, glTF, OBJ, FBX, USDZ or a ZIP of a 3D model.', { field: 'file', code: 'BAD_TYPE' });
  if (kind.family === 'heic') fail(415, 'file: iPhone HEIC pictures cannot be read here yet. Share the photo as JPG (on iPhone: Settings > Camera > Formats > Most Compatible), then upload again.', { field: 'file', code: 'HEIC' });
  const setName = opts.set ? S.set(opts.set) : DEFAULT_SET[kind.family];
  if (!SET_FAMILIES[setName].includes(kind.family)) S.bad('set', `${SET_LABEL[setName]} holds ${SET_FAMILIES[setName].join(' or ')} files, and this file is ${kind.family === '3d' ? 'a 3D model' : `a ${kind.family} file`}.`);
  const lim = SET_LIMITS[setName];
  if (buf.length > lim.bytes) fail(413, `file: ${SET_LABEL[setName]} files can be up to ${Math.round(lim.bytes / 1048576)} MB (this one is ${(buf.length / 1048576).toFixed(1)} MB).`, { field: 'file', code: 'TOO_BIG' });
  const now = await counts(pack.id);
  const source = ['upload', 'generated', 'rendered', 'standin'].includes(opts.source) ? opts.source : 'upload';
  if (setName === 'images' && source === 'upload' && now.photos >= PHOTO_UPLOADS_MAX) fail(429, `A pack can hold up to ${PHOTO_UPLOADS_MAX} uploaded photos for now.`, { code: 'PHOTO_LIMIT' });
  if ((now.c[setName] || 0) >= lim.count) fail(429, `${SET_LABEL[setName]} can hold up to ${lim.count} files in one pack.`, { code: 'SET_LIMIT' });
  const acct = await M.readStats(S.accountKey(pack));
  if (acct.bytes + buf.length > LIMITS.bytesPerAccount) fail(429, 'This account has reached its 10 GB of pack storage for now.', { code: 'STORAGE_LIMIT' });

  const itemId = S.newItemId();
  const path = F.filePath(pack.id, itemId, `original.${kind.ext}`);
  await F.saveFile(path, buf, kind.mime);
  let thumbPath = null;
  if (opts.thumb && Buffer.isBuffer(opts.thumb) && opts.thumb.length <= 600 * 1024) {
    const t = F.sniff(opts.thumb, 'thumb.webp');
    if (t && t.family === 'image') {
      thumbPath = F.filePath(pack.id, itemId, `thumb.${t.ext}`);
      await F.saveFile(thumbPath, opts.thumb, t.mime);
    }
  }
  const dims = kind.family === 'image' ? F.imageSize(buf) : null;
  const { FieldValue } = admin();
  const doc = {
    set: setName,
    family: kind.family,
    mime: kind.mime,
    format: kind.format,
    label: S.text('label', opts.label, LIMITS.label) || String(fileName || `${kind.format} file`).slice(0, LIMITS.label),
    tags: S.tags('tags', opts.tags, LIMITS.itemTags),
    notes: S.text('notes', opts.notes, LIMITS.notes),
    bytes: buf.length,
    width: dims ? dims.width : null,
    height: dims ? dims.height : null,
    durationSec: Number.isFinite(Number(opts.durationSec)) && Number(opts.durationSec) > 0 ? Math.round(Number(opts.durationSec) * 10) / 10 : null,
    path,
    thumbPath,
    source,
    shot: opts.shot || null,
    sheetId: opts.sheetId || null,
    // Reference shots: which template and panel made it, and the video models the template suits, so agents can
    // pick shots per model without reading tags.
    refShot: opts.refShot && typeof opts.refShot === 'object' ? { templateId: String(opts.refShot.templateId || '').slice(0, 41), panel: String(opts.refShot.panel || '').slice(0, 31), view: String(opts.refShot.view || '').slice(0, 30), framing: String(opts.refShot.framing || '').slice(0, 20), suits: (opts.refShot.suits || []).map(String).slice(0, 12), score: Number.isFinite(opts.refShot.score) ? opts.refShot.score : null, combined: opts.refShot.combined === true } : null,
    parentItemId: opts.parentItemId ? S.validItemId(opts.parentItemId, 'fromItemId') : null,
    model3d: kind.family === '3d' ? model3d(opts.model3d) : null,
    flags: source === 'standin' ? ['stand-in'] : [],
    version: 1,
    createdBy: who.type === 'agent' ? `a:${who.agentId}` : `u:${who.uid}`,
    createdAt: FieldValue.serverTimestamp(),
  };
  await S.itemRef(pack.id, itemId).set(doc);
  const patch = { [`counts.${setName}`]: FieldValue.increment(1), itemCount: FieldValue.increment(1), bytes: FieldValue.increment(buf.length), updatedAt: FieldValue.serverTimestamp() };
  if (!pack.coverItemId && kind.family === 'image') patch.coverItemId = itemId;
  await S.packRef(pack.id).update(patch);
  await M.bumpStats(S.accountKey(pack), { bytes: buf.length });
  return { item: S.itemView({ id: itemId, ...doc, createdAt: new Date() }) };
}

// Label, tags, notes, the 3D summary, or moving an image between Images and Angles. Only fields sent change.
async function update(who, input = {}) {
  M.on();
  const { pack } = await S.mustAccess(input.packId, who, 'edit');
  const it = await S.loadItem(pack.id, input.itemId);
  if (!it) fail(404, 'No item with that id in this pack.', { code: 'NOT_FOUND' });
  const allowed = ['packId', 'itemId', 'label', 'tags', 'notes', 'model3d', 'set'];
  for (const k of Object.keys(input)) if (!allowed.includes(k)) S.bad(k, `is not something you can change on an item. You can change: ${allowed.slice(2).join(', ')}.`);
  const patch = {};
  if ('label' in input) patch.label = S.text('label', input.label, LIMITS.label, { required: true });
  if ('tags' in input) patch.tags = S.tags('tags', input.tags, LIMITS.itemTags);
  if ('notes' in input) patch.notes = S.text('notes', input.notes, LIMITS.notes);
  if ('model3d' in input) {
    if (it.family !== '3d') S.bad('model3d', 'only 3D items have a 3D summary.');
    patch.model3d = model3d(input.model3d);
  }
  if ('set' in input && input.set !== it.set) {
    const to = S.set(input.set);
    if (!SET_FAMILIES[to].includes(it.family)) S.bad('set', `${SET_LABEL[to]} cannot hold this ${it.family} file.`);
    patch.set = to;
  }
  if (!Object.keys(patch).length) S.bad('itemId', 'nothing to change was sent.');
  const { FieldValue } = admin();
  await S.itemRef(pack.id, it.id).update(patch);
  const pp = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.set) Object.assign(pp, { [`counts.${it.set}`]: FieldValue.increment(-1), [`counts.${patch.set}`]: FieldValue.increment(1) });
  await S.packRef(pack.id).update(pp);
  return { item: S.itemView({ ...it, ...patch }) };
}

async function remove(who, { packId, itemId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const it = await S.loadItem(pack.id, itemId);
  if (!it) fail(404, 'No item with that id in this pack.', { code: 'NOT_FOUND' });
  await S.itemRef(pack.id, it.id).delete();
  await F.removeFile(it.path);
  if (it.thumbPath) await F.removeFile(it.thumbPath);
  const { FieldValue } = admin();
  const patch = { [`counts.${it.set}`]: FieldValue.increment(-1), itemCount: FieldValue.increment(-1), bytes: FieldValue.increment(-(it.bytes || 0)), updatedAt: FieldValue.serverTimestamp() };
  if (pack.coverItemId === it.id) patch.coverItemId = null;
  const sel = (pack.selections || []).map((s) => ({ ...s, itemIds: s.itemIds.filter((x) => x !== it.id) })).filter((s) => s.itemIds.length);
  if (sel.length !== (pack.selections || []).length || sel.some((s, i) => s.itemIds.length !== pack.selections[i].itemIds.length)) patch.selections = sel;
  await S.packRef(pack.id).update(patch);
  await M.bumpStats(S.accountKey(pack), { bytes: -(it.bytes || 0) });
  return { deleted: true, itemId: it.id };
}

// Every read of a pack is logged, so the owner can see who read what.
async function logRead(pack, who, action, itemCount = 0) {
  const by = who.type === 'agent' ? { type: 'agent', agentId: who.agentId } : who.type === 'person' ? { type: 'person', uid: who.uid } : who.type === 'key' ? { type: 'key', shareId: who.shareId, label: who.label || '' } : { type: 'public' };
  if (who.type === 'person' && pack.ownerType === 'person' && pack.ownerUid === who.uid) return; // the owner's own looks are not logged
  const { db, FieldValue } = admin();
  await db.collection(COL.reads).doc(pack.id).collection('log').add({ by, action, itemCount, at: FieldValue.serverTimestamp() }).catch(() => {});
  if (who.type === 'key' && who.shareId) await db.collection(COL.shares).doc(who.shareId).update({ uses: FieldValue.increment(1), lastUsedAt: FieldValue.serverTimestamp() }).catch(() => {});
}

function thumbLink(pack, it, who, minutes = 60) {
  if (it.family !== 'image' && !it.thumbPath) return null;
  const { token } = F.signLink({ packId: pack.id, itemId: it.id, version: it.version, shareId: who.shareId, part: it.thumbPath ? 'thumb' : 'original', minutes });
  return F.linkUrl(token);
}

// The pack and every item with its tags and details. No file links here: ask for links with get_pack_files.
// withThumbs: small preview links for the site (pictures only).
async function getPack(who, { packId, withThumbs = false }) {
  M.on();
  const { pack, level } = await S.mustAccess(packId, who, 'read');
  await checkLimits([rule('packs_read_min', who.type === 'agent' ? `a:${who.agentId}` : who.type === 'person' ? `u:${who.uid}` : `k:${who.shareId || who.ip || 'public'}`, RATES.readMinute)]);
  const items = await S.listItems(pack.id);
  const out = items.map((it) => {
    const v = S.itemView(it);
    if (withThumbs) v.thumbUrl = thumbLink(pack, it, who);
    return v;
  });
  const sheets = S.canEdit(level) ? await sheetsSummary(pack.id) : [];
  await logRead(pack, who, 'view', 0);
  const view = S.packView(pack, level);
  if (withThumbs && pack.coverItemId) {
    const c = items.find((i) => i.id === pack.coverItemId);
    if (c) view.coverUrl = thumbLink(pack, c, who);
  }
  return { pack: view, items: out, sets: SETS.map((s) => ({ set: s, label: SET_LABEL[s], count: items.filter((i) => i.set === s).length })), sheets };
}

async function sheetsSummary(packId) {
  const snap = await S.packRef(packId).collection('sheets').orderBy('createdAt', 'desc').limit(10).get();
  return snap.docs.map((d) => ({ sheetId: d.id, status: d.get('status'), quality: d.get('quality'), shots: Object.keys(d.get('shots') || {}).length }));
}

// Signed links for exactly what the agent asks for: one item, a list, a set, a saved selection, items with a
// tag, or everything. Nothing is bundled unless asked. Links last 5 to 60 minutes (60 by default).
async function links(who, input = {}) {
  M.on();
  const { pack } = await S.mustAccess(input.packId, who, 'read');
  await checkLimits([rule('packs_links_min', who.type === 'agent' ? `a:${who.agentId}` : who.type === 'person' ? `u:${who.uid}` : `k:${who.shareId || 'public'}`, RATES.linksMinute)]);
  const allowed = ['packId', 'key', 'itemIds', 'set', 'sets', 'selection', 'tags', 'all', 'minutes'];
  for (const k of Object.keys(input)) if (!allowed.includes(k)) S.bad(k, `is not a choice here. Use one of: itemIds, set, sets, selection, tags, all (and minutes).`);
  const items = await S.listItems(pack.id);
  let pick = null;
  const chosen = ['itemIds', 'set', 'sets', 'selection', 'tags', 'all'].filter((k) => input[k] !== undefined && input[k] !== null && input[k] !== false && !(Array.isArray(input[k]) && !input[k].length));
  if (!chosen.length) S.bad('itemIds', 'say what you want: itemIds (one or more), set, sets, selection (a saved selection name), tags, or all: true.');
  if (input.itemIds) {
    const ids = Array.isArray(input.itemIds) ? input.itemIds : [input.itemIds];
    if (ids.length > 200) S.bad('itemIds', 'can list at most 200 items at once.');
    const want = new Set(ids.map((id) => S.validItemId(id, 'itemIds')));
    pick = items.filter((i) => want.has(i.id));
    const missing = [...want].filter((id) => !pick.some((i) => i.id === id));
    if (missing.length) S.bad('itemIds', `not in this pack: ${missing.slice(0, 5).join(', ')}.`);
  } else if (input.all === true) {
    pick = items;
  } else if (input.selection) {
    const s = (pack.selections || []).find((x) => x.name.toLowerCase() === String(input.selection).toLowerCase());
    if (!s) S.bad('selection', `no saved selection called "${String(input.selection).slice(0, 60)}". Saved: ${(pack.selections || []).map((x) => x.name).join(', ') || 'none yet'}.`);
    pick = items.filter((i) => s.itemIds.includes(i.id));
  } else {
    pick = items;
    if (input.set || input.sets) {
      const sets = (input.sets || [input.set]).map((x) => S.set(x, input.sets ? 'sets' : 'set'));
      pick = pick.filter((i) => sets.includes(i.set));
    }
    if (input.tags) {
      const t = S.tags('tags', input.tags, 20);
      pick = pick.filter((i) => t.every((x) => (i.tags || []).includes(x)));
    }
  }
  const minutes = F.clampMinutes(input.minutes);
  const files = pick.map((it) => {
    const { token, expiresAt } = F.signLink({ packId: pack.id, itemId: it.id, version: it.version, shareId: who.shareId, minutes });
    return { itemId: it.id, set: it.set, type: it.family, format: it.format, mime: it.mime, label: it.label, tags: it.tags || [], bytes: it.bytes, width: it.width || null, height: it.height || null, url: F.linkUrl(token), expiresAt };
  });
  await logRead(pack, who, 'links', files.length);
  return { packId: pack.id, minutes, count: files.length, files };
}

// Serves a file for a signed link. Checks the item still exists at the same version, the pack is not removed,
// and a share key the link was made with has not been revoked.
async function serve(token) {
  M.on();
  const t = F.readLink(token);
  const pack = await S.loadPack(t.p);
  if (!pack || pack.status === 'removed') fail(404, 'This file is no longer available.');
  if (t.s) {
    const sh = await admin().db.collection(COL.shares).doc(t.s).get();
    if (!sh.exists || sh.get('revoked') === true || sh.get('packId') !== pack.id) fail(403, 'The share key for this link was turned off.');
  }
  // An angle-shot candidate waiting for review: "<sheetId>:<shot>", version = the attempt.
  const cand = /^(sh[a-f0-9]{12}):([a-z_]{2,40})$/.exec(t.i);
  if (cand) {
    const sh = await S.sheetRef(pack.id, cand[1]).get();
    const st = sh.exists ? (sh.get('shots') || {})[cand[2]] : null;
    if (!st || st.status !== 'ready' || st.attempt !== t.v || !st.candidatePath) fail(404, 'This shot is no longer waiting for review.');
    const buf = await F.readFile(st.candidatePath);
    return { buf, mime: F.sniff(buf, 'x.png').mime, name: `${cand[2]}.png` };
  }
  const it = await S.loadItem(pack.id, t.i);
  if (!it || (it.version || 1) !== t.v) fail(404, 'This file is no longer available.');
  const path = t.t === 'thumb' && it.thumbPath ? it.thumbPath : it.path;
  const buf = await F.readFile(path);
  const mime = t.t === 'thumb' && it.thumbPath ? F.sniff(buf, 'x').mime : it.mime;
  return { buf, mime, name: `${(it.label || it.id).replace(/[^\w.-]+/g, '-').slice(0, 60)}.${path.split('.').pop()}` };
}

async function readsLog(who, { packId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'oversee');
  const snap = await admin().db.collection(COL.reads).doc(pack.id).collection('log').orderBy('at', 'desc').limit(100).get();
  return { packId: pack.id, reads: snap.docs.map((d) => ({ ...d.data(), at: S.iso(d.get('at')) })) };
}

module.exports = { add, update, remove, getPack, links, serve, readsLog, logRead, counts, model3d, thumbLink, SET_FAMILIES };
