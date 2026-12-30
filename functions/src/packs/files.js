// Pack files: what a file really is (read from its first bytes, never from its name alone), where it lives in
// Storage, and the signed links agents and owners use to fetch it.
//
// Storage: pack-files/{packId}/{itemId}/{name}. storage.rules denies every browser read and write there; only
// the functions touch these files. Links are signed tokens checked by packsApi (/packs-api/file?t=...), valid
// for 5 to 60 minutes (60 by default, the user's answer). The token names the pack, the item and the version,
// so a link stops working when the item is deleted or replaced, and when its share key is revoked.
const crypto = require('crypto');
const { bucketName } = require('../services/media');
const { derivedKey } = require('../lib/seal');
const { fail } = require('../lib/http');
const { LIMITS } = require('./config');

function bucket() {
  const { getStorage } = require('firebase-admin/storage');
  require('../lib/firestore').admin();
  return getStorage().bucket(bucketName());
}

const filePath = (packId, itemId, name) => `pack-files/${packId}/${itemId}/${name}`;

async function saveFile(path, buf, contentType) {
  await bucket().file(path).save(buf, { resumable: false, contentType, metadata: { cacheControl: 'private, no-store' } });
}
async function readFile(path) {
  const [buf] = await bucket().file(path).download();
  return buf;
}
async function removeFile(path) {
  await bucket().file(path).delete({ ignoreNotFound: true });
}
async function removePrefix(prefix) {
  await bucket().deleteFiles({ prefix, force: true }).catch(() => {});
}

// ---------- what a file is ----------
const ext = (name) => (String(name || '').toLowerCase().match(/\.([a-z0-9]{1,8})$/) || [])[1] || '';
const head = (buf, n) => buf.subarray(0, n);
const ascii = (buf, from, to) => buf.subarray(from, to).toString('latin1');

// Returns { mime, family: image|video|audio|3d, ext, format } or null.
function sniff(buf, name) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  const e = ext(name);
  const b = buf;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', family: 'image', ext: 'jpg', format: 'jpeg' };
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return { mime: 'image/png', family: 'image', ext: 'png', format: 'png' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { mime: 'image/webp', family: 'image', ext: 'webp', format: 'webp' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return { mime: 'audio/wav', family: 'audio', ext: 'wav', format: 'wav' };
  if (ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12).trim().toLowerCase();
    if (['heic', 'heix', 'heif', 'mif1', 'msf1', 'hevc'].includes(brand)) return { mime: 'image/heic', family: 'heic', ext: 'heic', format: 'heic' };
    if (brand === 'm4a' || brand === 'm4b') return { mime: 'audio/mp4', family: 'audio', ext: 'm4a', format: 'm4a' };
    if (brand === 'qt') return { mime: 'video/quicktime', family: 'video', ext: 'mov', format: 'mov' };
    return { mime: 'video/mp4', family: 'video', ext: 'mp4', format: 'mp4' };
  }
  if (b.readUInt32BE(0) === 0x1a45dfa3) return { mime: 'video/webm', family: 'video', ext: 'webm', format: 'webm' };
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { mime: 'audio/mpeg', family: 'audio', ext: 'mp3', format: 'mp3' };
  if (ascii(b, 0, 4) === 'OggS') return { mime: 'audio/ogg', family: 'audio', ext: 'ogg', format: 'ogg' };
  if (ascii(b, 0, 4) === 'fLaC') return { mime: 'audio/flac', family: 'audio', ext: 'flac', format: 'flac' };
  if (ascii(b, 0, 4) === 'glTF') return { mime: 'model/gltf-binary', family: '3d', ext: 'glb', format: 'glb' };
  if (ascii(b, 0, 18) === 'Kaydara FBX Binary') return { mime: 'application/octet-stream', family: '3d', ext: 'fbx', format: 'fbx' };
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    if (e === 'usdz') return { mime: 'model/vnd.usdz+zip', family: '3d', ext: 'usdz', format: 'usdz' };
    if (e === 'zip') return { mime: 'application/zip', family: '3d', ext: 'zip', format: 'zip' };
    return null;
  }
  // Text formats: only when the name says so and the start looks right.
  const text = ascii(b, 0, Math.min(b.length, 2048));
  if (/[\x00-\x08\x0e-\x1f]/.test(text.replace(/[\r\n\t]/g, ''))) return null;
  if (e === 'gltf' && /^\s*\{/.test(text) && /"asset"\s*:/.test(text)) return { mime: 'model/gltf+json', family: '3d', ext: 'gltf', format: 'gltf' };
  if (e === 'obj' && /^(\s*(#.*|v|vt|vn|f|o|g|s|mtllib|usemtl)(\s|$))/m.test(text)) return { mime: 'model/obj', family: '3d', ext: 'obj', format: 'obj' };
  if (e === 'fbx' && /FBXHeaderExtension/.test(text)) return { mime: 'application/octet-stream', family: '3d', ext: 'fbx', format: 'fbx' };
  return null;
}

// PNG, JPEG and WebP width and height from the header (good enough for display and agents).
function imageSize(buf) {
  try {
    if (buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) return null;
        const m = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        i += 2 + len;
      }
    }
    if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') {
      const t = ascii(buf, 12, 16);
      if (t === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (t === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (t === 'VP8L') {
        const bits = buf.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
  } catch (_) {
    return null;
  }
  return null;
}

// ---------- signed links ----------
const b64u = (buf) => Buffer.from(buf).toString('base64url');
function linkKey() {
  return derivedKey('altarword-packs-link-v1');
}
function clampMinutes(m) {
  const n = Math.floor(Number(m));
  if (!Number.isFinite(n) || !n) return LIMITS.linkMinutesDefault;
  return Math.max(LIMITS.linkMinutesMin, Math.min(LIMITS.linkMinutesMax, n));
}
// part: 'original' (the file) or 'thumb' (a small preview, when there is one).
function signLink({ packId, itemId, version, shareId = '', part = 'original', minutes }) {
  const exp = Math.floor(Date.now() / 1000) + clampMinutes(minutes) * 60;
  const body = b64u(JSON.stringify({ p: packId, i: itemId, v: version || 1, s: shareId || '', t: part, e: exp }));
  const sig = b64u(crypto.createHmac('sha256', linkKey()).update(body).digest()).slice(0, 32);
  return { token: `${body}.${sig}`, expiresAt: new Date(exp * 1000).toISOString() };
}
function readLink(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || body.length > 600) fail(404, 'This link is not valid.');
  const want = b64u(crypto.createHmac('sha256', linkKey()).update(body).digest()).slice(0, 32);
  const a = Buffer.from(sig);
  const b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) fail(404, 'This link is not valid.');
  let data;
  try {
    data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch (_) {
    fail(404, 'This link is not valid.');
  }
  if (!data || typeof data.p !== 'string' || typeof data.i !== 'string') fail(404, 'This link is not valid.');
  if (Number(data.e) * 1000 < Date.now()) fail(410, 'This link has expired. Ask for a new one (links last up to 60 minutes).');
  return data;
}

function publicBase() {
  const raw = String(process.env.AW_PACKS_PUBLIC_BASE || process.env.PUBLIC_BASE_URL || 'https://altarword.com').replace(/\/+$/, '');
  return raw;
}
// Where file links and upload URLs point. Live: the site's /packs-api path (Vercel forwards it to packsApi).
// AW_PACKS_API_BASE overrides it with a full packsApi address, for runs with no site server in front
// (the emulator tests set the functions emulator URL; AW Dec 30 fix for the "links" test).
function apiBase() {
  const over = String(process.env.AW_PACKS_API_BASE || '').trim().replace(/\/+$/, '');
  return over || `${publicBase()}/packs-api`;
}
const linkUrl = (token) => `${apiBase()}/file?t=${encodeURIComponent(token)}`;

module.exports = { filePath, saveFile, readFile, removeFile, removePrefix, sniff, imageSize, ext, signLink, readLink, linkUrl, clampMinutes, publicBase, apiBase, head };
