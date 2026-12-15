#!/usr/bin/env node
// One-command real test of reference shots (Dec 13). Makes the 3-panel sheet (face first), the 3-panel sheet
// (headless front body) and the turnaround from the Amara demo photo, with the same template library, prompts,
// model order, quality check (one redo under 7/10), chin crop and sheet joining as the Cloud Function.
// It runs on this machine and writes PNGs to a folder; it touches no Firestore, Storage or live data.
//
//   node functions/scripts/packs-refshot-real-test.js            real run (reads OPENROUTER_API_KEY, never prints it)
//   node functions/scripts/packs-refshot-real-test.js --dry-run  same path with a mocked model, costs nothing
//
// Options: --photo <file>  --out <folder>  --templates a,b,c  --quality medium|high  --max-usd 1.50  --no-check
// The key: OPENROUTER_API_KEY in the environment, else read from the Firebase secret on ginjah-x through the
// Firebase CLI (firebase functions:secrets:access). It is kept in memory only and never logged.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const sharp = require('sharp');
const T = require('../src/packs/templates');
const P = require('../src/packs/prompts');
const X = require('../src/packs/imaging');
const MODELS = require('../src/packs/models');
const { CHECK_MIN } = require('../src/packs/config');

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt; };
const flag = (name) => argv.includes(`--${name}`);
const DRY = flag('dry-run');
const PHOTO = opt('photo', '/home/sprite/packs-demo/amara-front.jpg');
const TEMPLATES = opt('templates', 'video_ref_3_face_first,video_ref_3_headless,turnaround_7').split(',').map((s) => s.trim()).filter(Boolean);
const QUALITY = opt('quality', 'medium');
const MAX_USD = Number(opt('max-usd', '1.50'));
const CHECK = !flag('no-check');
const GEN_MODEL = process.env.PACKS_GEN_MODEL || 'google/gemini-3.1-flash-image';
const FALLBACK = process.env.PACKS_GEN_FALLBACK_MODEL || 'openai/gpt-5.4-image-2';
const CHECK_MODEL = process.env.PACKS_CHECK_MODEL || 'google/gemini-3.1-flash-lite';
// --provider=openrouter to try OpenRouter first; Gemini direct (GEMINI_API_KEY) is the default.
const PROVIDER = (process.argv.find((a) => a.startsWith('--provider=')) || '--provider=gemini').split('=')[1];
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = opt('out', `/home/sprite/packs-real-test/${DRY ? 'dry-' : ''}${stamp}`);

// The Amara demo pack's identity, as seeded on the preview.
const PACK = {
  name: 'Amara the courier',
  identity: {
    description: 'Young woman, short natural hair, teal bomber jacket over a white tee, small gold hoops.',
    traits: { hair: 'short natural', jacket: 'teal bomber', earrings: 'gold hoops' },
  },
};

function secret(name) {
  if (process.env[name]) return;
  try {
    const v = execFileSync('firebase', ['functions:secrets:access', name, '--project', 'ginjah-x'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (v) process.env[name] = v;
  } catch (_) { /* reported below without the value */ }
}
function loadKey() {
  secret('GEMINI_API_KEY');
  secret('OPENROUTER_API_KEY');
  if (!process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY) throw new Error('No Gemini or OpenRouter key: set one or sign in to the Firebase CLI for ginjah-x.');
}

async function credit() {
  const r = await fetch('https://openrouter.ai/api/v1/credits', { headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` } });
  if (!r.ok) return { ok: false, status: r.status };
  const j = await r.json();
  const d = j.data || {};
  return { ok: true, left: Number(d.total_credits || 0) - Number(d.total_usage || 0) };
}

// The dry run's model: a flat picture per call, and a passing check with a chin line.
function mockFetch() {
  let n = 0;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body || '{}');
    if (body.response_format) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ same_identity: 8, same_outfit: 8, framing: 9, clean_background: 9, chin_y: 0.24, problem: '' }) } }] }), { status: 200 });
    n += 1;
    const png = await sharp({ create: { width: 640, height: 960, channels: 3, background: `hsl(${(n * 47) % 360},40%,55%)` } }).png().toBuffer();
    return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${png.toString('base64')}` } }] } }] }), { status: 200 });
  };
}

async function main() {
  if (!fs.existsSync(PHOTO)) throw new Error(`No photo at ${PHOTO}`);
  const templates = TEMPLATES.map((id) => {
    const raw = T.BUILT_IN.find((t) => t.id === id);
    if (!raw) throw new Error(`Unknown template ${id}. Known: ${T.BUILT_IN.map((t) => t.id).join(', ')}`);
    return T.validate(raw).template;
  });
  const shots = templates.reduce((s, t) => s + t.panels.length, 0);
  const per = MODELS.costOf(GEN_MODEL, QUALITY);
  const worst = shots * per * 2 + shots * 2 * (CHECK ? MODELS.CHECK_COST : 0); // every shot redone once
  console.log(`Templates: ${templates.map((t) => `${t.id} (${t.panels.length})`).join(', ')}`);
  console.log(`Shots: ${shots}. Model ${GEN_MODEL}, fallback ${FALLBACK}, ${QUALITY}. About $${(shots * per).toFixed(2)}, at most $${worst.toFixed(2)} if every shot is redone. Cap $${MAX_USD.toFixed(2)}.`);
  if (DRY) { mockFetch(); process.env.OPENROUTER_API_KEY = 'dry-run'; delete process.env.GEMINI_API_KEY; } else {
    loadKey();
    const c = PROVIDER === 'openrouter' && process.env.OPENROUTER_API_KEY ? await credit() : { ok: false, status: 'skipped, Gemini first' };
    if (c.ok) {
      console.log(`OpenRouter credit left: $${c.left.toFixed(2)}`);
      if (c.left < shots * per) throw new Error(`Not enough OpenRouter credit ($${c.left.toFixed(2)}) for ${shots} shots (about $${(shots * per).toFixed(2)}). Add credit, then run again.`);
    } else console.log(`Could not read the credit (HTTP ${c.status}); going on, a 402 stops the run.`);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const photo = { buf: await sharp(fs.readFileSync(PHOTO)).rotate().resize({ width: 1024, height: 1024, fit: 'inside' }).jpeg({ quality: 90 }).toBuffer(), mime: 'image/jpeg' };
  let spent = 0;
  const spend = (usd) => { spent += usd; };
  const report = [];
  for (const t of templates) {
    const panels = T.ordered(t, null);
    const done = {};
    let anchorBuf = null;
    for (const panel of panels) {
      const refs = [photo];
      const hasAnchor = !!(anchorBuf && !panel.anchor);
      if (hasAnchor) refs.push({ buf: anchorBuf, mime: 'image/png' });
      const prompt = P.panelPrompt(PACK, t, panel, { refCount: refs.length, hasAnchor, note: '' });
      let best = null;
      for (let round = 0; round < 2; round += 1) {
        if (spent + per > MAX_USD) { console.log(`Stopped: the next shot would pass the $${MAX_USD.toFixed(2)} cap.`); break; }
        const t0 = Date.now();
        const out = await MODELS.makeImage(prompt, refs, { model: GEN_MODEL, fallback: FALLBACK, quality: QUALITY, aspect: t.layout.panelAspect, provider: PROVIDER });
        spend(MODELS.costOf(out.provider === 'OpenAI direct' ? FALLBACK : out.provider, QUALITY));
        const buf = await sharp(out.buf).png().toBuffer();
        let verdict = null;
        if (CHECK) { verdict = await MODELS.check(CHECK_MODEL, P.checkPrompt(panel, panel.crop === 'no_head'), refs.slice(0, 3), buf, { provider: PROVIDER }); spend(MODELS.CHECK_COST); }
        const score = P.scoreOf(verdict);
        const cand = { buf, provider: out.provider, score, chinY: verdict ? Number(verdict.chin_y) : NaN, problem: (verdict && verdict.problem) || '', retried: round === 1, secs: Math.round((Date.now() - t0) / 1000) };
        if (!best || (score !== null && (best.score === null || score > best.score))) best = cand;
        if (score === null || score >= CHECK_MIN) break;
      }
      if (!best) break;
      if (panel.crop === 'no_head') best.buf = await X.cropNoHead(best.buf, best.chinY);
      if (panel.anchor) anchorBuf = best.buf;
      const file = path.join(OUT, `${t.id}--${panel.id}.png`);
      fs.writeFileSync(file, best.buf);
      done[panel.id] = best;
      const line = `${t.id} / ${panel.id}: ${best.provider}, score ${best.score === null ? 'n/a' : best.score}${best.retried ? ', redone once' : ''}${best.score !== null && best.score < CHECK_MIN ? ', FLAGGED' : ''}${best.problem ? ` (${best.problem})` : ''}, ${best.secs}s`;
      console.log(line);
      report.push(line);
    }
    const kept = t.panels.filter((q) => done[q.id]).map((q) => ({ id: q.id, buf: done[q.id].buf, section: q.section }));
    if (kept.length >= 2) {
      const sheet = await X.composeSheet({ panels: kept, grid: t.layout.grid, background: t.layout.background, panelAspect: t.layout.panelAspect, swatches: [] });
      fs.writeFileSync(path.join(OUT, `${t.id}--SHEET.png`), sheet);
      console.log(`${t.id}: joined sheet saved.`);
    }
  }
  const summary = `${DRY ? 'Dry run (mocked model, $0 spent)' : `Spent about $${spent.toFixed(2)}`}. Files in ${OUT}`;
  fs.writeFileSync(path.join(OUT, 'report.txt'), [...report, summary].join('\n') + '\n');
  console.log(summary);
}

main().catch((e) => {
  let msg = String((e && e.message) || e);
  for (const key of [process.env.OPENROUTER_API_KEY, process.env.GEMINI_API_KEY]) if (key && key.length > 8) msg = msg.split(key).join('[key]');
  console.error(`Real test stopped${e && e.code ? ` (${e.code})` : ""}: ${e && e.userMessage ? `${e.userMessage} | ` : ""}${msg}`);
  process.exit(1);
});
