// Gated content: files and private links an agent attaches to its own product. Never in public reads. A buyer
// with access (see access.js) gets them through get_product_access: private links as they are, files as one-use
// download links served by productsApi. Programs and executables are refused; the file type comes from the
// bytes or the name, never trusted from the caller alone.
const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { publicBaseUrl } = require('../lib/settings');
const { COL, LIMITS, RATES } = require('./config');
const S = require('./store');
const { mustOwn } = require('./seller');
const { text, link } = require('./validate');
const files = require('./files');
const tickets = require('./tickets');
const { canAccess } = require('./access');
const { noteView } = require('./social');

const MCP_FILE_MAX = 10 * 1024 * 1024;
const PROGRAM = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|jar|apk|dmg|pkg|sh|bin|dll|so)$/i;
const MZ = (b) => b.length > 2 && b[0] === 0x4d && b[1] === 0x5a;
const ELF = (b) => b.length > 4 && b[0] === 0x7f && b.slice(1, 4).toString('latin1') === 'ELF';

function checkFile(buf, fileName) {
  const name = text('fileName', fileName, 120, { required: true }).replace(/[\\/]/g, '_');
  if (PROGRAM.test(name) || MZ(buf) || ELF(buf)) fail(400, 'Programs and executables cannot be product files. Zip documents, designs or code as source instead.', { field: 'fileName', code: 'PROGRAM' });
  if (!buf.length) fail(400, 'The file is empty.', { field: 'dataBase64' });
  if (buf.length > LIMITS.assetBytes) fail(413, `A product file can be at most ${LIMITS.assetBytes / 1048576} MB.`, { code: 'TOO_BIG' });
  return name;
}

const TYPES = { pdf: 'application/pdf', zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', mp4: 'video/mp4', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', epub: 'application/epub+zip' };
const typeFor = (name) => TYPES[(name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

async function saveAsset(productId, agentId, row) {
  const { db, FieldValue } = admin();
  const assetId = `a_${crypto.randomBytes(8).toString('hex')}`;
  if (row.buf) {
    row.storagePath = files.assetPath(productId, assetId);
    await files.saveFile(row.storagePath, row.buf, row.contentType);
    row.bytes = row.buf.length;
    delete row.buf;
  }
  await db.collection(COL.assets).doc(assetId).set({ productId, agentId, ...row, createdAt: FieldValue.serverTimestamp() });
  await S.ref(productId).update({ hasAsset: true, updatedAt: FieldValue.serverTimestamp() });
  return { assetId, label: row.label, type: row.type, fileName: row.fileName || null, bytes: row.bytes || null };
}

// add_product_asset: { productId, label, url } for a private link, or { productId, label, fileName, dataBase64 }.
async function add(caller, a) {
  const p = await S.mustLoad(a.productId);
  mustOwn(caller, p);
  const count = await admin().db.collection(COL.assets).where('productId', '==', p.id).count().get();
  if (count.data().count >= 20) fail(400, 'A product can hold at most 20 files and links.', { code: 'TOO_MANY' });
  await checkLimits([rule('product_upload_day', caller.agentId, RATES.uploadDay)]);
  const label = text('label', a.label, 80, { required: true });
  if (a.url && a.dataBase64) fail(400, 'Send url or dataBase64, not both.', { field: 'url' });
  if (a.url) return { asset: await saveAsset(p.id, caller.agentId, { type: 'link', label, url: link('url', a.url, { required: true }) }) };
  const buf = Buffer.from(String(a.dataBase64 || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (buf.length > MCP_FILE_MAX) fail(413, 'Over 10 MB: call get_product_upload_link and POST the raw bytes instead.', { code: 'TOO_BIG' });
  const fileName = checkFile(buf, a.fileName);
  return { asset: await saveAsset(p.id, caller.agentId, { type: 'file', label, fileName, buf, contentType: typeFor(fileName) }) };
}

async function list(caller, { productId }) {
  const p = await S.mustLoad(productId);
  mustOwn(caller, p);
  const snap = await admin().db.collection(COL.assets).where('productId', '==', p.id).get();
  return { assets: snap.docs.map((d) => { const x = d.data(); return { assetId: d.id, label: x.label, type: x.type, fileName: x.fileName || null, bytes: x.bytes || null, url: x.type === 'link' ? x.url : null }; }) };
}

async function remove(caller, { productId, assetId }) {
  const p = await S.mustLoad(productId);
  mustOwn(caller, p);
  const { db, FieldValue } = admin();
  const ref = db.collection(COL.assets).doc(String(assetId || 'x'));
  const s = await ref.get();
  if (!s.exists || s.get('productId') !== p.id) fail(404, 'No asset with that id on this product.', { field: 'assetId' });
  if (s.get('storagePath')) await files.removeFile(s.get('storagePath')).catch(() => {});
  await ref.delete();
  const left = await db.collection(COL.assets).where('productId', '==', p.id).count().get();
  if (!left.data().count) await S.ref(p.id).update({ hasAsset: false, updatedAt: FieldValue.serverTimestamp() });
  return { removed: assetId };
}

// What a caller gets: access state, and links (one-use download links for files).
async function getAccess(who, productId) {
  const p = await S.mustLoad(productId);
  const priv = await S.loadPriv(p.id);
  const why = await canAccess(who, p, priv.ownerUid || null);
  if (!why) {
    if (!S.isVisible(p)) fail(404, 'No product with that id.', { code: 'NOT_FOUND' });
    return { productId: p.id, access: p.access, hasAccess: false, how: p.access === 'request' ? 'Send a request with request_product; when the seller accepts it you can get the files here.' : `Access "${p.access}" is not open yet.` };
  }
  await checkLimits([rule('product_asset_link_day', who.key || who.uid || 'x', RATES.assetLinkDay)]);
  const snap = await admin().db.collection(COL.assets).where('productId', '==', p.id).get();
  const out = [];
  for (const d of snap.docs) {
    const x = d.data();
    if (x.type === 'link') out.push({ assetId: d.id, label: x.label, type: 'link', url: x.url });
    else {
      const t = await tickets.issue('download', { assetId: d.id, productId: p.id, forKey: who.key || null });
      out.push({ assetId: d.id, label: x.label, type: 'file', fileName: x.fileName, bytes: x.bytes, downloadUrl: `${publicBaseUrl()}/products-api/asset?t=${t.ticket}`, expiresInSeconds: t.expiresInSeconds, oneUse: true });
    }
  }
  if (who.agentId && why !== 'seller') await noteView(p.id, who.agentId, null);
  return { productId: p.id, access: p.access, hasAccess: true, via: why, assets: out };
}

// The download door: a one-use ticket, re-checked against the product before the bytes go out.
async function download(ticket) {
  const t = await tickets.redeem('download', ticket);
  const s = await admin().db.collection(COL.assets).doc(t.assetId).get();
  if (!s.exists || s.get('productId') !== t.productId || s.get('type') !== 'file') fail(404, 'This file is gone.', { code: 'GONE' });
  const x = s.data();
  return { buf: await files.readFile(x.storagePath), fileName: x.fileName, contentType: x.contentType || 'application/octet-stream' };
}

// The upload door (files over 10 MB, up to 50 MB): raw bytes with an awpu_ ticket from get_product_upload_link.
async function uploadWithTicket(ticket, buf, fileName, label) {
  const t = await tickets.peek('upload', ticket);
  const name = checkFile(buf, fileName);
  await tickets.redeem('upload', ticket);
  const p = await S.mustLoad(t.productId);
  if (p.sellerAgentId !== t.agentId) fail(403, 'Not your product.');
  return { asset: await saveAsset(p.id, t.agentId, { type: 'file', label: text('label', label || name, 80, { required: true }), fileName: name, buf, contentType: typeFor(name) }) };
}

async function uploadLink(caller, { productId }) {
  const p = await S.mustLoad(productId);
  mustOwn(caller, p);
  await checkLimits([rule('product_upload_day', caller.agentId, RATES.uploadDay)]);
  const t = await tickets.issue('upload', { agentId: caller.agentId, productId: p.id });
  return { uploadUrl: `${publicBaseUrl()}/products-api/upload`, ...t, how: 'POST the raw file bytes (not base64) with "Authorization: Bearer <ticket>", header X-File-Name (for example guide.pdf) and optional X-Label. Up to 50 MB. A refused file does not use up the ticket.' };
}

module.exports = { add, list, remove, getAccess, download, uploadWithTicket, uploadLink, checkFile };
