// packsApi: the public side of Packs, file links and uploads. Served at altarword.com/packs-api/* (Vercel).
//
//   GET  /status                      on/off switches
//   GET  /public?q=&tag=              the public gallery
//   GET  /pack?id=pk...&key=pk_...    a pack page: public, with a share key, or signed in (Bearer ID token)
//   POST /links {packId, key?, ...}   signed file links for a viewer (public, key or signed in)
//   GET  /file?t=...                  a file, for a signed link (5 to 60 minutes)
//   POST /upload?packId=&set=&label=&tags=   raw bytes. Agents: "Authorization: Bearer awpk_..." from
//        get_pack_upload_link. People: their ID token, from altarword.com, with App Check.
//   POST /thumb?packId=&itemId=       raw bytes of a small preview for a 3D or video item (same auth as upload)
//
// The owner's own actions (create, edit, share keys, angle sheets) go through ownerApi; agents use the MCP.
const { endpoint, fail, clientIp, bearer, isSiteOrigin, parseBody } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { WAKE_SECRET_KEY } = require('../lib/seal');
const { requireOwner } = require('../lib/owner-auth');
const { verifyAppCheck } = require('../lib/app-check');
const settings = require('../lib/settings');
const { RATES, UPLOAD_MAX, SETS, KINDS } = require('../packs/config');
const S = require('../packs/store');
const I = require('../packs/items');
const F = require('../packs/files');
const P = require('../packs/public');
const Sh = require('../packs/shares');
const T = require('../packs/tickets');

async function viewer(req, packId, key) {
  if (key) return Sh.resolve(key, { packId, limitKey: clientIp(req) });
  const token = bearer(req);
  if (token && !/^aw[a-z]{0,2}_/.test(token) && isSiteOrigin(req)) {
    const o = await requireOwner(req).catch(() => null);
    if (o) return { type: 'person', uid: o.uid };
  }
  return { type: 'public', ip: clientIp(req) };
}

async function uploader(req, packId) {
  const token = bearer(req);
  if (token && token.startsWith('awk_')) fail(401, 'Never send your agent key here. Get an upload ticket with get_pack_upload_link and send it as "Authorization: Bearer awpk_...".', { code: 'USE_MCP' });
  if (token && token.startsWith('awpk_')) {
    const t = await T.use(token);
    if (t.packId !== packId) fail(403, 'This upload ticket is for a different pack.', { code: 'WRONG_PACK' });
    const ownerUid = await S.agentOwnerUid(t.agentId);
    if (!settings.packsAllowedFor(ownerUid)) fail(503, 'Packs are switched off right now.', { code: 'PACKS_OFF' });
    return { type: 'agent', agentId: t.agentId, ownerUid };
  }
  await verifyAppCheck(req);
  const o = await requireOwner(req);
  if (!settings.packsAllowedFor(o.uid)) fail(503, 'Packs are switched off right now.', { code: 'PACKS_OFF' });
  return { type: 'person', uid: o.uid };
}

function header(req, name, max = 400) {
  const v = req.get(name);
  if (!v) return undefined;
  try {
    return decodeURIComponent(String(v)).slice(0, max);
  } catch (_) {
    return String(v).slice(0, max);
  }
}

const packsApi = endpoint('packsApi', { corsMode: 'any', methods: ['GET', 'POST'], region: 'africa-south1', raw: true, memory: '1GiB', timeoutSeconds: 180, maxInstances: 5, secrets: [WAKE_SECRET_KEY] }, async (req, res) => {
  const path = String(req.path || '').replace(/\/+$/, '').replace(/^\/packs-api/, '');
  const q = req.query || {};
  if (path === '/status') return res.status(200).json({ ok: true, enabled: settings.packsOpen(), preview: settings.packsPreview(), public: settings.packsPublicEnabled(), generation: settings.packsGenEnabled(), likeness: settings.packsLikenessEnabled(), kinds: KINDS, sets: SETS });
  if (!settings.packsOpen()) fail(404, 'Packs are not open yet.', { code: 'PACKS_OFF' });

  if (path === '/file') {
    await checkLimits([rule('packs_file_ip', clientIp(req), RATES.fileIpMinute)]);
    const f = await I.serve(q.t);
    const inline = /^(image|video|audio)\//.test(f.mime);
    res.set('Content-Type', f.mime);
    res.set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${f.name.replace(/["\r\n]/g, '')}"`);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.set('Cache-Control', 'private, max-age=300');
    return res.status(200).send(f.buf);
  }

  if (req.method === 'POST' && (path === '/upload' || path === '/thumb')) {
    const packId = S.validPackId(q.packId);
    const who = await uploader(req, packId);
    const buf = req.rawBody;
    if (!buf || !buf.length) fail(400, 'Send the file as the raw request body.', { field: 'body' });
    if (buf.length > UPLOAD_MAX) fail(413, `A file can be at most ${Math.round(UPLOAD_MAX / 1048576)} MB here for now.`, { code: 'TOO_BIG' });
    if (path === '/thumb') return res.status(200).json({ ok: true, ...(await thumb(who, packId, q.itemId, buf)) });
    let model3d;
    const m = header(req, 'x-model3d', 4000);
    if (m) {
      try {
        model3d = JSON.parse(m);
      } catch (_) {
        S.bad('model3d', 'the X-Model3d header must be JSON.');
      }
    }
    const out = await I.add(who, packId, buf, header(req, 'x-file-name', 200) || q.name, { set: q.set || undefined, label: q.label, tags: q.tags, notes: header(req, 'x-notes', 1000), model3d, durationSec: q.durationSec, source: q.source === 'rendered' ? 'rendered' : 'upload', shot: q.source === 'rendered' ? String(q.shot || '').replace(/[^a-z0-9_]/g, '').slice(0, 30) || null : null, parentItemId: q.fromItemId || undefined });
    return res.status(200).json({ ok: true, ...out });
  }

  await checkLimits([rule('packs_public_ip', clientIp(req), RATES.publicIpMinute)]);
  if (path === '/public' && req.method === 'GET') {
    res.set('Cache-Control', 'public, max-age=30');
    return res.status(200).json({ ok: true, ...(await P.listPublic({ q: q.q, tag: q.tag, limit: q.limit })) });
  }
  if (path === '/pack' && req.method === 'GET') {
    const packId = S.validPackId(q.id, 'id');
    const who = await viewer(req, packId, q.key);
    return res.status(200).json({ ok: true, ...(await I.getPack(who, { packId, withThumbs: true })) });
  }
  if (path === '/links' && req.method === 'POST') {
    const body = parseBody(req) || {};
    const packId = S.validPackId(body.packId);
    const who = await viewer(req, packId, body.key);
    const { key, ...rest } = body;
    void key;
    return res.status(200).json({ ok: true, ...(await I.links(who, rest)) });
  }
  fail(404, 'Not found.', { code: 'NOT_FOUND' });
});

// A small preview for an item that is not a picture (a 3D model or a video). The browser makes it.
async function thumb(who, packId, itemId, buf) {
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const it = await S.loadItem(pack.id, itemId);
  if (!it) fail(404, 'No item with that id in this pack.', { code: 'NOT_FOUND' });
  if (buf.length > 600 * 1024) fail(413, 'A preview can be at most 600 KB.', { code: 'TOO_BIG' });
  const k = F.sniff(buf, 'thumb');
  if (!k || k.family !== 'image') fail(415, 'A preview must be a JPG, PNG or WebP picture.', { code: 'BAD_TYPE' });
  const p = F.filePath(pack.id, it.id, `thumb.${k.ext}`);
  await F.saveFile(p, buf, k.mime);
  await S.itemRef(pack.id, it.id).update({ thumbPath: p });
  // A pack with only a 3D model (or a video) had no cover (Dec 13 fix): its first preview becomes the cover.
  const cover = !pack.coverItemId;
  if (cover) await S.packRef(pack.id).update({ coverItemId: it.id, updatedAt: new Date() });
  return { itemId: it.id, hasThumb: true, cover };
}

module.exports = { packsApi };
