// Reference shots (Dec 13): pure checks with no emulator. Template library and validation, prompt builder,
// headless crop and combined sheet (sharp), model fallback order with fetch mocked (no key printed, no money),
// and the shared back button (no loop between the agent page and chat).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const fnRoot = join(here, '..', '..', 'functions');
const require = createRequire(join(fnRoot, 'package.json'));
const T = require('./src/packs/templates.js');
const P = require('./src/packs/prompts.js');
const X = require('./src/packs/imaging.js');
const MODELS = require('./src/packs/models.js');
const sharp = require('sharp');

const grey = (w, h, c = '#808080') => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();

test('template library: 11 built-in templates, one default (3-panel face first), all valid', () => {
  assert.equal(T.BUILT_IN.length, 11);
  const ids = T.BUILT_IN.map((t) => t.id);
  assert.equal(new Set(ids).size, 11, 'no duplicate ids');
  assert.equal(T.defaultId(), 'video_ref_3_face_first');
  for (const t of T.BUILT_IN) {
    const v = T.validate(t);
    assert.equal(v.ok, true, `${t.id}: ${v.errors.join('; ')}`);
    assert.ok(v.template.panels.filter((q) => q.anchor).length <= 1, `${t.id} has at most one anchor`);
  }
  const full = T.validate(T.BUILT_IN.find((t) => t.id === 'full_character_sheet')).template;
  assert.equal(full.shots, 24, 'full sheet uses 24 shots');
  const head = T.validate(T.BUILT_IN.find((t) => t.id === 'video_ref_3_headless')).template;
  assert.ok(head.panels.some((q) => q.crop === 'no_head'), 'headless version has a chin-cropped panel');
  const first = T.validate(T.BUILT_IN.find((t) => t.id === 'video_ref_3_face_first')).template;
  assert.equal(T.ordered(first, null)[0].anchor, true, 'face comes first in the default sheet');
});

test('template validation: a bad library entry is refused with reasons, a good one is accepted', () => {
  const bad = T.validate({ id: 'Bad Id!', name: '', panels: [{ id: 'x', view: 'upside', framing: 'nope' }] });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 2, bad.errors.join('; '));
  const twoAnchors = T.validate({ id: 'two_faces', name: 'Two', kind: 'character', panels: [{ id: 'a', label: 'A', view: 'front', framing: 'closeup', anchor: true }, { id: 'b', label: 'B', view: 'back', framing: 'closeup', anchor: true }] });
  assert.equal(twoAnchors.ok, false);
  const good = T.validate({ id: 'side_pair', name: 'Side pair', kind: 'character', suits: ['kling', 'not_a_model'], panels: [{ id: 'left', label: 'Left', view: 'left', framing: 'full_body' }, { id: 'right', label: 'Right', view: 'right', framing: 'full_body' }] });
  assert.equal(good.ok, true, good.errors.join('; '));
  assert.deepEqual(good.template.suits, ['kling'], 'unknown model names are dropped');
  const pv = T.publicView(good.template);
  assert.equal(pv.shots, 2);
});

test('prompts: identity lock, face anchor reference, owner note, no text; check prompt names the panel', () => {
  const t = T.validate(T.BUILT_IN.find((x) => x.id === 'video_ref_3_headless')).template;
  const back = t.panels.find((q) => q.id === 'back');
  const pack = { name: 'Amara', identity: { description: 'a city courier', traits: { hair: 'long braids' } } };
  const s = P.panelPrompt(pack, t, back, { refCount: 2, hasAnchor: true, note: 'holding a parcel' });
  assert.match(s, /IDENTITY LOCK/);
  assert.match(s, /Amara/);
  assert.match(s, /long braids/);
  assert.match(s, /approved face close-up/);
  assert.match(s, /holding a parcel/);
  assert.match(s, /no text/);
  assert.match(s, /#8a8a8a/);
  const noAnchor = P.panelPrompt(pack, t, back, { refCount: 1, hasAnchor: false });
  assert.doesNotMatch(noAnchor, /approved face close-up/);
  assert.match(P.checkPrompt(back, false), /Body back/);
  assert.equal(P.scoreOf({ same_identity: 8, same_outfit: 9, framing: 6, clean_background: 10 }), 6, 'lowest axis');
  assert.equal(P.scoreOf(null), null);
});

test('imaging: headless crop keeps the body below the chin; combined sheet is one picture', async () => {
  const full = await grey(400, 600);
  const cut = await X.cropNoHead(full, 0.25);
  const m = await sharp(cut).metadata();
  assert.equal(m.width, 400);
  assert.equal(m.height, 600 - Math.round(600 * 0.26));
  const fallback = await sharp(await X.cropNoHead(full, NaN)).metadata();
  assert.equal(fallback.height, 600 - Math.round(600 * 0.21), 'no chin line from the check: cut at 20%');
  const panels = [{ id: 'face', buf: await grey(300, 450, '#a05050') }, { id: 'front', buf: await grey(300, 450, '#5050a0') }, { id: 'back', buf: await grey(300, 450, '#50a050') }];
  const sheet = await X.composeSheet({ panels, grid: '3x1', background: '#8a8a8a', panelAspect: '2:3' });
  const sm = await sharp(sheet).metadata();
  assert.equal(sm.format, 'png');
  assert.ok(sm.width > sm.height, `a 3x1 sheet is wide (${sm.width}x${sm.height})`);
  const pal = await X.palette(panels[0].buf, '#8a8a8a');
  assert.ok(Array.isArray(pal));
});

test('models: OpenRouter tries its model then its fallback model only; stops on 402 with NO_CREDIT; never puts the key in errors', async () => {
  const saved = { fetch: globalThis.fetch, or: process.env.OPENROUTER_API_KEY, oa: process.env.OPENAI_API_KEY };
  const secret = 'sk-or-test-SECRET-123';
  process.env.OPENROUTER_API_KEY = secret;
  process.env.OPENAI_API_KEY = 'sk-openai-should-not-be-used';
  const calls = [];
  const png = await grey(8, 8);
  try {
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body.model);
      if (body.model === 'main/model') return new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${png.toString('base64')}` } }] } }] }), { status: 200 });
    };
    const out = await MODELS.makeImage('p', [{ buf: png, mime: 'image/png' }], { model: 'main/model', fallback: 'other/model', quality: 'medium', aspect: '2:3', provider: 'openrouter' });
    assert.equal(out.provider, 'other/model');
    assert.deepEqual(calls, ['main/model', 'other/model'], 'no OpenAI call: only the chosen service');
    calls.length = 0;
    globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body).model); return new Response(JSON.stringify({ error: { message: 'Insufficient credits' } }), { status: 402 }); };
    await assert.rejects(MODELS.makeImage('p', [], { model: 'main/model', fallback: 'other/model', provider: 'openrouter' }), (e) => {
      assert.equal(e.code, 'NO_CREDIT');
      assert.match(e.userMessage, /no credit/);
      assert.ok(!e.message.includes(secret) && !e.userMessage.includes(secret), 'key not in the error');
      return true;
    });
    assert.deepEqual(calls, ['main/model'], 'a 402 stops the other OpenRouter model');
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'I cannot help with that' } }] }), { status: 200 });
    await assert.rejects(MODELS.makeImage('p', [], { model: 'main/model', provider: 'openrouter' }), (e) => e.code === 'EMPTY');
    delete process.env.OPENROUTER_API_KEY;
    await assert.rejects(MODELS.makeImage('p', [], { model: 'main/model', provider: 'openrouter' }), (e) => e.code === 'NO_KEY');
    assert.equal(await MODELS.check('c/model', 'x', [], png), null, 'check answers null on failure');
    assert.equal(MODELS.costOf('openai/gpt-5.4-image-2', 'high'), 0.22);
    assert.equal(MODELS.costOf('unknown/model'), 0.1, 'unknown models are reserved high');
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.or === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = saved.or;
    if (saved.oa === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = saved.oa;
  }
});

test('models: Gemini sends the key in x-goog-api-key, never switches service, and each failure has a clear code', async () => {
  const saved = { fetch: globalThis.fetch, g: process.env.GEMINI_API_KEY, or: process.env.OPENROUTER_API_KEY };
  const gkey = 'AQ.test-SECRET-gemini';
  process.env.GEMINI_API_KEY = gkey;
  process.env.OPENROUTER_API_KEY = 'sk-or-test';
  const png = await grey(8, 8);
  const calls = [];
  const gem = (status, error) => async (url) => { calls.push(String(url).includes('generativelanguage') ? 'gemini' : 'openrouter'); return new Response(JSON.stringify({ error }), { status }); };
  try {
    globalThis.fetch = async (url, init) => {
      calls.push(String(url));
      assert.equal(init.headers['x-goog-api-key'], gkey, 'key goes in the documented header');
      assert.ok(!String(url).includes(gkey), 'key is not in the URL');
      const body = JSON.parse(init.body);
      assert.deepEqual(body.generationConfig.responseModalities, ['IMAGE']);
      assert.equal(body.generationConfig.imageConfig.aspectRatio, '2:3');
      assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'image/png', 'the source picture is sent');
      // A thinking model can send a draft (thought) image first: the final one is used.
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ thought: true, inlineData: { mimeType: 'image/png', data: 'AAAA' } }, { inlineData: { mimeType: 'image/png', data: png.toString('base64') } }] } }] }), { status: 200 });
    };
    const out = await MODELS.makeImage('p', [{ buf: png, mime: 'image/png' }], { model: 'google/gemini-3.1-flash-image', aspect: '2:3' });
    assert.equal(out.provider, 'Gemini gemini-3.1-flash-image');
    assert.match(calls[0], /models\/gemini-3\.1-flash-image:generateContent$/);
    assert.equal(out.buf.length, png.length, 'not the thought image');
    calls.length = 0;
    // Google's free tier has no image quota: NO_BILLING, and no move to OpenRouter or a second model.
    globalThis.fetch = gem(429, { message: 'You exceeded your current quota, please check your plan and billing details.', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] });
    await assert.rejects(MODELS.makeImage('p', [], { model: 'google/gemini-3.1-flash-image', fallback: 'gemini-3-pro-image' }), (e) => {
      assert.equal(e.code, 'NO_BILLING'); assert.match(e.userMessage, /billing/); assert.ok(!e.message.includes(gkey)); return true;
    });
    assert.deepEqual(calls, ['gemini'], 'no silent switch to OpenRouter, and an account error stops the second model');
    const codes = [];
    for (const [st, err] of [[429, { message: 'Resource exhausted, try later' }], [403, { message: 'denied' }], [404, { message: 'models/x is not found' }], [503, { message: 'overloaded' }]]) {
      globalThis.fetch = gem(st, err);
      await MODELS.makeImage('p', [], { model: 'gemini-3.1-flash-image' }).catch((e) => codes.push(e.code));
    }
    assert.deepEqual(codes, ['RATE_LIMIT', 'BAD_KEY', 'MODEL_UNAVAILABLE', 'MODEL_DOWN']);
    globalThis.fetch = async () => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 });
    await assert.rejects(MODELS.makeImage('p', [], { model: 'gemini-3.1-flash-image' }), (e) => e.code === 'BLOCKED');
    delete process.env.GEMINI_API_KEY;
    await assert.rejects(MODELS.makeImage('p', [], { model: 'gemini-3.1-flash-image' }), (e) => e.code === 'NO_KEY' && /No Google Gemini key/.test(e.userMessage));
    assert.equal(MODELS.costOf('gemini-3.1-flash-image'), MODELS.costOf('google/gemini-3.1-flash-image'), 'same price either way');
  } finally {
    globalThis.fetch = saved.fetch;
    for (const [k, v] of [['GEMINI_API_KEY', saved.g], ['OPENROUTER_API_KEY', saved.or]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

// ---------- the shared back button ----------
function fakeBrowser(start) {
  const store = new Map();
  const w = {
    location: null,
    sessionStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    history: { length: 1, back: () => { w.went = 'back'; } },
    setTimeout: () => 1, clearTimeout: () => {}, addEventListener: () => {},
  };
  const go = (path) => {
    const u = new URL(path, 'https://altarword.com');
    w.location = { pathname: u.pathname, search: u.search, replace: (p) => { w.replaced = p; } };
  };
  go(start);
  w.go = go;
  return w;
}

test('back button: opened straight from a link it replaces with the parent (no loop); after a visit it goes back', async () => {
  const w = fakeBrowser('/chat.html?c=abc');
  globalThis.window = w;
  globalThis.performance = { getEntriesByType: () => [{ type: 'navigate' }] };
  globalThis.document = { querySelectorAll: () => [] };
  const B = await import(`../../app/js/shared/back.js?t=${Date.now()}`);
  // Chat opened from a notification link: nothing before it, so Back replaces it with the chats list.
  assert.equal(B.canGoBack(), false);
  assert.equal(B.goBack(B.parentOf('/chat.html')), 'parent');
  assert.equal(w.replaced, '/dashboard.html#chats');
  // Agent page -> chat -> Back goes back in history, and the trail drops the chat page.
  w.replaced = undefined;
  w.go('/agent-inbox.html?a=1'); B.trackPage();
  w.go('/chat.html?c=abc'); B.trackPage();
  w.history.length = 3;
  assert.equal(B.canGoBack(), true);
  assert.equal(B.goBack('/x'), 'history');
  assert.equal(w.went, 'back');
  w.go('/agent-inbox.html?a=1'); B.trackPage();
  assert.equal(B.trail()[B.trail().length - 1], '/agent-inbox.html?a=1');
  assert.ok(!B.trail().includes('/chat.html?c=abc') || B.trail().indexOf('/chat.html?c=abc') < B.trail().indexOf('/agent-inbox.html?a=1'), 'chat is not after the agent page');
  // Back again from the agent page: nothing before it in this tab, so it goes to its parent, never to chat.
  w.replaced = undefined;
  assert.equal(B.goBack(B.parentOf('/agent-inbox.html')), 'parent');
  assert.equal(w.replaced, '/dashboard.html#agents');
  assert.equal(B.parentOf('/packs/edit/pk1'), '/packs/mine');
  assert.equal(B.parentOf('/pk/pk1'), '/packs');
  delete globalThis.window; delete globalThis.document;
});

test('models: Google "prepayment credits are depleted" (billing on, no prepaid credit) reads as NO_CREDIT with the AI Studio step', () => {
  const e = Object.assign(new Error('gemini 402: Your prepayment credits are depleted. Please go to AI Studio'), { status: 402 });
  const c = MODELS.classify(e, 'gemini');
  assert.equal(c.code, 'NO_CREDIT');
  assert.match(c.message, /prepaid credit is used up/);
  assert.match(c.message, /Google AI Studio/);
});

test('one image per sheet (Dec 24): every template gets one prompt with its layout, order, views, background and the owner notes; aspect fits the grid', () => {
  const pack = { name: 'Amara', identity: { description: 'courier in a teal bomber jacket' } };
  for (const raw of T.BUILT_IN) {
    const t = T.validate(raw).template;
    const ids = T.ordered(t, null).map((q) => q.id);
    const rows = X.rowsFor(t.layout.grid, ids, (id) => (t.panels.find((q) => q.id === id) || {}).section);
    assert.equal(rows.flat().length, t.panels.length, `${t.id}: every panel placed once`);
    const p = P.sheetPrompt(pack, t, { rows, refRoles: ['any'], note: 'watercolour style' });
    assert.match(p, /Make ONE single image/, t.id);
    assert.match(p, new RegExp(`panel ${t.panels.length} `), `${t.id}: names the last panel`);
    assert.match(p, /IDENTITY LOCK/);
    assert.match(p, /NO TEXT/);
    assert.match(p, /BACKGROUND: one plain seamless/);
    assert.match(p, /OWNER'S NOTES[^\n]*watercolour style/, `${t.id}: owner notes on top`);
    assert.ok(P.ASPECTS.includes(P.sheetAspect(t, rows)), `${t.id}: aspect accepted by the models`);
    assert.ok(p.length < 10000, `${t.id}: prompt stays a sensible size (${p.length})`);
  }
  const t3 = T.validate(T.BUILT_IN.find((t) => t.id === 'video_ref_3_face_first')).template;
  const r3 = [['face', 'front', 'back']];
  assert.ok(['16:9', '3:2', '21:9'].includes(P.sheetAspect(t3, r3)), `3 portrait panels in a row is landscape (${P.sheetAspect(t3, r3)})`);
  const p3 = P.sheetPrompt(pack, t3, { rows: r3, refRoles: ['face', 'body'] });
  assert.match(p3, /3 panels side by side in one row/);
  assert.ok(p3.indexOf('panel 1 (first from the left): the character facing the camera straight on, tight face close-up') > 0 && p3.indexOf('panel 3 (third from the left): the character seen from directly behind') > 0, 'face first, back last, in order');
  assert.match(p3, /Picture 1 is the face reference/);
  assert.match(p3, /Picture 2 is the full-body reference/);
  assert.match(p3, /down to the feet/, 'full-body panels must show the feet');
  const tt = T.validate(T.BUILT_IN.find((t) => t.id === 'turnaround_7')).template;
  const rt = X.rowsFor(tt.layout.grid, T.ordered(tt, null).map((q) => q.id), () => null);
  assert.match(P.sheetPrompt(pack, tt, { rows: rt }), /2 rows: 4 panels, then 3 panels/);
  assert.match(P.sheetPrompt(pack, tt, { rows: rt }), /nose, chest, knees and toes ALL point to the LEFT edge/, "side views name the edge of the picture (AW-11 wording)");
});

test('one image per sheet: the stand-in sheet (tests only) is one composed picture in the template layout', async () => {
  process.env.FUNCTIONS_EMULATOR = 'true';
  process.env.PACKS_GEN_STANDIN = 'true';
  const G = require('./src/packs/gen.js');
  const t = T.validate(T.BUILT_IN.find((x) => x.id === 'turnaround_7')).template;
  const plan = G.sheetPlan(t, null);
  assert.deepEqual(Object.keys(plan.shots), ['sheet'], 'one job per sheet');
  assert.equal(plan.rows.length, 2);
  const d = { template: t, rows: plan.rows.map((r) => r.join(',')), panelOrder: plan.panels.map((q) => q.id), note: '' };
  const out = await G.makeSheet({ name: 'x', identity: {} }, d, [], 1);
  const m = await sharp(out.buf).metadata();
  assert.ok(m.width > m.height, `landscape sheet ${m.width}x${m.height}`);
  assert.equal(out.provider, 'stand-in');
});

test('several pictures (Dec 25): the prompt names each reference by its order; big references are shrunk before the call', async () => {
  const pack = { name: 'Amara', kind: 'character', identity: { appearance: 'short braids' } };
  const t = T.validate(T.BUILT_IN.find((x) => x.id === 'video_ref_3_face_first')).template;
  const p = P.sheetPrompt(pack, t, { rows: [['face', 'front', 'back']], refRoles: ['face', 'body', 'extra', 'extra'] });
  assert.match(p, /Picture 1 is the face reference/);
  assert.match(p, /Picture 2 is the full-body reference/);
  assert.match(p, /Picture 3 is another reference of the same subject/);
  assert.match(p, /Picture 4 is another reference/);
  const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#888' } }).png().toBuffer();
  const small = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#888' } }).png().toBuffer();
  const a = await X.fitRef(big, 'image/png');
  const m = await sharp(a.buf).metadata();
  assert.equal(a.mime, 'image/jpeg');
  assert.ok(Math.max(m.width, m.height) <= 1536, `shrunk to ${m.width}x${m.height}`);
  const b = await X.fitRef(small, 'image/png');
  assert.equal(b.buf, small, 'a small picture is sent as it is');
});
