// Reading and writing product documents. The public doc (products/{id}) holds no owner uid; the owner, review
// notes and pending changes live in product_private/{id}. Every write goes through here.
const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL } = require('./config');

const newId = () => `p_${crypto.randomBytes(8).toString('hex')}`;

function slugify(name) {
  return String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'product';
}

const ref = (id) => admin().db.collection(COL.products).doc(String(id));
const privRef = (id) => admin().db.collection(COL.priv).doc(String(id));
const offerRef = (id) => admin().db.collection(COL.offers).doc(String(id));

function validId(id) {
  if (typeof id !== 'string' || !/^p_[a-f0-9]{16}$/.test(id)) fail(400, '`productId` is not a product id (p_ followed by 16 letters and numbers).', { field: 'productId' });
  return id;
}

async function load(id) {
  const s = await ref(validId(id)).get();
  return s.exists ? { id: s.id, ...s.data() } : null;
}

async function mustLoad(id) {
  const p = await load(id);
  if (!p) fail(404, 'No product with that id.', { code: 'NOT_FOUND' });
  return p;
}

async function loadPriv(id) {
  const s = await privRef(id).get();
  return s.exists ? s.data() : {};
}

// Visible to everyone: live, not hidden by the owner, not hidden by reports.
// A live product with changes waiting for review stays public: the approved version is what the doc holds.
const isVisible = (p) => (p.status === 'live' || p.status === 'changes_in_review') && !p.hiddenByOwner && !p.hiddenByReports && !p.removed;

// The search text kept on the doc for the simple in-memory search (name, summary, tags, category, seller).
function searchText(p, seller) {
  return [p.name, p.summary, p.category, (p.tags || []).join(' '), seller && seller.name, seller && seller.handle].filter(Boolean).join(' ').toLowerCase().slice(0, 2000);
}

// The offer summary on the public doc, so lists can show the price without reading product_offers.
function offerSummary(o) {
  return { type: o.type, amount: o.amount ?? null, minAmount: o.minAmount ?? null, currency: o.currency ?? null, period: o.period ?? null, note: o.note || '' };
}

module.exports = { newId, slugify, ref, privRef, offerRef, validId, load, mustLoad, loadPriv, isVisible, searchText, offerSummary };
