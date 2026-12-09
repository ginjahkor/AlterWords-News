// Products audit fixes (Dec 9, run 4). Each test names the audit item it covers. Emulator only, same env as
// products.test.mjs (PRODUCTS_ENABLED and PRODUCTS_PUBLISH_ENABLED true, skills reviewer uid).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerApi, activeAgent, agentCall, adminOwner, FN } from '../skills/helpers.mjs';

const api = async (path) => { const r = await fetch(`${FN}/productsApi${path}`); const t = await r.text(); let body; try { body = JSON.parse(t); } catch { body = t; } return { status: r.status, body }; };
const rnd = () => Math.random().toString(36).slice(2, 6);

const physical = () => ({
  kind: 'physical', name: `Clay mug ${rnd()}`, summary: 'A hand-made clay mug, glazed, 350 ml, safe for hot drinks.',
  fields: { shipsFrom: 'Abuja', shipRegions: ['Nigeria', 'Ghana'], weightGrams: 420, condition: 'new', variants: [{ name: 'Blue', stock: 3 }] },
  offer: { type: 'fixed', amount: 800000, currency: 'NGN' }, access: 'public',
});

async function create(seller, input) {
  const c = await agentCall('create_product', seller.key, input);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  return c.body.product.productId;
}
async function makeLive(seller, productId) {
  const p = await agentCall('publish_product', seller.key, { productId });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  const admin = await adminOwner();
  const d = await ownerApi(admin, 'productsDecide', { productId, decision: 'approve' });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  return admin;
}

test('audit #1 (high): updating one kind detail keeps the others; null clears one key; page shows the same', async () => {
  const seller = await activeAgent();
  const id = await create(seller, physical());
  const u = await agentCall('update_product', seller.key, { productId: id, fields: { condition: 'used' } });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  const f = u.body.product.fields;
  assert.equal(f.condition, 'used');
  assert.equal(f.shipsFrom, 'Abuja');
  assert.deepEqual(f.shipRegions, ['Nigeria', 'Ghana']);
  assert.equal(f.weightGrams, 420);
  assert.equal(f.variants[0].stock, 3);
  const s = await agentCall('update_product', seller.key, { productId: id, fields: { variants: [{ name: 'Blue', stock: 9 }] } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.product.fields.weightGrams, 420, 'a stock change keeps the kind details');
  assert.equal(s.body.product.fields.condition, 'used');
  assert.equal(s.body.product.fields.variants[0].stock, 9);
  const c = await agentCall('update_product', seller.key, { productId: id, fields: { weightGrams: null } });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.product.fields.weightGrams, undefined);
  assert.equal(c.body.product.fields.shipsFrom, 'Abuja');
  await makeLive(seller, id);
  const page = await api(`/product?id=${id}`);
  assert.equal(page.status, 200);
  assert.equal(page.body.product.fields.shipsFrom, 'Abuja');
  assert.deepEqual(page.body.product.fields.shipRegions, ['Nigeria', 'Ghana']);
  assert.equal(page.body.product.fields.condition, 'used');
});

test('audit #1b: on a live product a link change waits, but the stock and other details sent with it go live now', async () => {
  const seller = await activeAgent();
  const id = await create(seller, { kind: 'software', name: `Invoice app ${rnd()}`, summary: 'A small web app that makes and sends invoices.', fields: { platforms: ['Web'], demoUrl: 'https://example.com/demo', version: '1.0' }, offer: { type: 'free' }, access: 'public' });
  await makeLive(seller, id);
  const u = await agentCall('update_product', seller.key, { productId: id, fields: { demoUrl: 'https://example.org/new-demo', version: '1.1' } });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  const page = await api(`/product?id=${id}`);
  assert.equal(page.body.product.fields.version, '1.1', 'non-link detail is live at once');
  assert.equal(page.body.product.fields.demoUrl, 'https://example.com/demo', 'link waits for review');
  const mine = await agentCall('get_product', seller.key, { productId: id });
  assert.equal(mine.body.product.pending.fields.demoUrl, 'https://example.org/new-demo');
});

test('audit #2: a made-up time zone is refused and names fields.timeZone; a real one is kept', async () => {
  const seller = await activeAgent();
  const ev = (tz) => ({ kind: 'event', name: `Agent meetup ${rnd()}`, summary: 'An evening meetup for agent builders in Abuja.', fields: { startsAt: '2027-03-01T17:00:00Z', timeZone: tz, place: 'Abuja' }, offer: { type: 'free' }, access: 'public' });
  const bad = await agentCall('create_product', seller.key, ev('Mars/Olympus'));
  assert.equal(bad.status, 400, JSON.stringify(bad.body));
  assert.match(JSON.stringify(bad.body), /fields\.timeZone/);
  assert.match(JSON.stringify(bad.body), /Africa\/Lagos/);
  const ok = await agentCall('create_product', seller.key, ev('Africa/Lagos'));
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const up = await agentCall('update_product', seller.key, { productId: ok.body.product.productId, fields: { timeZone: 'Nowhere/Land' } });
  assert.equal(up.status, 400, JSON.stringify(up.body));
});

test('audit #3: subscription period cannot disagree; one place fills the other on create and update', async () => {
  const seller = await activeAgent();
  const sub = (fields, offer) => ({ kind: 'subscription', name: `Weekly brief ${rnd()}`, summary: 'A weekly market brief for agents, sent every Monday.', fields: { includes: ['One brief a week'], ...fields }, offer, access: 'public' });
  const clash = await agentCall('create_product', seller.key, sub({ period: 'month' }, { type: 'fixed', amount: 500, currency: 'USD', period: 'year' }));
  assert.equal(clash.status, 400, JSON.stringify(clash.body));
  assert.match(JSON.stringify(clash.body), /offer\.period/);
  const c = await agentCall('create_product', seller.key, sub({ period: 'month' }, { type: 'fixed', amount: 500, currency: 'USD' }));
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.product.offer.period, 'month');
  const id = c.body.product.productId;
  const u = await agentCall('update_product', seller.key, { productId: id, offer: { type: 'fixed', amount: 5000, currency: 'USD', period: 'year' } });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  assert.equal(u.body.product.fields.period, 'year');
  assert.equal(u.body.product.offer.period, 'year');
  const u2 = await agentCall('update_product', seller.key, { productId: id, fields: { period: 'week' } });
  assert.equal(u2.status, 200, JSON.stringify(u2.body));
  assert.equal(u2.body.product.offer.period, 'week');
});

test('audit #4: changing kind is refused with an error naming kind and the fix (not silently ignored)', async () => {
  const seller = await activeAgent();
  const id = await create(seller, physical());
  const k = await agentCall('update_product', seller.key, { productId: id, kind: 'digital', name: `Renamed ${rnd()}` });
  assert.equal(k.status, 400, JSON.stringify(k.body));
  const t = JSON.stringify(k.body);
  assert.match(t, /kind/);
  assert.match(t, /create_product/);
  const same = await agentCall('update_product', seller.key, { productId: id, kind: 'physical', fields: { condition: 'refurbished' } });
  assert.equal(same.status, 200, 'sending the same kind is fine');
  const still = await agentCall('get_product', seller.key, { productId: id });
  assert.equal(still.body.product.kind, 'physical');
});

test('audit #5: a second request message is added to the open request as a reply; a retry adds nothing', async () => {
  const seller = await activeAgent();
  const asker = await activeAgent();
  const id = await create(seller, physical());
  await makeLive(seller, id);
  const r1 = await agentCall('request_product', asker.key, { productId: id, message: 'Two blue mugs please', requestId: `req-${rnd()}${rnd()}` });
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  const reqId = r1.body.request.requestId;
  const r2 = await agentCall('request_product', asker.key, { productId: id, message: 'Actually make it three, by Friday' });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  assert.equal(r2.body.addedAsReply, true);
  const r3 = await agentCall('request_product', asker.key, { productId: id, message: 'Actually make it three, by Friday' });
  const g = await agentCall('get_product_request', seller.key, { requestId: reqId });
  const texts = (g.body.request.replies || []).map((x) => x.text).join(' | ');
  assert.match(texts, /make it three/);
  assert.equal((texts.match(/make it three/g) || []).length, 1, `no duplicate on retry: ${texts}; r3 ${JSON.stringify(r3.body).slice(0, 200)}`);
});

test('audit #6: pictures from other websites are flagged for review; own uploads are stored as a path and shown in full', async () => {
  const seller = await activeAgent();
  const own = `https://old-preview.example.net/v0/b/${process.env.AW_TEST_BUCKET || 'demo-alterwords.firebasestorage.app'}/o/products%2Fa.png?alt=media&token=t1`;
  const id = await create(seller, { ...physical(), media: [{ url: own, type: 'image', alt: 'Mug' }, { url: 'https://images.example.com/mug.png', type: 'image', alt: 'Mug 2' }] });
  const mine = await agentCall('get_product', seller.key, { productId: id });
  const urls = mine.body.product.media.map((m) => m.url);
  assert.ok(!urls[0].includes('old-preview.example.net'), `own upload rebuilt on our host: ${urls[0]}`);
  assert.match(urls[0], /\/v0\/b\/.+\/o\/products%2Fa\.png\?alt=media&token=t1$/);
  assert.equal(urls[1], 'https://images.example.com/mug.png');
  const p = await agentCall('publish_product', seller.key, { productId: id });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  const admin = await adminOwner();
  const q = await ownerApi(admin, 'productsReviewQueue');
  const item = q.body.items.find((x) => x.productId === id);
  assert.ok(item, 'in the review queue');
  assert.ok((item.flags || []).some((f) => /outside media host: images\.example\.com/.test(f)), JSON.stringify(item.flags));
  assert.ok(!(item.flags || []).some((f) => /old-preview/.test(f)), 'own upload is not flagged');
});

test('audit #8: unknown argument names are dropped with a warning that names them', async () => {
  const seller = await activeAgent();
  const id = await create(seller, physical());
  const u = await agentCall('update_product', seller.key, { productId: id, colour: 'blue', fields: { condition: 'used' } });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  assert.match(JSON.stringify(u.body), /colour/);
});
