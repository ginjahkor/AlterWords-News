// Dec 13: makes reference-shot sheets on the [DEMO] packs through the real owner API on the preview (stand-in
// pictures while PACKS_GEN_STANDIN is on, so no money). Amara: the default 3-panel face-first sheet, all kept
// (the pack then shows the joined sheet picture). Captain Bolt: the headless 3-panel sheet, left in review.
// Writes a seed file for the screen check with the new sheet ids. All of it is Packs test data that
// tools/packs-preview-cleanup.py deletes.
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2];
const IN = process.argv[3] || '/home/sprite/release-backup-20261212-packs-preview/packs-seed-live.json';
const OUT = process.argv[4] || '/home/sprite/release-backup-20261213-packs-preview/packs-seed-live.json';
const S = JSON.parse(fs.readFileSync(IN, 'utf8'));
const DEBUG = fs.readFileSync('/home/sprite/release-backup-20261212-packs-preview/appcheck-debug-token.secret', 'utf8').trim();

const browser = await pw.chromium.launch();
const ctx = await browser.newContext();
await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, DEBUG);
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text().slice(0, 200)); });
await page.goto(SITE + '/packs', { waitUntil: 'load' });
const out = await page.evaluate(async ({ EMAIL, PASSWORD, S }) => {
  const OF = await import('/js/owner/owner-firebase.js?v=3');
  const A = await import('/js/packs/packs-api.js?v=2');
  const { signInWithEmailAndPassword } = await import('https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js');
  await signInWithEmailAndPassword(await OF.getOwnerAuth(), EMAIL, PASSWORD);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const firstImage = async (packId) => ((await A.act('packGet', { packId })).items || []).find((i) => i.set === 'images');
  const settle = async (packId, sheetId) => {
    for (let n = 0; n < 90; n += 1) {
      const sh = await A.act('packSheetGet', { packId, sheetId });
      if (sh.shots && sh.shots.every((x) => !['waiting', 'queued', 'running'].includes(x.status))) return sh;
      await wait(2000);
    }
    return A.act('packSheetGet', { packId, sheetId });
  };
  const res = {};
  const am = await firstImage(S.amara);
  const a = await A.act('packSheetStart', { packId: S.amara, sourceItemIds: am ? [am.itemId] : [], templateIds: ['video_ref_3_face_first'] });
  if (!a.ok) return { ok: false, step: 'amara start', a };
  const ash = await settle(S.amara, a.sheets[0].sheetId);
  res.amaraSheet = a.sheets[0].sheetId;
  res.amaraShots = ash.shots.map((x) => `${x.shot}:${x.status}`);
  res.amaraKeep = await A.act('packSheetKeepAll', { packId: S.amara, sheetId: res.amaraSheet });
  const bo = await firstImage(S.bolt);
  const b = await A.act('packSheetStart', { packId: S.bolt, sourceItemIds: bo ? [bo.itemId] : [], templateIds: ['video_ref_3_headless'] });
  if (!b.ok) return { ok: false, step: 'bolt start', b, res };
  const bsh = await settle(S.bolt, b.sheets[0].sheetId);
  res.boltSheet = b.sheets[0].sheetId;
  res.boltShots = bsh.shots.map((x) => `${x.shot}:${x.status}`);
  return { ok: true, ...res };
}, { EMAIL, PASSWORD, S });
await browser.close();
console.log(JSON.stringify(out, null, 1));
if (!out.ok) process.exit(1);
fs.writeFileSync(OUT, JSON.stringify({ ...S, amaraSheet: out.amaraSheet, boltSheet: out.boltSheet, amaraSheetOld: S.amaraSheet, boltSheetOld: S.boltSheet }, null, 1));
