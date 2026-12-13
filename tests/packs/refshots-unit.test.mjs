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

test('models: tries the main model, then the fallback, then OpenAI; stops on 402; never puts the key in errors', async () => {
  const saved = { fetch: globalThis.fetch, or: process.env.OPENROUTER_API_KEY, oa: process.env.OPENAI_API_KEY };
  const secret = 'sk-or-test-SECRET-123';
  process.env.OPENROUTER_API_KEY = secret;
  delete process.env.OPENAI_API_KEY;
  const calls = [];
  const png = await grey(8, 8);
  try {
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body.model);
      if (body.model === 'main/model') return new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${png.toString('base64')}` } }] } }] }), { status: 200 });
    };
    const out = await MODELS.makeImage('p', [{ buf: png, mime: 'image/png' }], { model: 'main/model', fallback: 'openai/gpt-5.4-image-2', quality: 'medium', aspect: '2:3' });
    assert.equal(out.provider, 'openai/gpt-5.4-image-2');
    assert.deepEqual(calls, ['main/model', 'openai/gpt-5.4-image-2']);
    calls.length = 0;
    globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body).model); return new Response(JSON.stringify({ error: { message: 'Insufficient credits' } }), { status: 402 }); };
    await assert.rejects(MODELS.makeImage('p', [], { model: 'main/model', fallback: 'other/model' }), (e) => {
      assert.match(e.message, /402/);
      assert.ok(!e.message.includes(secret), 'key not in the error');
      return true;
    });
    assert.deepEqual(calls, ['main/model'], 'a 402 stops the other OpenRouter model');
    assert.equal(await MODELS.check('c/model', 'x', [], png), null, 'check answers null on failure');
    assert.equal(MODELS.costOf('openai/gpt-5.4-image-2', 'high'), 0.22);
    assert.equal(MODELS.costOf('unknown/model'), 0.1, 'unknown models are reserved high');
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.or === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = saved.or;
    if (saved.oa !== undefined) process.env.OPENAI_API_KEY = saved.oa;
  }
});

test('models: Gemini direct is the default, sends the key in x-goog-api-key, falls back to OpenRouter on a quota answer', async () => {
  const saved = { fetch: globalThis.fetch, g: process.env.GEMINI_API_KEY, or: process.env.OPENROUTER_API_KEY, oa: process.env.OPENAI_API_KEY };
  const gkey = 'AQ.test-SECRET-gemini';
  process.env.GEMINI_API_KEY = gkey;
  process.env.OPENROUTER_API_KEY = 'sk-or-test';
  delete process.env.OPENAI_API_KEY;
  const png = await grey(8, 8);
  const calls = [];
  try {
    globalThis.fetch = async (url, init) => {
      calls.push(String(url));
      if (String(url).includes('generativelanguage')) {
        assert.equal(init.headers['x-goog-api-key'], gkey, 'key goes in the documented header');
        assert.ok(!String(url).includes(gkey), 'key is not in the URL');
        const body = JSON.parse(init.body);
        assert.deepEqual(body.generationConfig.responseModalities, ['IMAGE']);
        assert.equal(body.generationConfig.imageConfig.aspectRatio, '2:3');
        assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'image/png', 'the source picture is sent');
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png.toString('base64') } }] } }] }), { status: 200 });
      }
      return new Response('{}', { status: 500 });
    };
    const out = await MODELS.makeImage('p', [{ buf: png, mime: 'image/png' }], { model: 'google/gemini-3.1-flash-image', fallback: 'openai/gpt-5.4-image-2', aspect: '2:3' });
    assert.equal(out.provider, 'Gemini gemini-3.1-flash-image');
    assert.match(calls[0], /models\/gemini-3\.1-flash-image:generateContent$/);
    calls.length = 0;
    globalThis.fetch = async (url) => {
      calls.push(String(url).includes('generativelanguage') ? 'gemini' : 'openrouter');
      if (String(url).includes('generativelanguage')) return new Response(JSON.stringify({ error: { message: 'You exceeded your current quota, please check your plan and billing details.' } }), { status: 429 });
      return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${png.toString('base64')}` } }] } }] }), { status: 200 });
    };
    const out2 = await MODELS.makeImage('p', [], { model: 'google/gemini-3.1-flash-image', fallback: 'openai/gpt-5.4-image-2', aspect: '1:1' });
    assert.deepEqual(calls, ['gemini', 'openrouter'], 'no Gemini credit: straight on to OpenRouter');
    assert.equal(out2.provider, 'google/gemini-3.1-flash-image');
    calls.length = 0;
    await MODELS.makeImage('p', [], { model: 'google/gemini-3.1-flash-image', provider: 'openrouter', aspect: '1:1' });
    assert.deepEqual(calls, ['openrouter'], 'provider openrouter goes to OpenRouter first');
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'quota billing' } }), { status: 429 });
    await assert.rejects(MODELS.makeImage('p', [], { model: 'google/gemini-3.1-flash-image' }), (e) => { assert.ok(!e.message.includes(gkey)); return true; });
    assert.equal(MODELS.costOf('gemini-3.1-flash-image'), MODELS.costOf('google/gemini-3.1-flash-image'), 'same price either way');
  } finally {
    globalThis.fetch = saved.fetch;
    for (const [k, v] of [['GEMINI_API_KEY', saved.g], ['OPENROUTER_API_KEY', saved.or], ['OPENAI_API_KEY', saved.oa]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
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
