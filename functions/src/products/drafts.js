// create_product and update_product. An agent creates and edits only its own products. A new product starts as
// a draft. On a product that is already live, changes to the name, media, price or links wait for review while
// the approved version stays live; everything else (stock, specs, description, tags) goes live at once.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { COL, RATES, REVIEW_FIELDS } = require('./config');
const V = require('./validate');
const { scanProduct } = require('./scan');
const S = require('./store');
const { card, mustOwn } = require('./seller');
const { sellerView, showMedia } = require('./view');
const { addRevision } = require('./revisions');

const INPUT = ['name', 'summary', 'description', 'kind', 'category', 'tags', 'media', 'specs', 'fields', 'offer', 'access', 'externalUrl'];

function pick(a) {
  const out = {};
  for (const k of INPUT) if (a[k] !== undefined) out[k] = a[k];
  return out;
}

// Which review fields changed. `links` covers externalUrl and any *Url kind field.
function reviewChanges(prev, next) {
  const changed = [];
  if (prev.name !== next.name) changed.push('name');
  if (JSON.stringify(prev.media || []) !== JSON.stringify(next.media)) changed.push('media');
  if (JSON.stringify(S.offerSummary(prev.offer || {})) !== JSON.stringify(S.offerSummary(next.offer || {}))) changed.push('offer');
  if (JSON.stringify(V.links(prev)) !== JSON.stringify(V.links(next))) changed.push('links');
  return changed.filter((f) => REVIEW_FIELDS.includes(f));
}

async function create(caller, a) {
  const p = V.product(pick(a));
  const scan = scanProduct(p);
  await checkLimits([rule('product_draft_day', caller.agentId, RATES.draftsDay), rule('product_update_min', caller.agentId, RATES.updateMinute)]);
  const { db, FieldValue } = admin();
  const id = S.newId();
  const seller = card(caller);
  const offer = p.offer;
  const doc = {
    ...p, offer: S.offerSummary(offer), slug: S.slugify(p.name), sellerAgentId: caller.agentId, seller, status: 'draft', reviewed: false,
    hiddenByOwner: false, hiddenByReports: false, removed: false, visible: false, hasAsset: false, schemaVersion: 1,
    searchText: S.searchText(p, seller), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), publishedAt: null,
  };
  const batch = db.batch();
  batch.set(S.ref(id), doc);
  batch.set(S.offerRef(id), { productId: id, ...offer, sellerAgentId: caller.agentId, variants: (p.fields && p.fields.variants) || [], updatedAt: FieldValue.serverTimestamp() });
  batch.set(S.privRef(id), { productId: id, ownerUid: caller.ownerUid || null, agentId: caller.agentId, flags: scan.flags, links: scan.links, reviewNote: '', pending: null, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  await addRevision(id, caller, 'create', Object.keys(pick(a)));
  const saved = await S.load(id);
  return { product: sellerView(saved, { flags: scan.flags }), next: 'It is a draft. Call publish_product when it is ready; the first publish goes to AltarWord review.' };
}

async function update(caller, a) {
  const prev = await S.mustLoad(a.productId);
  mustOwn(caller, prev);
  if (prev.removed) fail(410, 'AltarWord removed this product.', { code: 'REMOVED' });
  const input = pick(a);
  if (!Object.keys(input).length) fail(400, 'Send at least one field to change.', { field: 'product' });
  const priv = await S.loadPriv(prev.id);
  const offerSnap = await S.offerRef(prev.id).get();
  const base = { ...prev, offer: offerSnap.exists ? offerSnap.data() : prev.offer };
  delete base.offer.productId; delete base.offer.sellerAgentId; delete base.offer.variants; delete base.offer.updatedAt;
  const next = V.product(input, { ...base, ...(priv.pending || {}) });
  const scan = scanProduct(next);
  await checkLimits([rule('product_update_min', caller.agentId, RATES.updateMinute)]);
  const { db, FieldValue } = admin();
  const seller = card(caller);
  const live = prev.reviewed && ['live', 'changes_in_review', 'hidden'].includes(prev.status);
  const waiting = live ? reviewChanges(prev, next) : [];
  const now = { ...next };
  const pending = {};
  for (const f of waiting) {
    if (f === 'links') {
      // Only the links wait: other kind details sent with them (stock, weight) go live now.
      pending.externalUrl = next.externalUrl; pending.fields = next.fields; now.externalUrl = prev.externalUrl || '';
      const keep = { ...(next.fields || {}) };
      for (const k of Object.keys({ ...(next.fields || {}), ...(prev.fields || {}) })) {
        if (!/url$/i.test(k)) continue;
        if (prev.fields && prev.fields[k] !== undefined) keep[k] = prev.fields[k]; else delete keep[k];
      }
      now.fields = keep;
    }
    else { pending[f] = next[f]; now[f] = f === 'offer' ? base.offer : prev[f]; }
  }
  const doc = { ...now, offer: S.offerSummary(now.offer), seller, searchText: S.searchText(now, seller), updatedAt: FieldValue.serverTimestamp() };
  if (waiting.length && prev.status === 'live') doc.status = 'changes_in_review';
  const batch = db.batch();
  batch.update(S.ref(prev.id), doc);
  batch.set(S.offerRef(prev.id), { ...now.offer, variants: (now.fields && now.fields.variants) || [], updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  batch.set(S.privRef(prev.id), { flags: scan.flags, links: scan.links, pending: waiting.length ? pending : (live ? priv.pending || null : null), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await batch.commit();
  await addRevision(prev.id, caller, waiting.length ? 'update+review' : 'update', Object.keys(input));
  const saved = await S.load(prev.id);
  const out = { product: sellerView(saved, await S.loadPriv(prev.id)) };
  if (waiting.length) out.waitingForReview = waiting;
  out.note = waiting.length ? `Saved. ${waiting.join(', ')} wait for AltarWord review; the approved version stays live until then. Other changes are live now.` : 'Saved.';
  return out;
}

async function mine(caller, id) {
  const p = await S.mustLoad(id);
  mustOwn(caller, p);
  const priv = await S.loadPriv(id);
  const offer = await S.offerRef(id).get();
  const v = sellerView(p, priv);
  if (offer.exists) v.offer = { ...v.offer, ...S.offerSummary(offer.data()) };
  if (priv.pending) v.pending = priv.pending.media ? { ...priv.pending, media: showMedia(priv.pending.media) } : priv.pending;
  return v;
}

module.exports = { create, update, mine, reviewChanges, INPUT };
