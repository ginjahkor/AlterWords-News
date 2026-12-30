// AW-11: make a few real one-image sheets with the server's own code (prompt, model call, direction check and
// repair), outside any database, and save the picture before and after the repair with the check's report.
// Spends real OpenRouter money (about $0.07 a sheet plus $0.002 a check).
//   node tools/real-sheet-check.js <out-dir> <template-id> <tag> <picture> [more pictures...]
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'functions');
for (const l of fs.readFileSync(path.join(root, '.secret.local'), 'utf8').split('\n')) {
  const m = /^([A-Z_]+)=(.*)$/.exec(l.trim());
  if (m && /OPENROUTER_API_KEY|GEMINI_API_KEY/.test(m[1])) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
}
process.env.PACKS_CHECK_ENABLED = 'true';
const T = require(path.join(root, 'src/packs/templates'));
const X = require(path.join(root, 'src/packs/imaging'));
const G = require(path.join(root, 'src/packs/gen'));
const O = require(path.join(root, 'src/packs/orient'));

(async () => {
  const [out, templateId, tag, ...pics] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const t = (await T.all()).find((x) => x.id === templateId);
  if (!t) throw new Error(`no template ${templateId}`);
  const plan = G.sheetPlan(t);
  const refs = [];
  for (const p of pics) refs.push(await X.fitRef(fs.readFileSync(p), /\.png$/i.test(p) ? 'image/png' : 'image/jpeg'));
  const pack = { id: 'aw11-local-test', name: 'Amara', kind: 'character', identity: {} };
  const d = { template: t, rows: plan.rows.map((r) => r.join(',')), panelOrder: plan.panels.map((q) => q.id), model: 'google/gemini-3.1-flash-image', quality: 'standard', provider: 'openrouter', note: '' };
  // Keep the unrepaired picture too, for the before/after.
  const orig = O.orientSheet;
  let before = null;
  O.orientSheet = async (buf, rows, check) => { before = buf; return orig(buf, rows, check); };
  const t0 = Date.now();
  const made = await G.makeSheet(pack, d, refs, 1);
  fs.writeFileSync(path.join(out, `${tag}-before.png`), before || made.buf);
  fs.writeFileSync(path.join(out, `${tag}-after.png`), made.buf);
  const info = { tag, templateId, seconds: Math.round((Date.now() - t0) / 1000), usd: made.usd, orientation: made.orientation };
  fs.writeFileSync(path.join(out, `${tag}.json`), JSON.stringify(info, null, 2));
  fs.writeFileSync(path.join(out, `${tag}.prompt.txt`), made.prompt);
  console.log(JSON.stringify(info));
})().catch((e) => { console.error('FAILED', e.message, e.status || '', e.body ? String(e.body).slice(0, 300) : ''); process.exit(1); });
