// Seeds the EMULATOR with three demo packs for the Packs preview. Never touches ginjah-x.
// Sign in on the preview with: demo@alterwords.test / alterwords-demo-1. Run seed-demo.mjs first.
// Run: node tests/preview/seed-packs.mjs   (emulators must be running; demo files in /home/sprite/packs-demo)

import { readFileSync } from 'node:fs';
import { AUTH, ownerApi } from '../helpers/owners.mjs';
import { FN } from '../skills/helpers.mjs';
import { SITE } from '../helpers/emulator.mjs';
import { EMAIL, PASSWORD } from './demo-account.mjs';

const DIR = process.env.AW_PACKS_DEMO_DIR || '/home/sprite/packs-demo';
const FX = new URL('../packs/fixtures/', import.meta.url);
const file = (n) => readFileSync(n.includes('/') ? n : `${DIR}/${n}`);
const fx = (n) => readFileSync(new URL(n, FX));

const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
});
const owner = await r.json();
if (!owner.idToken) throw new Error('Run seed-demo.mjs first: ' + JSON.stringify(owner));

const call = async (action, body) => {
  const out = await ownerApi(owner, action, body);
  if (out.status !== 200) throw new Error(`${action}: ${JSON.stringify(out.body)}`);
  return out.body;
};
async function up(packId, buf, name, q = {}, headers = {}) {
  const qs = new URLSearchParams({ packId, ...q });
  const res = await fetch(`${FN}/packsApi/upload?${qs}`, { method: 'POST', headers: { Authorization: `Bearer ${owner.idToken}`, Origin: SITE, 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), ...headers }, body: buf });
  const b = await res.json();
  if (res.status !== 200) throw new Error(`upload ${name}: ${JSON.stringify(b)}`);
  return b.item;
}
async function sheet(packId, itemId) {
  const s = await call('packSheetStart', { packId, sourceItemIds: [itemId], shots: ['front', 'three_quarter_left', 'side_left', 'back', 'three_quarter_right', 'headshot'] });
  return s.sheetId;
}

const existing = await call('packsMine', {});
for (const p of existing.packs || []) if (/^\[DEMO\]/.test(p.name)) await call('packDelete', { packId: p.packId, confirm: true });

// 1. Person-style character (made up).
const a = (await call('packCreate', { name: '[DEMO] Amara the courier', summary: 'A made-up courier character for a city delivery series. Picture, angle shots, voice line and a short clip.', kind: 'character', origin: 'made_up', tags: ['person-style', 'courier', 'city'], identity: { description: 'Young woman, short natural hair, teal bomber jacket over a white tee, small gold hoops.', traits: { hair: 'short natural', jacket: 'teal bomber', earrings: 'gold hoops' } } })).pack;
const af = await up(a.packId, file('amara-front.jpg'), 'amara-front.jpg', { label: 'Front, studio', tags: 'front,studio' });
await up(a.packId, fx('voice.wav'), 'amara-hello.wav', { set: 'voice', label: 'Hello line' });
await up(a.packId, fx('clip.mp4'), 'amara-walk.mp4', { label: 'Walk cycle (stand-in clip)' });
await call('packUpdate', { packId: a.packId, coverItemId: af.itemId });
const aSheet = await sheet(a.packId, af.itemId);
await call('packVisibility', { packId: a.packId, visibility: 'public' });

// 2. Robot.
const b = (await call('packCreate', { name: '[DEMO] Captain Bolt', summary: 'A friendly boxy robot with a teal visor. Kept private, shared with one key.', kind: 'character', origin: 'made_up', tags: ['robot', 'sci-fi'], identity: { description: 'Boxy steel robot, glowing teal visor, rounded shoulders.', traits: { visor: 'teal', build: 'boxy' } } })).pack;
const bf = await up(b.packId, file('bolt-front.jpg'), 'bolt-front.jpg', { label: 'Front, full body', tags: 'front' });
await call('packUpdate', { packId: b.packId, coverItemId: bf.itemId });
const bSheet = await sheet(b.packId, bf.itemId);
const key = await call('packShareCreate', { packId: b.packId, label: 'Studio partner' });

// 3. 3D.
const m3 = { format: 'glb', meshes: 9, triangles: 0, summary: 'Low-poly Captain Bolt: body, head, teal visor, two arms, two legs, antenna. Y-up, about 2.2 units tall.' };
const c = (await call('packCreate', { name: '[DEMO] Bolt 3D model', summary: 'A 3D model you can spin. Browser-made angle shots and a turntable come from it.', kind: 'character', origin: 'made_up', tags: ['3d', 'robot'], identity: { description: 'Low-poly 3D version of Captain Bolt.' } })).pack;
const glb = await up(c.packId, file('captain-bolt.glb'), 'captain-bolt.glb', { label: 'Captain Bolt GLB', tags: '3d,glb' }, { 'X-Model3d': encodeURIComponent(JSON.stringify(m3)) });
await call('packVisibility', { packId: c.packId, visibility: 'public' });

console.log(JSON.stringify({ amara: a.packId, amaraSheet: aSheet, bolt: b.packId, boltSheet: bSheet, boltKey: key.key, bolt3d: c.packId, glbItem: glb.itemId }, null, 1));
