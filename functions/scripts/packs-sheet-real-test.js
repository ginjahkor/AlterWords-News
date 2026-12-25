#!/usr/bin/env node
// Real test of ONE-IMAGE reference sheets (Dec 24): one model call per sheet, with the same prompt (prompts.sheetPrompt),
// layout and aspect as the Cloud Function. Writes the PNG, the prompt and the cost to a folder; touches no live data.
//   node functions/scripts/packs-sheet-real-test.js --photos a.jpg[,b.jpg] --roles face,body --template video_ref_3_face_first \
//        --name "Amara the courier" --desc "..." [--note "..."] [--model google/gemini-3.1-flash-image] [--max-usd 2]
// Reads OPENROUTER_API_KEY from the environment (never printed).
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const T = require('../src/packs/templates');
const P = require('../src/packs/prompts');
const X = require('../src/packs/imaging');
const MODELS = require('../src/packs/models');

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const photos = opt('photos', '/tmp/rs/amara.jpg').split(',');
const roles = opt('roles', photos.length === 2 ? 'face,body' : 'any').split(',');
const tid = opt('template', 'video_ref_3_face_first');
const model = opt('model', 'google/gemini-3.1-flash-image');
const out = opt('out', '/home/sprite/packs-real-test/sheets');
const tag = opt('tag', `${tid}-${Date.now()}`);

async function credit() {
  const r = await fetch('https://openrouter.ai/api/v1/credits', { headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` } });
  const d = (await r.json()).data || {};
  return Number(d.total_credits || 0) - Number(d.total_usage || 0);
}

(async () => {
  const raw = T.BUILT_IN.find((t) => t.id === tid);
  if (!raw) throw new Error(`unknown template ${tid}`);
  const t = T.validate(raw).template;
  const ids = T.ordered(t, null).map((q) => q.id);
  const rows = X.rowsFor(t.layout.grid, ids, (id) => (t.panels.find((q) => q.id === id) || {}).section);
  const aspect = P.sheetAspect(t, rows);
  const pack = { name: opt('name', 'Amara the courier'), identity: { description: opt('desc', ''), style: opt('style', '') } };
  const prompt = P.sheetPrompt(pack, t, { rows, refRoles: roles, note: opt('note', '') });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${tag}.prompt.txt`), `${prompt}\n\n[aspect ${aspect}, model ${model}]\n`);
  if (argv.includes('--dry-run')) { console.log(prompt, '\naspect', aspect); return; }
  const before = await credit();
  if (before < 0.3) throw new Error(`only $${before.toFixed(2)} left`);
  const refs = [];
  for (const p of photos) refs.push({ buf: await sharp(fs.readFileSync(p)).rotate().resize({ width: 1280, height: 1280, fit: 'inside' }).jpeg({ quality: 90 }).toBuffer(), mime: 'image/jpeg' });
  const t0 = Date.now();
  const r = await MODELS.makeImage(prompt, refs, { model, fallback: null, quality: 'medium', aspect, provider: 'openrouter' });
  const png = await sharp(r.buf).png().toBuffer();
  const meta = await sharp(png).metadata();
  fs.writeFileSync(path.join(out, `${tag}.png`), png);
  let genCost = null;
  if (r.genId) {
    for (let i = 0; i < 6 && genCost === null; i++) {
      await new Promise((ok) => setTimeout(ok, 2500));
      const g = await fetch(`https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(r.genId)}`, { headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` } });
      if (g.ok) { const d = (await g.json()).data || {}; genCost = d.total_cost != null ? Number(d.total_cost) : null; }
    }
  }
  const after = await credit();
  const res = { tag, template: tid, model, provider: r.provider, aspect, size: `${meta.width}x${meta.height}`, seconds: Math.round((Date.now() - t0) / 1000), usageCost: r.usd, generationCost: genCost, creditDrop: +(before - after).toFixed(5), tokens: r.tokens, left: +after.toFixed(4) };
  fs.writeFileSync(path.join(out, `${tag}.json`), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
})().catch((e) => { console.error('FAILED', e.code || '', e.message); process.exit(1); });
