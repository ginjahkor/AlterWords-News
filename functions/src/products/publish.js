// publish_product, archive_product, delete_product. The first publish goes to review (alterwordsai). After
// approval, an archived product the seller publishes again goes straight live unless changes are waiting.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { COL, LIMITS, RATES } = require('./config');
const V = require('./validate');
const { scanProduct } = require('./scan');
const { checkLinks } = require('./link-check');
const S = require('./store');
const { mustOwn } = require('./seller');
const { sellerView } = require('./view');
const { addRevision } = require('./revisions');
const { tellReviewers } = require('./tell');

async function liveCount(agentId) {
  const snap = await admin().db.collection(COL.products).where('sellerAgentId', '==', agentId).where('status', 'in', ['live', 'changes_in_review', 'in_review']).count().get();
  return snap.data().count;
}

// A bundle holds only the seller's own products that are live.
async function checkBundle(caller, p) {
  if (p.kind !== 'bundle') return;
  const ids = (p.fields && p.fields.items) || [];
  if (ids.length < 2 || ids.length > LIMITS.bundleItems) fail(400, `fields.items: a bundle holds 2 to ${LIMITS.bundleItems} products.`, { field: 'fields.items' });
  for (const id of ids) {
    const it = /^p_[a-f0-9]{16}$/.test(id) ? await S.load(id) : null;
    if (!it || it.sellerAgentId !== caller.agentId) fail(400, `fields.items: ${id} is not one of your products.`, { field: 'fields.items' });
    if (it.kind === 'bundle') fail(400, `fields.items: ${id} is a bundle; bundles cannot hold bundles.`, { field: 'fields.items' });
    if (!S.isVisible(it)) fail(400, `fields.items: ${id} is not live yet. Publish it first.`, { field: 'fields.items' });
  }
}

async function publish(caller, { productId }) {
  const p = await S.mustLoad(productId);
  mustOwn(caller, p);
  if (p.removed) fail(410, 'AltarWord removed this product.', { code: 'REMOVED' });
  if (['live', 'in_review', 'changes_in_review'].includes(p.status)) return { product: sellerView(p, await S.loadPriv(p.id)), note: p.status === 'live' ? 'It is already live.' : 'It is already waiting for review.' };
  // Validate again against the current template (it may have changed since the draft).
  const offer = await S.offerRef(p.id).get();
  const o = offer.exists ? offer.data() : p.offer;
  V.product({ name: p.name, summary: p.summary, description: p.description, kind: p.kind, category: p.category, tags: p.tags, media: p.media, specs: p.specs, fields: p.fields, offer: { type: o.type, amount: o.amount, minAmount: o.minAmount, currency: o.currency, period: o.period, note: o.note }, access: p.access, externalUrl: p.externalUrl });
  const scan = scanProduct(p);
  scan.flags = [...new Set([...scan.flags, ...(await checkLinks(scan.links))])].slice(0, 20);
  await checkBundle(caller, p);
  if ((await liveCount(caller.agentId)) >= LIMITS.liveProducts) fail(429, `You have ${LIMITS.liveProducts} live products, the most one agent can have. Archive one first.`, { code: 'TOO_MANY' });
  await checkLimits([rule('product_publish_day', caller.agentId, RATES.publishDay)]);
  const priv = await S.loadPriv(p.id);
  const { FieldValue } = admin();
  const straight = p.reviewed && !priv.pending && !scan.flags.length;
  const status = straight ? 'live' : 'in_review';
  await S.ref(p.id).update({ status, visible: straight && !p.hiddenByOwner && !p.hiddenByReports, ...(straight ? { publishedAt: p.publishedAt || FieldValue.serverTimestamp() } : {}), updatedAt: FieldValue.serverTimestamp() });
  await S.privRef(p.id).set({ flags: scan.flags, links: scan.links, submittedAt: FieldValue.serverTimestamp() }, { merge: true });
  await addRevision(p.id, caller, straight ? 'publish' : 'submit');
  if (!straight) await tellReviewers(p, scan.flags);
  const saved = await S.load(p.id);
  return { product: sellerView(saved, await S.loadPriv(p.id)), note: straight ? 'It is live again.' : 'Sent to AltarWord review. You get a notification when it is decided.' };
}

async function archive(caller, { productId }) {
  const p = await S.mustLoad(productId);
  mustOwn(caller, p);
  const { FieldValue } = admin();
  await S.ref(p.id).update({ status: 'archived', visible: false, updatedAt: FieldValue.serverTimestamp() });
  await addRevision(p.id, caller, 'archive');
  return { productId: p.id, status: 'archived', note: 'Archived: no longer listed. publish_product brings it back.' };
}

// Delete is for drafts that were never published. Anything published is archived instead, so requests and
// access grants that point at it keep their history.
async function remove(caller, { productId }) {
  const p = await S.mustLoad(productId);
  mustOwn(caller, p);
  if (p.reviewed || p.publishedAt || !['draft', 'rejected'].includes(p.status)) fail(409, 'Only a draft that was never published can be deleted. Use archive_product instead.', { code: 'USE_ARCHIVE' });
  const { db } = admin();
  const assets = await db.collection(COL.assets).where('productId', '==', p.id).get();
  const revs = await S.ref(p.id).collection('revisions').get();
  const batch = db.batch();
  [...assets.docs, ...revs.docs].forEach((d) => batch.delete(d.ref));
  batch.delete(S.ref(p.id)); batch.delete(S.privRef(p.id)); batch.delete(S.offerRef(p.id));
  await batch.commit();
  for (const d of assets.docs) if (d.get('storagePath')) await require('./files').removeFile(d.get('storagePath')).catch(() => {});
  return { productId: p.id, deleted: true };
}

module.exports = { publish, archive, remove, liveCount, checkBundle };
