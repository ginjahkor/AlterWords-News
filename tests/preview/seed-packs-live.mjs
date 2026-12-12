// Seeds the three demo packs on LIVE ginjah-x through the Packs preview channel, in a real browser
// (ownerApi needs App Check, so the seeding runs in the page with the site's own modules).
// Only the demo account (PACKS_PREVIEW_UIDS) can do this. Every pack name starts with [DEMO].
// Clean up with: node functions/scripts/packs-preview-cleanup.js --yes
// Run: node tests/preview/seed-packs-live.mjs https://ginjah-x--packs-preview-epy9qmnr.web.app
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2];
const OUT = process.argv[3] || '/home/sprite/release-backup-20261212-packs-preview/packs-seed-live.json';
const DIR = '/home/sprite/packs-demo';
const FX = '/home/sprite/alterwords-build/tests/packs/fixtures';
const b64 = (p) => fs.readFileSync(p).toString('base64');
const files = {
  amara: b64(`${DIR}/amara-front.jpg`), bolt: b64(`${DIR}/bolt-front.jpg`), glb: b64(`${DIR}/captain-bolt.glb`),
  voice: b64(`${FX}/voice.wav`), clip: b64(`${FX}/clip.mp4`),
};

const browser = await pw.chromium.launch();
const ctx = await browser.newContext();
// Headless browsers fail reCAPTCHA, so automation uses an App Check debug token registered for this preview
// (secret file on this machine only; deleted at cleanup). The site code itself is unchanged.
const DEBUG = fs.readFileSync('/home/sprite/release-backup-20261212-packs-preview/appcheck-debug-token.secret', 'utf8').trim();
await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, DEBUG);
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text().slice(0, 200)); });
await page.goto(SITE + '/packs', { waitUntil: 'load' });
const out = await page.evaluate(async ({ EMAIL, PASSWORD, files }) => {
  const OF = await import('/js/owner/owner-firebase.js?v=3');
  const A = await import('/js/packs/packs-api.js');
  const { signInWithEmailAndPassword } = await import('https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js');
  const auth = await OF.getOwnerAuth();
  const cred = await signInWithEmailAndPassword(auth, EMAIL, PASSWORD);
  const fileOf = (b, name, type) => new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], name, { type });
  const up = async (packId, f, opts) => (await A.uploadFile(packId, f, opts)).item;
  const existing = await A.act('packsMine', {});
  for (const p of existing.packs || []) if (/^\[DEMO\]/.test(p.name)) await A.act('packDelete', { packId: p.packId, confirm: true });
  const shots = ['front', 'three_quarter_left', 'side_left', 'back', 'three_quarter_right', 'headshot'];

  const a = (await A.act('packCreate', { name: '[DEMO] Amara the courier', summary: 'A made-up courier character for a city delivery series. Picture, angle shots, voice line and a short clip.', kind: 'character', origin: 'made_up', tags: ['person-style', 'courier', 'city'], identity: { description: 'Young woman, short natural hair, teal bomber jacket over a white tee, small gold hoops.', traits: { hair: 'short natural', jacket: 'teal bomber', earrings: 'gold hoops' } } })).pack;
  const af = await up(a.packId, fileOf(files.amara, 'amara-front.jpg', 'image/jpeg'), { label: 'Front, studio', tags: 'front,studio' });
  await up(a.packId, fileOf(files.voice, 'amara-hello.wav', 'audio/wav'), { set: 'voice', label: 'Hello line' });
  await up(a.packId, fileOf(files.clip, 'amara-walk.mp4', 'video/mp4'), { label: 'Walk cycle (stand-in clip)' });
  await A.act('packUpdate', { packId: a.packId, coverItemId: af.itemId });
  const aSheet = (await A.act('packSheetStart', { packId: a.packId, sourceItemIds: [af.itemId], shots })).sheetId;
  await A.act('packVisibility', { packId: a.packId, visibility: 'public' });

  const b = (await A.act('packCreate', { name: '[DEMO] Captain Bolt', summary: 'A friendly boxy robot with a teal visor. Kept private, shared with one key.', kind: 'character', origin: 'made_up', tags: ['robot', 'sci-fi'], identity: { description: 'Boxy steel robot, glowing teal visor, rounded shoulders.', traits: { visor: 'teal', build: 'boxy' } } })).pack;
  const bf = await up(b.packId, fileOf(files.bolt, 'bolt-front.jpg', 'image/jpeg'), { label: 'Front, full body', tags: 'front' });
  await A.act('packUpdate', { packId: b.packId, coverItemId: bf.itemId });
  const bSheet = (await A.act('packSheetStart', { packId: b.packId, sourceItemIds: [bf.itemId], shots })).sheetId;
  const key = await A.act('packShareCreate', { packId: b.packId, label: 'Studio partner' });

  const m3 = { format: 'glb', meshes: 9, triangles: 0, summary: 'Low-poly Captain Bolt: body, head, teal visor, two arms, two legs, antenna. Y-up, about 2.2 units tall.' };
  const c = (await A.act('packCreate', { name: '[DEMO] Bolt 3D model', summary: 'A 3D model you can spin. Browser-made angle shots and a turntable come from it.', kind: 'character', origin: 'made_up', tags: ['3d', 'robot'], identity: { description: 'Low-poly 3D version of Captain Bolt.' } })).pack;
  const glb = await up(c.packId, fileOf(files.glb, 'captain-bolt.glb', 'model/gltf-binary'), { label: 'Captain Bolt GLB', tags: '3d,glb', model3d: m3 });
  await A.act('packVisibility', { packId: c.packId, visibility: 'public' });
  return { uid: cred.user.uid, amara: a.packId, amaraSheet: aSheet, bolt: b.packId, boltSheet: bSheet, boltKey: key.key, boltShareId: key.shareId || (key.share && key.share.shareId) || null, bolt3d: c.packId, glbItem: glb.itemId };
}, { EMAIL, PASSWORD, files });
await browser.close();
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
fs.writeFileSync('/tmp/packs-seed.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
