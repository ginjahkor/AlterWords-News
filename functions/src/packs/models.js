// Calls to the image and check models. Pure (only fetch and the keys in the environment), so the Cloud Function
// and the one-command real test use the same code. Keys are read from the environment and never logged.
'use strict';

const OPENAI_MODEL = 'gpt-image-2';
// What one shot is reserved at against the $10 site cap, by model. Over-estimates on purpose.
const MODEL_COST = {
  'google/gemini-3.1-flash-image': 0.07,
  'google/gemini-3.1-flash-lite-image': 0.04,
  'google/gemini-3-pro-image': 0.16,
  'openai/gpt-5.4-image-2': { medium: 0.06, high: 0.22 },
};
const CHECK_COST = 0.002;
// Gemini direct uses the same models without the "google/" prefix, at Google's own price.
const gname = (m) => String(m || '').replace(/^google\//, '');
function costOf(model, quality = 'medium') {
  const c = MODEL_COST[model] !== undefined ? MODEL_COST[model] : MODEL_COST[`google/${gname(model)}`];
  if (typeof c === 'number' && quality === 'high' && String(model).includes('gemini')) return c * 1.5; // 2K output
  if (c === undefined) return 0.1;
  return typeof c === 'number' ? c : c[quality] || c.medium;
}

const SIZE_FOR = (aspect) => {
  const [w, h] = String(aspect || '1:1').split(':').map(Number);
  if (!(w > 0 && h > 0) || w === h) return '1024x1024';
  return w > h ? '1536x1024' : '1024x1536';
};

function dataUrl(r) {
  return `data:${r.mime};base64,${r.buf.toString('base64')}`;
}

async function openRouter(body, timeoutMs = 150000) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw Object.assign(new Error('no OpenRouter key set'), { skip: true });
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://altarword.com', 'X-Title': 'AltarWord Packs' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`OpenRouter ${res.status}: ${String((j.error && j.error.message) || '').slice(0, 200)}`), { status: res.status });
  return j;
}

// One picture from OpenRouter. refs: [{ buf, mime }] in the order the prompt names them.
async function imageOpenRouter(model, prompt, refs, { quality = 'medium', aspect = '2:3' } = {}) {
  const content = [{ type: 'text', text: prompt }, ...refs.map((r) => ({ type: 'image_url', image_url: { url: dataUrl(r) } }))];
  const image_config = model.startsWith('openai/') ? { quality, size: SIZE_FOR(aspect) } : { aspect_ratio: aspect, image_size: quality === 'high' ? '2K' : '1K' };
  const j = await openRouter({ model, modalities: ['image', 'text'], messages: [{ role: 'user', content }], image_config, usage: { include: true } });
  const msg = j.choices && j.choices[0] && j.choices[0].message;
  const imgs = (msg && Array.isArray(msg.images) ? msg.images : []).filter((x) => x && x.image_url && x.image_url.url);
  const url = imgs.length ? imgs[imgs.length - 1].image_url.url : null; // the final picture, not a draft
  const m = /^data:image\/[a-z]+;base64,(.+)$/s.exec(String(url || ''));
  if (!m) throw Object.assign(new Error(`OpenRouter (${model}) returned no image${msg && msg.content ? `: ${String(msg.content).slice(0, 120)}` : ''}`), { empty: true });
  return { buf: Buffer.from(m[1], 'base64'), usd: Number(j.usage && j.usage.cost) || null, genId: j.id || null, tokens: j.usage ? { prompt: j.usage.prompt_tokens || 0, completion: j.usage.completion_tokens || 0 } : null };
}

// Gemini API (Google AI Studio). Works with both key types: the new "AQ." auth keys and restricted "AIza" standard
// keys. Google documents the key in the x-goog-api-key header (a ?key= query also works; a Bearer header does not,
// that is for OAuth tokens). Native endpoint only: the OpenAI-compatible route is not used.
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
async function gemini(model, body, timeoutMs = 150000) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error('no Gemini key set'), { skip: true });
  const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(gname(model))}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String((j.error && j.error.message) || '').split('\n')[0].slice(0, 200);
    const quotaIds = ((j.error && j.error.details) || []).flatMap((d) => (d.violations || []).map((v) => String(v.quotaId || '')));
    const freeTier = res.status === 429 && quotaIds.some((q) => /FreeTier/i.test(q));
    throw Object.assign(new Error(`Gemini ${res.status}: ${msg}${freeTier ? ' [free tier]' : ''}`), { status: res.status, freeTier, noCredit: res.status === 429 && /quota|billing/i.test(msg) });
  }
  return j;
}
const GEMINI_SIZE = { medium: '1K', high: '2K' };
async function imageGemini(model, prompt, refs, { quality = 'medium', aspect = '2:3' } = {}) {
  const parts = [{ text: prompt }, ...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.buf.toString('base64') } }))];
  const j = await gemini(model, { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect || '1:1', imageSize: GEMINI_SIZE[quality] || '1K' } } });
  const cand = j.candidates && j.candidates[0];
  const block = j.promptFeedback && j.promptFeedback.blockReason;
  // Thinking models can return draft images marked thought: the final picture is the last non-thought image.
  const imgs = (cand && cand.content && cand.content.parts || []).filter((p) => p.inlineData && p.inlineData.data && !p.thought);
  const img = imgs[imgs.length - 1];
  if (!img) {
    const why = block || (cand && cand.finishReason) || '';
    throw Object.assign(new Error(`Gemini (${gname(model)}) returned no image${why ? ` (${why})` : ''}`), { empty: true, blocked: /SAFETY|BLOCK|PROHIBITED|RECITATION|OTHER/i.test(why) ? why : '' });
  }
  return { buf: Buffer.from(img.inlineData.data, 'base64'), usd: null };
}

async function imageOpenAI(prompt, refs, { quality = 'medium', aspect = '2:3' } = {}) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw Object.assign(new Error('no OpenAI key set'), { skip: true });
  const form = new FormData();
  form.append('model', OPENAI_MODEL);
  form.append('prompt', prompt);
  form.append('size', SIZE_FOR(aspect));
  form.append('quality', quality);
  form.append('n', '1');
  refs.forEach((r, n) => form.append('image[]', new Blob([r.buf], { type: r.mime }), `ref${n}.${r.mime.split('/')[1]}`));
  const res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(150000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${String((j.error && j.error.message) || '').slice(0, 200)}`);
  const b64 = j.data && j.data[0] && j.data[0].b64_json;
  if (!b64) throw new Error('OpenAI returned no image');
  return { buf: Buffer.from(b64, 'base64'), usd: null };
}

const PROVIDERS = ['gemini', 'openrouter'];
// Uses only the service the user chose; it never moves to another service without saying so.
// provider 'gemini': Gemini direct. provider 'openrouter': OpenRouter (model, then its fallback model on OpenRouter).
// A failure throws one error with a code and a message for the user (see classify).
async function makeImage(prompt, refs, { model, fallback, quality, aspect, provider = 'gemini' }) {
  const gm = String(model || '').includes('gemini') ? gname(model) : 'gemini-3.1-flash-image';
  const tries = provider === 'openrouter'
    ? [...new Set([model, fallback].filter(Boolean))].map((m) => [m, () => imageOpenRouter(m.includes('/') ? m : `google/${m}`, prompt, refs, { quality, aspect })])
    : [...new Set([gm, String(fallback || '').includes('gemini') ? gname(fallback) : null].filter(Boolean))].map((m) => [`Gemini ${m}`, () => imageGemini(m, prompt, refs, { quality, aspect })]);
  let last = null;
  const errors = [];
  for (const [name, fn] of tries) {
    try {
      const out = await fn();
      return { ...out, provider: name };
    } catch (e) {
      last = e;
      errors.push(e.skip ? `${name}: no key set` : e.message);
      if (e.skip || e.status === 402 || e.noCredit || e.status === 401 || e.status === 403) break; // the account, not the model
    }
  }
  const c = classify(last, provider);
  throw Object.assign(new Error(errors.join(' | ')), { code: c.code, userMessage: c.message, provider });
}

// Turns a model error into a code and one plain sentence for the user.
function classify(e, provider = 'gemini') {
  const svc = provider === 'openrouter' ? 'OpenRouter' : 'Google Gemini';
  const m = String((e && e.message) || e || '');
  const st = e && e.status;
  if (e && e.skip) return { code: 'NO_KEY', message: `No ${svc} key is set on the server, so no shot was made.` };
  if (e && e.freeTier) return { code: 'NO_BILLING', message: `${svc} refused: this key's Google project is on the free tier, which allows no image requests. Turn on billing for the project in Google AI Studio, then try again.` };
  if (/prepayment credits are depleted/i.test(m)) return { code: 'NO_CREDIT', message: `${svc} refused: the Google project's prepaid credit is used up. Add credit to the project in Google AI Studio (Billing), then try again.` };
  if (st === 402 || (e && e.noCredit) || /insufficient credits|billing/i.test(m)) return { code: 'NO_CREDIT', message: `${svc} refused: the account has no credit or its quota is used up. Add credit, then try again.` };
  if (st === 429) return { code: 'RATE_LIMIT', message: `${svc} is limiting requests right now. Wait a minute, then try again.` };
  if (st === 401 || st === 403) return { code: 'BAD_KEY', message: `${svc} did not accept the server's key. It may be wrong, revoked or not allowed to use this model.` };
  if (st === 404 || /not found|is not supported|no endpoints/i.test(m)) return { code: 'MODEL_UNAVAILABLE', message: `The image model is not available on ${svc} for this key. Choose the other model or service.` };
  if (e && e.blocked) return { code: 'BLOCKED', message: `${svc} blocked this picture (${e.blocked}). Try a different picture or template.` };
  if (e && e.empty) return { code: 'EMPTY', message: `${svc} answered without a picture. Try again; if it keeps happening, try the other model.` };
  if (st >= 500 || /timeout|aborted/i.test(m)) return { code: 'MODEL_DOWN', message: `${svc} did not answer in time or had an error. Try again in a few minutes.` };
  return { code: 'GEN_FAILED', message: `${svc} could not make this shot. Try again.` };
}

// Asks the check model about one finished panel. Returns the parsed JSON, or null when it could not answer.
async function check(model, prompt, refs, panelBuf, { provider = 'openrouter', geminiModel = 'gemini-3.5-flash-lite', maxTokens = 300 } = {}) {
  if (provider === 'gemini' && process.env.GEMINI_API_KEY) {
    try {
      const parts = [{ text: prompt }, ...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.buf.toString('base64') } })), { inlineData: { mimeType: 'image/png', data: panelBuf.toString('base64') } }];
      const j = await gemini(geminiModel, { contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: maxTokens } }, 60000);
      const text = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p.text || '').join('');
      const m = /\{[\s\S]*\}/.exec(text);
      if (m) return JSON.parse(m[0]);
    } catch (e) { /* fall through to OpenRouter */ }
  }
  const content = [{ type: 'text', text: prompt }, ...refs.map((r) => ({ type: 'image_url', image_url: { url: dataUrl(r) } })), { type: 'image_url', image_url: { url: dataUrl({ buf: panelBuf, mime: 'image/png' }) } }];
  try {
    const j = await openRouter({ model, messages: [{ role: 'user', content }], response_format: { type: 'json_object' }, max_tokens: Math.max(200, maxTokens), temperature: 0 }, 60000);
    const text = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '');
    const m = /\{[\s\S]*\}/.exec(text);
    return m ? JSON.parse(m[0]) : null;
  } catch (e) {
    return null;
  }
}

module.exports = { makeImage, classify, check, costOf, PROVIDERS, gname, CHECK_COST, OPENAI_MODEL, SIZE_FOR };
