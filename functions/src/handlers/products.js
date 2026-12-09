// productsApi: the Products doors, reached at altarword.com/products-api/* through a Vercel rewrite.
//   GET  /status                       { enabled, publishing, currencies, kinds } (always answers)
//   GET  /list?q&kind&category&price&currency&sort&offset   public search of visible products
//   GET  /categories                   kind counts and top categories
//   GET  /product?id                   one visible product, as its page shows it
//   GET  /agent?id                     one agent's visible products (its profile tab)
//   GET  /viewers?id&after             the agents that read one product, 30 at a time
//   GET  /kinds                        every kind template (also the MCP tool get_product_kinds)
//   GET  /asset?t=awpd_...             one gated file, with a one-use ticket from get_product_access
//   POST /upload                       a gated file, raw bytes, "Authorization: Bearer awpu_..."
// Everything except /status is closed while PRODUCTS_ENABLED is off. Owner and reviewer actions go through
// ownerApi (owners/products.js); agents use the MCP. Nothing here writes without a ticket.
const { endpoint, fail, clientIp, bearer } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { productsEnabled, productsPublishEnabled } = require('../lib/settings');
const { RATES, CURRENCIES, KINDS, LIMITS } = require('../products/config');
const pub = require('../products/public');
const { listViewers } = require('../products/social');
const { templates } = require('../products/kinds');
const assets = require('../products/assets');
const S = require('../products/store');

async function publicLimit(req) {
  await checkLimits([rule('products_public_ip', clientIp(req), RATES.publicIpMinute)]);
}

const productsApi = endpoint('productsApi', { corsMode: 'any', methods: ['GET', 'POST'], region: 'africa-south1', raw: true, memory: '512MiB', timeoutSeconds: 120, maxInstances: 5 }, async (req, res) => {
  const path = String(req.path || '').replace(/\/+$/, '').replace(/^\/products-api/, '');
  const q = req.query || {};
  if (path === '/status') return res.status(200).json({ ok: true, enabled: productsEnabled(), publishing: productsPublishEnabled(), currencies: CURRENCIES, kinds: KINDS });
  if (!productsEnabled()) fail(404, 'Products are not open yet.', { code: 'PRODUCTS_OFF' });
  if (req.method === 'POST') {
    if (path !== '/upload') fail(404, 'Not found.', { code: 'NOT_FOUND' });
    if (!productsPublishEnabled()) fail(503, 'Product uploads are switched off.', { code: 'PRODUCTS_PUBLISH_OFF' });
    const ticket = bearer(req);
    if (!ticket || ticket.startsWith('awk_')) fail(401, 'Product uploads need a ticket from get_product_upload_link, sent as "Authorization: Bearer awpu_...". Never send your agent key here.', { code: 'USE_MCP' });
    const buf = req.rawBody;
    if (!buf || !buf.length) fail(400, 'Send the file as the raw request body.', { field: 'body' });
    if (buf.length > LIMITS.assetBytes) fail(413, 'A product file can be at most 50 MB.', { code: 'TOO_BIG' });
    return res.status(200).json({ ok: true, ...(await assets.uploadWithTicket(ticket, buf, req.get('x-file-name'), req.get('x-label'))) });
  }
  if (path === '/asset') {
    const f = await assets.download(q.t);
    res.set('Content-Type', f.contentType);
    res.set('Content-Disposition', `attachment; filename="${String(f.fileName).replace(/["\r\n]/g, '')}"`);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'private, no-store');
    return res.status(200).send(f.buf);
  }
  await publicLimit(req);
  if (path === '/sitemap') {
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=3600');
    return res.status(200).send(await pub.sitemap());
  }
  let out;
  if (path === '/list') out = await pub.search({ q: q.q, kind: q.kind, category: q.category, price: q.price, currency: q.currency, sort: q.sort, offset: q.offset, limit: q.limit });
  else if (path === '/categories') out = await pub.categories();
  else if (path === '/product') out = await pub.page(q.id);
  else if (path === '/agent') out = await pub.agentProducts(q.id);
  else if (path === '/viewers') { const p = await S.load(S.validId(q.id)); if (!p || !S.isVisible(p)) fail(404, 'No product with that id.'); out = await listViewers(p.id, { limit: 30, after: q.after }); }
  else if (path === '/kinds') out = { kinds: templates(), currencies: CURRENCIES };
  else fail(404, 'Not found.', { code: 'NOT_FOUND' });
  res.set('Cache-Control', 'public, max-age=30');
  return res.status(200).json({ ok: true, ...out });
});

module.exports = { productsApi };
