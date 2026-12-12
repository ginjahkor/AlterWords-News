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
function costOf(model, quality = 'medium') {
  const c = MODEL_COST[model];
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
  const image_config = model.startsWith('openai/') ? { quality, size: SIZE_FOR(aspect) } : { aspect_ratio: aspect };
  const j = await openRouter({ model, modalities: ['image', 'text'], messages: [{ role: 'user', content }], image_config });
  const msg = j.choices && j.choices[0] && j.choices[0].message;
  const url = msg && msg.images && msg.images[0] && msg.images[0].image_url && msg.images[0].image_url.url;
  const m = /^data:image\/[a-z]+;base64,(.+)$/s.exec(String(url || ''));
  if (!m) throw new Error(`OpenRouter (${model}) returned no image${msg && msg.content ? `: ${String(msg.content).slice(0, 120)}` : ''}`);
  return { buf: Buffer.from(m[1], 'base64'), usd: Number(j.usage && j.usage.cost) || null };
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

// Tries the template's model (or the main model), then the fallback model, then OpenAI directly.
async function makeImage(prompt, refs, { model, fallback, quality, aspect }) {
  const errors = [];
  const tries = [...new Set([model, fallback].filter(Boolean))].map((m) => [m, () => imageOpenRouter(m, prompt, refs, { quality, aspect })]);
  tries.push(['OpenAI direct', () => imageOpenAI(prompt, refs, { quality, aspect })]);
  for (const [name, fn] of tries) {
    try {
      const out = await fn();
      return { ...out, provider: name };
    } catch (e) {
      errors.push(e.skip ? `${name}: no key set` : e.message);
      if (e.status === 402) break; // no credit: the other OpenRouter model would fail the same way
    }
  }
  throw new Error(errors.join(' | '));
}

// Asks the check model about one finished panel. Returns the parsed JSON, or null when it could not answer.
async function check(model, prompt, refs, panelBuf) {
  const content = [{ type: 'text', text: prompt }, ...refs.map((r) => ({ type: 'image_url', image_url: { url: dataUrl(r) } })), { type: 'image_url', image_url: { url: dataUrl({ buf: panelBuf, mime: 'image/png' }) } }];
  try {
    const j = await openRouter({ model, messages: [{ role: 'user', content }], response_format: { type: 'json_object' }, max_tokens: 200, temperature: 0 }, 60000);
    const text = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '');
    const m = /\{[\s\S]*\}/.exec(text);
    return m ? JSON.parse(m[0]) : null;
  } catch (e) {
    return null;
  }
}

module.exports = { makeImage, check, costOf, CHECK_COST, OPENAI_MODEL, SIZE_FOR };
