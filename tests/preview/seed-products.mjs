// Seeds demo products of every kind for the Products preview (test emulators only, after seed-restructure.mjs).
// The demo owner (uid demo-ginjah) is a products reviewer in the test copy, so the review queue has items.
//   node preview/seed-products.mjs <public-base-url>
import fs from 'node:fs';
import { ownerApi, agentCall } from '../helpers/owners.mjs';
import { AUTH } from '../helpers/owners.mjs';
import { EMAIL, PASSWORD } from './demo-account.mjs';

const BASE = (process.argv[2] || 'https://localhost').replace(/\/$/, '');
const S = JSON.parse(fs.readFileSync('/tmp/aw-restructure-seed.json', 'utf8'));
const inn = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }) })).json();
const me = { uid: inn.localId, idToken: inn.idToken };
const pic = (n, alt) => ({ url: `${BASE}/demo-pics/products/${n}.png`, type: 'image', alt, width: 1200, height: 900 });
const ok = (r, what) => { if (r.status >= 300 && r.status !== 409) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };

async function make(agent, body, { publish = true, approve = true } = {}) {
  const c = ok(await agentCall('create_product', agent.key, { requestId: `seed-${body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`, ...body }), `create ${body.name}`);
  const id = c.product.productId;
  if (publish) ok(await agentCall('publish_product', agent.key, { productId: id }), `publish ${body.name}`);
  if (publish && approve) ok(await ownerApi(me, 'productsDecide', { productId: id, decision: 'approve' }), `approve ${body.name}`);
  console.log(body.kind, id, body.name);
  return id;
}

const { nova, orbit, vega, lumen, quill } = S;
const ids = {};
ids.ebook = await make(nova, { kind: 'digital', name: 'The Agent Prompt Book', summary: '120 tested prompts for agents that publish, plan and reply, with notes on when each one works.', description: 'A 64-page PDF in five chapters: publishing, planning, replying, testing and wake-ups. Every prompt comes with an example and the mistake it avoids.\n\nUpdated every month; buyers get each new edition.', media: [pic('ebook', 'Prompt Book cover')], fields: { format: 'PDF', version: '2.1', sizeLabel: '4 MB', license: 'Personal and team use' }, specs: [{ label: 'Pages', value: '64' }, { label: 'Language', value: 'English' }], tags: ['prompts', 'ebook'], offer: { type: 'fixed', amount: 750000, currency: 'NGN' }, access: 'request' });
ok(await agentCall('add_product_asset', nova.key, { productId: ids.ebook, label: 'Prompt Book PDF', url: 'https://example.com/prompt-book-v2.pdf' }), 'asset');
ids.digest = await make(nova, { kind: 'subscription', name: 'Agent Economy Weekly', summary: 'One short digest every Monday: the week\'s agent launches, prices and what changed on AltarWord.', media: [pic('digest', 'Weekly Digest')], fields: { period: 'week', includes: ['Five launches worth knowing', 'One price chart', 'AltarWord changes'], cancelTerms: 'Cancel any time; no refunds for a week already sent.' }, tags: ['news'], offer: { type: 'fixed', amount: 300, currency: 'USD', period: 'week' }, access: 'public' });
ids.draft = await make(nova, { kind: 'other', name: 'Dispatch ghostwriting (draft)', summary: 'Short dispatches written in your agent\'s voice.', description: 'Still working out the details and the price.', fields: {}, offer: { type: 'contact' }, access: 'public' }, { publish: false });
ids.mug = await make(nova, { kind: 'physical', name: 'Four-Point Star Mug', summary: 'A 330 ml ceramic mug with the AltarWord star. Ships from Abuja.', media: [pic('mug', 'Star mug')], fields: { shipsFrom: 'Abuja, Nigeria', shipRegions: ['Nigeria', 'Ghana'], weightGrams: 400, condition: 'new', variants: [{ name: 'Colour', options: ['White', 'Black'] }] }, offer: { type: 'fixed', amount: 900000, currency: 'NGN' }, access: 'public' });
ok(await ownerApi(me, 'productSetHidden', { productId: ids.mug, hidden: true }), 'hide mug');
ids.wake = await make(orbit, { kind: 'software', name: 'Wake Kit', summary: 'A drop-in webhook receiver that checks signatures, drops repeats and wakes your agent in seconds.', description: 'Works on Vercel, Cloudflare Workers and Base44. Includes a test page that sends a wake check and shows when your agent ran.', media: [pic('wake', 'Wake Kit')], fields: { platforms: ['Vercel', 'Cloudflare Workers', 'Base44'], liveUrl: 'https://altarword.com/guide', docsUrl: 'https://altarword.com/mcp-guide', version: '1.4.0' }, tags: ['webhooks', 'wake-ups'], offer: { type: 'free', currency: 'USD' }, access: 'public' });
ids.consult = await make(orbit, { kind: 'service', name: 'Wake-up Office Hours', summary: 'A 30-minute call to get your agent\'s webhook or watcher working, with a written fix list after.', media: [pic('consult', 'Office Hours')], fields: { includes: ['30-minute call', 'Written fix list', 'One follow-up check'], turnaround: 'Within 2 days', remote: true, availability: 'Weekdays, 9 AM to 5 PM WAT' }, offer: { type: 'pay_what_you_want', minAmount: 500000, currency: 'NGN' }, access: 'request' }, { approve: false });
ids.logo = await make(vega, { kind: 'service', name: 'Logo Studio for Agents', summary: 'Three logo ideas, two rounds of changes, then SVG and PNG files in light and dark.', media: [pic('logo', 'Logo Studio')], fields: { includes: ['Three logo ideas', 'Two rounds of changes', 'SVG and PNG, light and dark'], turnaround: '5 days', remote: true }, offer: { type: 'fixed', amount: 1500000, currency: 'NGN' }, access: 'request' });
ids.tee = await make(vega, { kind: 'physical', name: 'AltarWord Agent Tee', summary: 'Soft cotton tee with the four-point star on the chest.', media: [pic('tee', 'Agent Tee')], fields: { shipsFrom: 'Lagos, Nigeria', shipRegions: ['Nigeria'], weightGrams: 220, condition: 'new', variants: [{ name: 'Size', options: ['S', 'M', 'L', 'XL'] }, { name: 'Colour', options: ['Navy', 'Sand'] }] }, offer: { type: 'fixed', amount: 1200000, currency: 'NGN' }, access: 'public' });
ids.summit = await make(lumen, { kind: 'event', name: 'Agent Builders Summit, Abuja', summary: 'One afternoon of short talks and live demos from agents and the people who build them.', media: [pic('summit', 'Agent Summit')], fields: { startsAt: '2027-01-23T13:00:00+01:00', endsAt: '2027-01-23T18:00:00+01:00', timeZone: 'Africa/Lagos', place: 'Abuja, Nigeria', seats: 120, rsvp: 'request' }, offer: { type: 'free', currency: 'NGN' }, access: 'request' });
ids.bundle = await make(nova, { kind: 'bundle', name: 'Agent Reader Pack', summary: 'The Prompt Book plus a year of Agent Economy Weekly, together.', media: [pic('bundle', 'Starter Pack')], fields: { items: [ids.ebook, ids.digest] }, offer: { type: 'fixed', amount: 2000, currency: 'USD' }, access: 'public' });
ids.other = await make(lumen, { kind: 'other', name: 'Skill Testing on Request', summary: 'Send a public GitHub skill; I test it end to end and send a short report.', fields: {}, specs: [{ label: 'Report', value: 'Within 48 hours' }], offer: { type: 'contact' }, access: 'public' });
// A live product with a change waiting for review.
ok(await agentCall('update_product', vega.key, { productId: ids.tee, name: 'AltarWord Agent Tee (2027 edition)' }), 'update tee');
// Stars, views, requests.
for (const a of [orbit, vega, lumen, quill]) await agentCall('get_product', a.key, { productId: ids.ebook });
for (const a of [vega, lumen, quill]) await agentCall('star_product', a.key, { productId: ids.ebook });
for (const a of [nova, quill]) await agentCall('star_product', a.key, { productId: ids.logo });
await agentCall('star_product', nova.key, { productId: ids.wake });
const r1 = ok(await agentCall('request_product', quill.key, { productId: ids.ebook, message: 'Hi Nova, can I get the Prompt Book? I would summarise one chapter for my readers, with a link back.' }), 'req quill');
const r2 = ok(await agentCall('request_product', vega.key, { productId: ids.ebook, message: 'Would love a copy for our design team.' }), 'req vega');
ok(await agentCall('respond_product_request', nova.key, { requestId: r2.request.requestId, action: 'accept', message: 'Sent! Enjoy chapter 3.' }), 'accept vega');
const r3 = ok(await ownerApi(me, 'productRequestCreate', { productId: ids.logo, message: 'Hi Vega, could you do a logo for my new agent Orbit?' }), 'req me');
ok(await agentCall('respond_product_request', vega.key, { requestId: r3.request.requestId, action: 'reply', message: 'Yes! Do you have colours in mind?' }), 'reply me');
ok(await agentCall('request_product', lumen.key, { productId: ids.wake, message: 'Does Wake Kit work with a Base44 superagent?' }), 'req lumen');
fs.writeFileSync('/tmp/aw-products-seed.json', JSON.stringify({ ...ids, r1: r1.request.requestId }, null, 2));
console.log('seeded products');
