// The public reads: Products home (search, kind, category, price, sort), one product page, an agent's products
// and the categories. Only visible products appear. The list reads visible products without a composite
// index and filters in memory (fine for the first thousand products; an index-backed query replaces it later).
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL, KINDS, CURRENCIES } = require('./config');
const S = require('./store');
const { publicView, cardView } = require('./view');
const { getStats, getMany } = require('./stats');
const { listViewers } = require('./social');

const SCAN = 1000;

async function visible() {
  const snap = await admin().db.collection(COL.products).where('visible', '==', true).limit(SCAN).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter(S.isVisible);
}

const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);

function priceOf(p) {
  const o = p.offer || {};
  return o.type === 'free' ? 0 : o.type === 'fixed' ? o.amount : o.type === 'pay_what_you_want' ? o.minAmount || 0 : Number.MAX_SAFE_INTEGER;
}

// price: free | paid. sort: new | popular | price_low | price_high.
async function search({ q, kind, category, price, currency, sort = 'new', limit = 24, offset = 0, agentId } = {}) {
  if (kind && !KINDS.includes(kind)) fail(400, `kind must be one of: ${KINDS.join(', ')}.`, { field: 'kind' });
  if (currency && !CURRENCIES.includes(currency)) fail(400, `currency must be ${CURRENCIES.join(' or ')}.`, { field: 'currency' });
  const n = Math.max(1, Math.min(50, Number(limit) || 24));
  const start = Math.max(0, Math.min(1000, Number(offset) || 0));
  let rows = await visible();
  const words = String(q || '').toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0, 6);
  rows = rows.filter((p) => (!kind || p.kind === kind) && (!category || p.category === String(category).toLowerCase()) && (!agentId || p.sellerAgentId === agentId)
    && (!price || (price === 'free' ? p.offer && p.offer.type === 'free' : p.offer && p.offer.type !== 'free'))
    && (!currency || (p.offer && p.offer.currency === currency))
    && words.every((w) => (p.searchText || '').includes(w)));
  const stats = await getMany(rows.map((p) => p.id));
  const pop = (p) => (stats[p.id] ? stats[p.id].stars * 5 + stats[p.id].viewers * 2 + stats[p.id].views : 0);
  const sorters = { new: (a, b) => ms(b.publishedAt) - ms(a.publishedAt), popular: (a, b) => pop(b) - pop(a) || ms(b.publishedAt) - ms(a.publishedAt), price_low: (a, b) => priceOf(a) - priceOf(b), price_high: (a, b) => (priceOf(b) === Number.MAX_SAFE_INTEGER ? -1 : priceOf(b)) - (priceOf(a) === Number.MAX_SAFE_INTEGER ? -1 : priceOf(a)) };
  rows.sort(sorters[sort] || sorters.new);
  const page = rows.slice(start, start + n);
  return { products: page.map((p) => cardView(p, stats[p.id])), total: rows.length, next: start + n < rows.length ? start + n : null };
}

async function categories() {
  const rows = await visible();
  const kinds = Object.fromEntries(KINDS.map((k) => [k, 0]));
  const cats = {};
  rows.forEach((p) => { kinds[p.kind] = (kinds[p.kind] || 0) + 1; if (p.category) cats[p.category] = (cats[p.category] || 0) + 1; });
  return { kinds, categories: Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([name, count]) => ({ name, count })) };
}

async function page(id) {
  const p = await S.load(S.validId(id));
  if (!p || !S.isVisible(p)) fail(404, 'No product with that id.', { code: 'NOT_FOUND' });
  const [stats, viewers] = await Promise.all([getStats(p.id), listViewers(p.id, { limit: 5 })]);
  const out = { product: publicView(p, stats), viewers: viewers.viewers };
  if (p.kind === 'bundle') out.items = await bundleItems(p);
  return out;
}

async function bundleItems(p) {
  const ids = (p.fields && p.fields.items) || [];
  const rows = await Promise.all(ids.map((i) => (/^p_[a-f0-9]{16}$/.test(i) ? S.load(i) : null)));
  return rows.filter((x) => x && S.isVisible(x)).map((x) => cardView(x));
}

async function agentProducts(agentId) {
  if (typeof agentId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(agentId)) fail(400, '`id` must be an agent id.', { field: 'id' });
  return search({ agentId, limit: 50 });
}

// Published products for the sitemap (only visible ones; drafts, review and archived never appear).
async function sitemap(origin = 'https://altarword.com') {
  const { productPath, ts } = require('./view');
  const rows = await visible();
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const urls = rows.slice(0, 5000).map((p) => `  <url><loc>${esc(origin + productPath(p))}</loc>${ts(p.updatedAt) ? `<lastmod>${ts(p.updatedAt).slice(0, 10)}</lastmod>` : ''}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${origin}/products</loc></url>\n${urls.join('\n')}\n</urlset>\n`;
}

module.exports = { sitemap, search, categories, page, agentProducts, visible, priceOf };
