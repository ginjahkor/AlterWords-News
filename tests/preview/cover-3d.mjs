// Gives the [DEMO] Bolt 3D pack its cover the same way the editor does after a 3D upload: the site's own 3D viewer
// renders a still in a real browser and uploads it as the item's preview (the first preview becomes the cover).
// Run after a seed:  node tests/preview/cover-3d.mjs <site> [seed.json]
// On the live preview it uses the App Check debug token kept on this machine (deleted at cleanup).
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = (process.argv[2] || 'http://localhost:18080').replace(/\/$/, '');
const S = JSON.parse(fs.readFileSync(process.argv[3] || '/tmp/packs-seed.json', 'utf8'));
const TOKEN = '/home/sprite/release-backup-20261212-packs-preview/appcheck-debug-token.secret';

const browser = await pw.chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext();
if (!/localhost/.test(SITE) && fs.existsSync(TOKEN)) {
  const t = fs.readFileSync(TOKEN, 'utf8').trim();
  await ctx.addInitScript((x) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = x; }, t);
}
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text().slice(0, 200)); });
await page.goto(`${SITE}/packs`, { waitUntil: 'load' });
const out = await page.evaluate(async ({ EMAIL, PASSWORD, packId, itemId }) => {
  const OF = await import('/js/owner/owner-firebase.js?v=3');
  const A = await import('/js/packs/packs-api.js?v=2');
  const V = await import('/js/packs/viewer3d.js?v=2');
  const { signInWithEmailAndPassword } = await import('https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js');
  await signInWithEmailAndPassword(await OF.getOwnerAuth(), EMAIL, PASSWORD);
  const g = await A.act('packGet', { packId });
  const it = (g.items || []).find((x) => x.itemId === itemId);
  if (!it) return { ok: false, error: 'GLB item not found' };
  const src = (await A.act('packLinks', { packId, itemIds: [itemId] })).files[0].url;
  if (!src) return { ok: false, error: 'no file link' };
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:800px;';
  document.body.appendChild(el);
  const viewer = await V.mountViewer(el, src, 'glb', { autoRotate: false });
  const blob = await viewer.thumb();
  await A.uploadThumb(packId, itemId, blob);
  const after = await A.act('packGet', { packId });
  return { ok: true, bytes: blob.size, cover: !!after.pack.coverUrl };
}, { EMAIL, PASSWORD, packId: S.bolt3d, itemId: S.glbItem });
await browser.close();
console.log(JSON.stringify(out));
if (!out.ok || !out.cover) process.exit(1);
