// AW-11: the sheet orientation check and repair, with made-up check answers (no model, no emulator needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const O = require('../../functions/src/packs/orient.js');
const sharp = require('../../functions/node_modules/sharp');

const panels = [
  { id: 'front', label: 'Front', view: 'front' },
  { id: 'left', label: 'Left side', view: 'left' },
  { id: 'right', label: 'Right side', view: 'right' },
  { id: 'back', label: 'Back', view: 'back' },
];
const box = (i) => [i * 0.25, 0, (i + 1) * 0.25, 1];

test('a side view with nose and toes the wrong way is mirrored; the right ones are left alone', () => {
  const p = O.plan(panels, { panels: [
    { n: 1, nose: 'front', toes: 'front', box: box(0), problem: '' },
    { n: 2, nose: 'right', toes: 'right', box: box(1), exact: true, problem: '' },
    { n: 3, nose: 'right', toes: 'right', box: box(2), problem: '' },
    { n: 4, nose: 'away', toes: 'away', box: box(3), problem: '' },
  ] });
  assert.equal(p.checked, true);
  assert.deepEqual(p.mirror.map((m) => m.id), ['left']);
  assert.deepEqual(p.problems, []);
});

test('feet one way and face the other is a problem, not a mirror', () => {
  const p = O.plan(panels, { panels: [{ n: 1, nose: 'front', toes: 'front' }, { n: 2, nose: 'left', toes: 'right', box: box(1) }, { n: 3, nose: 'right', toes: 'right' }, { n: 4, nose: 'away', toes: 'away' }] });
  assert.equal(p.mirror.length, 0);
  assert.match(p.problems[0], /Left side: feet point right, face points left/);
});

test('a face in the back view and a reported problem are listed', () => {
  const p = O.plan(panels, { panels: [{ n: 1, nose: 'front', toes: 'front', problem: 'third arm' }, { n: 2, nose: 'left', toes: 'left' }, { n: 3, nose: 'right', toes: 'right' }, { n: 4, nose: 'front', toes: 'away' }] });
  assert.ok(p.problems.some((x) => /Front: third arm/.test(x)));
  assert.ok(p.problems.some((x) => /Back: the face shows in the back view/.test(x)));
});

test('no answer from the check changes nothing and says it was not checked', () => {
  const p = O.plan(panels, null);
  assert.equal(p.checked, false);
  assert.equal(p.mirror.length, 0);
});

test('mirrorPanels flips only the named panel', async () => {
  // 4 panels of 100x100 on grey, with light 2 px gutter lines between them. Panel 2 has a black block on its
  // left and a white block on its right. The check's box is off by 5% on purpose: the edges snap to the gutters.
  const W = 400, H = 100;
  const raw = Buffer.alloc(W * H * 3, 128);
  const put = (x, y, v) => raw.fill(v, (y * W + x) * 3, (y * W + x) * 3 + 3);
  for (let y = 0; y < H; y++) {
    for (const g of [99, 100, 199, 200, 299, 300]) put(g, y, 230);
    if (y > 20 && y < 80) { for (let x = 112; x < 132; x++) put(x, y, 0); for (let x = 168; x < 188; x++) put(x, y, 255); }
  }
  const buf = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  const out = await O.mirrorPanels(buf, [{ id: 'left', box: [0.235, 0, 0.51, 1] }]);
  const px = await sharp(out).removeAlpha().raw().toBuffer();
  const at = (x, y) => px[(y * W + x) * 3];
  assert.ok(at(120, 50) > 200, 'the white block moved to the left');
  assert.ok(at(180, 50) < 50, 'the black block moved to the right');
  assert.equal(at(99, 50), 230, 'left gutter line kept');
  assert.equal(at(200, 50), 230, 'right gutter line kept');
  assert.equal(at(50, 50), 128, 'panel 1 untouched');
  assert.equal(at(350, 50), 128, 'panel 4 untouched');
});

test('without exact panel edges a wrong side view is never mirrored, only reported', () => {
  const p = O.plan(panels, { panels: [{ n: 1, nose: 'front', toes: 'front' }, { n: 2, nose: 'right', toes: 'right', box: box(1) }, { n: 3, nose: 'right', toes: 'right' }, { n: 4, nose: 'away', toes: 'away' }] });
  assert.equal(p.mirror.length, 0);
  assert.match(p.problems[0], /Left side: faces the picture's right, should face left; Redo it/);
});
