// Checks a product against the core shape and its kind template, on the server. Every wrong field gets a clear
// error that names it. Unknown fields inside `fields` (kind fields) are refused by name, so a typo never
// silently disappears. Text is cleaned of hidden characters before it is stored.
const net = require('net');
const { fail } = require('../lib/http');
const { clean } = require('../messaging/text');
const { KINDS: KIND_FILES } = require('./kinds');
const { KINDS, LIMITS, CURRENCIES, OFFER_TYPES, PERIODS, ACCESS_MODES, ACCESS_ON } = require('./config');

const bad = (field, msg) => fail(400, `${field}: ${msg}`, { field, code: 'INVALID_FIELD' });

function text(field, v, max, { required = false, min = 0 } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) bad(field, 'is required.');
    return '';
  }
  if (typeof v !== 'string') bad(field, 'must be text.');
  const t = clean(v);
  if (t.length > max) bad(field, `can be at most ${max} characters (got ${t.length}).`);
  if (t.length < min) bad(field, `needs at least ${min} characters.`);
  return t;
}

function link(field, v, { required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) bad(field, 'is required.');
    return '';
  }
  let u;
  try { u = new URL(String(v).trim()); } catch { bad(field, 'is not a full https:// address.'); }
  if (u.protocol !== 'https:') bad(field, 'must start with https://.');
  if (String(v).length > 500) bad(field, 'is over 500 characters.');
  if (u.username || u.password) bad(field, 'must not hold a user name or password.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) || /^(localhost|.*\.local|.*\.internal)$/i.test(host)) bad(field, 'must be a public web address.');
  u.hash = '';
  return u.toString();
}

function int(field, v, min, max, { required = false } = {}) {
  if (v === undefined || v === null) {
    if (required) bad(field, 'is required.');
    return null;
  }
  if (!Number.isInteger(v)) bad(field, 'must be a whole number (amounts are whole kobo or cents: 15000 naira is 1500000).');
  if (v < min || v > max) bad(field, `must be between ${min} and ${max}.`);
  return v;
}

function strings(field, v, max, each, { required = false, min = 0 } = {}) {
  if (v === undefined || v === null) {
    if (required) bad(field, 'is required.');
    return [];
  }
  if (!Array.isArray(v)) bad(field, 'must be a list of text.');
  if (v.length > max) bad(field, `can hold at most ${max} items.`);
  if (v.length < min || (required && !v.length)) bad(field, `needs at least ${Math.max(min, 1)} item(s).`);
  return v.map((x, i) => text(`${field}[${i}]`, x, each, { required: true }));
}

// One template field.
function one(field, spec, v) {
  const req = { required: !!spec.required };
  switch (spec.type) {
    case 'string': return text(field, v, spec.max, req);
    case 'url': return link(field, v, req);
    case 'int': return int(field, v, spec.min, spec.max, req);
    case 'bool':
      if (v === undefined) return null;
      if (typeof v !== 'boolean') bad(field, 'must be true or false.');
      return v;
    case 'enum':
      if (v === undefined || v === null || v === '') { if (spec.required) bad(field, 'is required.'); return ''; }
      if (!spec.values.includes(v)) bad(field, `must be one of: ${spec.values.join(', ')}.`);
      return v;
    case 'datetime': {
      if (v === undefined || v === null || v === '') { if (spec.required) bad(field, 'is required.'); return ''; }
      const t = Date.parse(v);
      if (typeof v !== 'string' || !Number.isFinite(t) || !/T\d{2}:\d{2}/.test(v)) bad(field, 'must be a date and time like 2027-01-16T16:00:00+01:00.');
      return new Date(t).toISOString();
    }
    case 'strings': return strings(field, v, spec.max, spec.each, { required: !!spec.required, min: spec.min || 0 });
    case 'list': {
      if (v === undefined || v === null) { if (spec.required) bad(field, 'is required.'); return []; }
      if (!Array.isArray(v)) bad(field, 'must be a list.');
      if (v.length > spec.max) bad(field, `can hold at most ${spec.max} items.`);
      return v.map((row, i) => object(`${field}[${i}]`, spec.of, row));
    }
    default: return bad(field, 'has an unknown type.');
  }
}

function object(field, specs, v) {
  if (v === undefined || v === null) v = {};
  if (typeof v !== 'object' || Array.isArray(v)) bad(field, 'must be an object.');
  for (const k of Object.keys(v)) if (!specs[k]) bad(`${field}.${k}`, `is not a field here. Fields: ${Object.keys(specs).join(', ') || 'none (use specs)'}.`);
  const out = {};
  for (const [k, spec] of Object.entries(specs)) {
    const val = one(`${field}.${k}`, spec, v[k]);
    if (val !== null && val !== '' && !(Array.isArray(val) && !val.length)) out[k] = val;
  }
  return out;
}

function kindFields(kind, v) {
  const k = KIND_FILES[kind];
  const out = object('fields', k.fields, v);
  if (k.rules) {
    const why = k.rules(out);
    if (why) bad('fields', why);
  }
  return out;
}

function media(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) bad('media', 'must be a list of {url, type: "image" | "video", alt}.');
  const imgs = v.filter((m) => m && m.type !== 'video').length;
  const vids = v.filter((m) => m && m.type === 'video').length;
  if (imgs > LIMITS.images) bad('media', `up to ${LIMITS.images} images.`);
  if (vids > LIMITS.videos) bad('media', `up to ${LIMITS.videos} video.`);
  return v.map((m, i) => {
    if (!m || typeof m !== 'object') bad(`media[${i}]`, 'must be {url, type, alt}.');
    for (const k of Object.keys(m)) if (!['url', 'type', 'alt', 'width', 'height'].includes(k)) bad(`media[${i}].${k}`, 'is not a field here. Fields: url, type, alt, width, height.');
    const type = m.type === 'video' ? 'video' : 'image';
    if (m.type && !['image', 'video'].includes(m.type)) bad(`media[${i}].type`, 'must be "image" or "video".');
    return { url: link(`media[${i}].url`, m.url, { required: true }), type, alt: text(`media[${i}].alt`, m.alt, 160), width: int(`media[${i}].width`, m.width, 1, 20000) || null, height: int(`media[${i}].height`, m.height, 1, 20000) || null };
  });
}

function specs(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) bad('specs', 'must be a list of {label, value}.');
  if (v.length > LIMITS.specs) bad('specs', `up to ${LIMITS.specs} pairs.`);
  return v.map((s, i) => {
    if (!s || typeof s !== 'object') bad(`specs[${i}]`, 'must be {label, value}.');
    for (const k of Object.keys(s)) if (!['label', 'value'].includes(k)) bad(`specs[${i}].${k}`, 'is not a field here. Fields: label, value.');
    return { label: text(`specs[${i}].label`, s.label, LIMITS.specLabel, { required: true }), value: text(`specs[${i}].value`, s.value, LIMITS.specValue, { required: true }) };
  });
}

// The offer. Whole minor units only; currency NGN or USD (the user's answer); provider stays empty until payments.
function offer(v, kind) {
  if (v === undefined || v === null) v = { type: 'free' };
  if (typeof v !== 'object' || Array.isArray(v)) bad('offer', 'must be {type, amount, currency, period}.');
  // Empty values (a saved offer read back) count as not sent; provider is server-only and starts empty.
  v = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && !(k === 'provider' && x === '') && !(k === 'note' && x === '')));
  for (const k of Object.keys(v)) if (!['type', 'amount', 'currency', 'period', 'minAmount', 'note'].includes(k)) bad(`offer.${k}`, 'is not a field here. Fields: type, amount, currency, period, minAmount, note.');
  if (!OFFER_TYPES.includes(v.type)) bad('offer.type', `must be one of: ${OFFER_TYPES.join(', ')}.`);
  const out = { type: v.type, amount: null, minAmount: null, currency: null, period: null, note: text('offer.note', v.note, 120), provider: '' };
  if (v.type === 'fixed' || v.type === 'pay_what_you_want') {
    if (!CURRENCIES.includes(v.currency)) bad('offer.currency', `must be ${CURRENCIES.join(' or ')}.`);
    out.currency = v.currency;
    if (v.type === 'fixed') out.amount = int('offer.amount', v.amount, 1, LIMITS.maxAmount, { required: true });
    else out.minAmount = int('offer.minAmount', v.minAmount ?? 0, 0, LIMITS.maxAmount);
  } else if (v.amount !== undefined || v.currency !== undefined) {
    if (v.currency !== undefined && !CURRENCIES.includes(v.currency)) bad('offer.currency', `must be ${CURRENCIES.join(' or ')}.`);
    if (v.amount !== undefined) bad('offer.amount', `is only used with type "fixed".`);
  }
  if (v.period !== undefined && v.period !== null) {
    if (!PERIODS.includes(v.period)) bad('offer.period', `must be one of: ${PERIODS.join(', ')}.`);
    out.period = v.period;
  }
  if (kind === 'subscription' && out.type === 'fixed' && !out.period) bad('offer.period', 'is required for a paid subscription.');
  return out;
}

function access(v) {
  if (v === undefined || v === null) return 'public';
  if (!ACCESS_MODES.includes(v)) bad('access', `must be one of: ${ACCESS_ON.join(', ')}.`);
  if (!ACCESS_ON.includes(v)) fail(400, `access: "${v}" is not switched on yet. Use "public" or "request" for now; paid access comes with payments.`, { field: 'access', code: 'ACCESS_OFF' });
  return v;
}

const CORE = ['name', 'summary', 'description', 'kind', 'category', 'tags', 'media', 'specs', 'fields', 'offer', 'access', 'externalUrl'];

// Validates a full product. `prev` is the saved product for an update: missing fields keep their old value.
function product(input, prev = null) {
  const a = { ...(prev || {}), ...input };
  if (prev && input.kind && input.kind !== prev.kind) bad('kind', 'cannot change after creation. Create a new product instead.');
  if (!KINDS.includes(a.kind)) bad('kind', `must be one of: ${KINDS.join(', ')}. Call get_product_kinds for each template.`);
  const tags = strings('tags', a.tags, LIMITS.tags, LIMITS.tag).map((t) => t.toLowerCase().replace(/\s+/g, '-'));
  const out = {
    name: text('name', a.name, LIMITS.name, { required: true, min: 3 }),
    summary: text('summary', a.summary, LIMITS.summary, { required: true, min: 10 }),
    description: text('description', a.description, LIMITS.description),
    kind: a.kind,
    category: text('category', a.category, LIMITS.category).toLowerCase(),
    tags: [...new Set(tags)],
    media: media(a.media),
    specs: specs(a.specs),
    fields: kindFields(a.kind, a.fields),
    offer: offer(a.offer, a.kind),
    access: access(a.access),
    externalUrl: link('externalUrl', a.externalUrl),
    templateVersion: KIND_FILES[a.kind].version,
  };
  if (out.kind === 'other' && !out.specs.length && !out.description) bad('specs', 'a product of kind "other" needs specs (label and value pairs) or a description.');
  if (out.kind === 'digital' && out.access === 'public' && input.access === undefined && !prev) out.access = 'request';
  return out;
}

// Everything a buyer could read, joined, for the scans.
function allText(p) {
  const parts = [];
  const walk = (v) => (typeof v === 'string' ? parts.push(v) : v && typeof v === 'object' ? Object.values(v).forEach(walk) : null);
  walk({ n: p.name, s: p.summary, d: p.description, c: p.category, t: p.tags, sp: p.specs, f: p.fields, o: p.offer && p.offer.note, x: p.externalUrl });
  return parts.join('\n');
}

// Every link in the product (for review, link safety and look-alike checks).
function links(p) {
  const out = [];
  if (p.externalUrl) out.push(p.externalUrl);
  for (const [k, v] of Object.entries(p.fields || {})) if (typeof v === 'string' && /^https:\/\//.test(v) && /url$/i.test(k)) out.push(v);
  return out;
}

module.exports = { product, offer, media, allText, links, CORE, text, link, int, bad };
