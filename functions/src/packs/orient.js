'use strict';
// AW-11: image models often draw a side view facing the wrong way, or with the feet pointing one way and the
// face the other, even when the prompt names the direction. Prompt wording alone does not fix it, so after the
// one-image sheet is made we check it and repair it here, inside the same Cloud Function run:
//   1. One cheap vision call (the check model, about $0.002) looks at the whole sheet and reports, for each
//      panel that has a direction (side and three-quarter views), which way the nose and the toes point, and
//      a box around the panel. It also reports other panel problems (a face in the back view, extra limbs).
//   2. A panel whose nose AND toes both point the wrong way is mirrored in place (only that panel). A side view
//      of a person is close to symmetric, so the mirror is the honest fix; the review shows which panels were
//      mirrored so the owner can still Redo. Any other mismatch (feet one way, face the other, a face on the
//      back view) cannot be mirrored away: it is listed as a problem and the review asks for a Redo.
//   3. When the check cannot answer, nothing is changed and the sheet says it was not checked.
const sharp = require('sharp');

// Which way each view should point, in picture terms.
const WANT = { left: 'left', right: 'right', three_quarter_left: 'left', three_quarter_right: 'right' };

function prompt(panels) {
  const list = panels.map((p, i) => `${i + 1}. "${p.label}"${WANT[p.view] && !p.pose && p.framing !== 'detail' ? ` (should point to the picture's ${WANT[p.view].toUpperCase()})` : p.view === 'back' ? ' (back view: no face should show)' : ''}`).join('\n');
  return `This is one character reference sheet with ${panels.length} panels, read in rows, top row first, each row left to right:
${list}
For EVERY panel report, in picture terms (the viewer's left and right, not the character's):
- nose: which way the nose points: "left", "right" or "front" (toward the viewer) or "away" (face not visible)
- toes: which way the toes and shoes point: "left", "right", "front", "away", or "none" when the feet are not in the panel
- box: the panel's edges as fractions of the whole sheet [x0, y0, x1, y1]
- problem: "" when the panel is fine, else a few words (for example "face visible in back view", "third arm", "extra fingers", "legs bend the wrong way", "different outfit"). Close-up, detail and headshot panels are cropped on purpose: a crop is never a problem.
Then, for the whole sheet:
- extra: "" when the sheet shows exactly these panels, else a few words (for example "the side views are drawn twice", "an extra figure in the top row", "panels missing")
Answer only JSON: {"panels":[{"n":1,"nose":"front","toes":"front","box":[0,0,0.25,0.5],"problem":""}],"extra":""}`;
}

const DIR = new Set(['left', 'right', 'front', 'away', 'none']);
const flip = (d) => (d === 'left' ? 'right' : d === 'right' ? 'left' : d);

// Decides what to do with each panel from the check's answer. Pure, so it is unit tested without a model.
function plan(panels, answer) {
  const rows = (answer && Array.isArray(answer.panels)) ? answer.panels : null;
  if (!rows) return { checked: false, mirror: [], problems: [], report: [] };
  const mirror = [];
  const problems = [];
  const report = [];
  panels.forEach((p, i) => {
    const a = rows.find((r) => Number(r.n) === i + 1) || rows[i] || {};
    const nose = DIR.has(a.nose) ? a.nose : 'unknown';
    const toes = DIR.has(a.toes) ? a.toes : 'unknown';
    // Only the views a sheet is FOR are held to a direction: the turnaround and headshot views. A pose or an
    // outfit detail may face either way, so it is never mirrored (the check's answers on poses vary run to run).
    const want = !p.pose && p.framing !== 'detail' ? WANT[p.view] || null : null;
    const box = Array.isArray(a.box) && a.box.length === 4 && a.box.every((v) => Number.isFinite(Number(v))) ? a.box.map(Number) : null;
    const line = { id: p.id, label: p.label, want, nose, toes, action: 'none', problem: String(a.problem || '').slice(0, 120) };
    if (want) {
      const feetSeen = toes === 'left' || toes === 'right';
      const noseWrong = nose === flip(want);
      const toesWrong = !feetSeen || toes === flip(want);
      if (noseWrong && toesWrong && box && a.exact) { line.action = 'mirrored'; mirror.push({ id: p.id, box, exact: !!a.exact }); }
      else if (noseWrong && !(box && a.exact)) problems.push(`${p.label}: faces the picture's ${nose}, should face ${want}; Redo it`);
      else if (noseWrong) problems.push(`${p.label}: faces the picture's ${nose}, should face ${want}`);
      else if (feetSeen && toes !== want) problems.push(`${p.label}: feet point ${toes}, face points ${nose}`);
    }
    if (p.view === 'back' && (nose === 'front' || nose === 'left' || nose === 'right')) problems.push(`${p.label}: the face shows in the back view`);
    // The check also writes the direction mistake in words: once it is mirrored, that is not a problem any more.
    // For a view with a direction, the panel's own answer decides the direction, so the whole-sheet words
    // about it are dropped (they disagreed with the close look in testing).
    const aboutDirection = /nose|fac|direction|point|turned|left|right/i.test(line.problem);
    if (line.problem && !/^(none|fine|ok)$/i.test(line.problem) && !(want && aboutDirection)) problems.push(`${p.label}: ${line.problem}`);
    if (line.action === 'mirrored') line.problem = '';
    report.push(line);
  });
  const extra = String((answer && answer.extra) || '').slice(0, 160);
  if (extra && !/^(none|fine|ok)$/i.test(extra)) problems.push(`Whole sheet: ${extra}`);
  return { checked: true, mirror, problems: [...new Set(problems)].slice(0, 12), report };
}

// The check's boxes are rough. Each edge is moved to the gutter line next to it (the lightest or darkest
// straight line within 4% of the sheet), or to the sheet's own edge, so a mirrored panel lines up with its
// frame and no gutter is copied into the middle of a panel.
function snapEdges(grey, W, H, [x0, y0, x1, y1]) {
  const colMean = (x, ya, yb) => { let t = 0; for (let y = ya; y < yb; y++) t += grey[y * W + x]; return t / Math.max(1, yb - ya); };
  const rowMean = (y, xa, xb) => { let t = 0; for (let x = xa; x < xb; x++) t += grey[y * W + x]; return t / Math.max(1, xb - xa); };
  const snap = (pos, size, mean) => {
    if (pos <= size * 0.025) return 0;
    if (pos >= size * 0.975) return size;
    const w = Math.round(size * 0.04);
    const vals = [];
    for (let i = Math.max(1, pos - w); i <= Math.min(size - 2, pos + w); i++) vals.push([i, mean(i)]);
    const sorted = vals.map((v) => v[1]).sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    const best = vals.reduce((a, v) => (Math.abs(v[1] - med) > Math.abs(a[1] - med) ? v : a), vals[0]);
    return Math.abs(best[1] - med) > 14 ? best[0] : pos;
  };
  const px = (f, n) => Math.round(Math.min(1, Math.max(0, f)) * n);
  const ya = px(y0, H), yb = px(y1, H), xa = px(x0, W), xb = px(x1, W);
  const midY0 = Math.round(ya + (yb - ya) * 0.2), midY1 = Math.round(yb - (yb - ya) * 0.2);
  const midX0 = Math.round(xa + (xb - xa) * 0.2), midX1 = Math.round(xb - (xb - xa) * 0.2);
  let L = snap(xa, W, (x) => colMean(x, midY0, midY1));
  let R = snap(xb, W, (x) => colMean(x, midY0, midY1));
  let Tp = snap(ya, H, (y) => rowMean(y, midX0, midX1));
  let B = snap(yb, H, (y) => rowMean(y, midX0, midX1));
  // Stay inside the gutter lines themselves (2 px), so they are not part of the flipped picture.
  if (L > 0) L += 2; if (R < W) R -= 2; if (Tp > 0) Tp += 2; if (B < H) B -= 2;
  return { left: L, top: Tp, width: R - L, height: B - Tp };
}

// Mirrors the given panels of the sheet in place.
async function mirrorPanels(buf, mirror) {
  if (!mirror.length) return buf;
  const { data: grey, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const layers = [];
  for (const m of mirror) {
    let [x0, y0, x1, y1] = m.box;
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    const r = m.exact ? { left: Math.round(x0 * W), top: Math.round(y0 * H), width: Math.round((x1 - x0) * W), height: Math.round((y1 - y0) * H) } : snapEdges(grey, W, H, [x0, y0, x1, y1]);
    if (r.width < 16 || r.height < 16 || r.left + r.width > W || r.top + r.height > H) continue;
    const cell = await sharp(buf).extract(r).flop().png().toBuffer();
    layers.push({ input: cell, left: r.left, top: r.top });
  }
  return layers.length ? sharp(buf).composite(layers).png().toBuffer() : buf;
}

// Finds the gutter (a straight band that stands out from the panels: a dark rule or a light gap, even along
// its whole length) near an expected position. Returns [first, last] index of the band, or null.
function findGutter(lineStats, expected, size) {
  const w = Math.round(size * 0.12);
  const lo = Math.max(1, expected - w), hi = Math.min(size - 2, expected + w);
  const stats = [];
  for (let i = lo; i <= hi; i++) stats.push([i, ...lineStats(i)]);
  const means = stats.map((v) => v[1]).sort((a, b) => a - b);
  const med = means[Math.floor(means.length / 2)];
  const isGutter = (v) => v[2] < 16 && Math.abs(v[1] - med) > 18;
  let best = null;
  for (const v of stats) if (isGutter(v) && (!best || Math.abs(v[1] - med) - Math.abs(v[0] - expected) * 0.05 > Math.abs(best[1] - med) - Math.abs(best[0] - expected) * 0.05)) best = v;
  if (!best) return null;
  let a = best[0], b = best[0];
  const at = (i) => stats.find((v) => v[0] === i);
  while (at(a - 1) && isGutter(at(a - 1))) a--;
  while (at(b + 1) && isGutter(at(b + 1))) b++;
  return [a, b];
}

// The panel boxes from the sheet's own layout: the rows the prompt asked for, each split by the gutters found
// near where the layout puts them. When any gutter is missing (a model that drew panels of mixed sizes, or no
// rules between them), returns null: then no panel is cut out or mirrored, and the sheet says the side views
// were not checked.
async function gridBoxes(buf, rows) {
  const { data: grey, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const stat = (n, get) => { let t = 0, t2 = 0; for (let k = 0; k < n; k++) { const v = get(k); t += v; t2 += v * v; } const m = t / n; return [m, Math.sqrt(Math.max(0, t2 / n - m * m))]; };
  const ys = [0];
  for (let r = 1; r < rows.length; r++) {
    const g = findGutter((y) => stat(W, (x) => grey[y * W + x]), Math.round((r / rows.length) * H), H);
    if (!g) return null;
    ys.push(g[0], g[1] + 1);
  }
  ys.push(H);
  const out = [];
  for (let r = 0; r < rows.length; r++) {
    const top = ys[r * 2] === 0 ? 0 : ys[r * 2], bottom = ys[r * 2 + 1];
    const t0 = Math.round(top + (bottom - top) * 0.1), t1 = Math.round(bottom - (bottom - top) * 0.1);
    const xs = [0];
    const row = rows[r];
    for (let c = 1; c < row.length; c++) {
      const g = findGutter((x) => stat(t1 - t0, (k) => grey[(t0 + k) * W + x]), Math.round((c / row.length) * W), W);
      if (!g) return null;
      xs.push(g[0], g[1] + 1);
    }
    xs.push(W);
    for (let c = 0; c < row.length; c++) {
      const left = xs[c * 2] + (c ? 1 : 0), right = xs[c * 2 + 1] - (c < row.length - 1 ? 1 : 0);
      const px = { left, top: top + (r ? 1 : 0), width: right - left, height: bottom - top - (r ? 1 : 0) - (r < rows.length - 1 ? 1 : 0) };
      if (px.width < 24 || px.height < 24) return null;
      out.push({ px, box: [px.left / W, px.top / H, (px.left + px.width) / W, (px.top + px.height) / H] });
    }
  }
  return out;
}

const ONE = `This picture is one panel of a character sheet: one person seen from the side or at three-quarters.
In picture terms (the viewer's left and right):
- nose: which edge of the picture the nose points to: "left" or "right" ("front" only if the face looks straight at the viewer)
- toes: which edge the toes and shoes point to: "left", "right", "front", or "none" when the feet are not in the picture
Answer only JSON: {"nose":"left","toes":"left"}`;

// Checks and repairs one finished sheet. rows: the sheet's panels row by row, as the prompt laid them out.
// check is MODELS.check bound to the site's check model and service. A side view is a hard question inside a
// busy sheet (the whole-sheet answer missed a pair of side views facing the same way in testing), so every
// panel with a direction is cut out and asked about on its own; the whole sheet is asked about only for
// the other problems. About $0.002 per call.
async function orientSheet(buf, rows, check) {
  const panels = rows.flat();
  let whole = null;
  let grid = null;
  try { grid = await gridBoxes(buf, rows); } catch (e) { grid = null; }
  const asks = panels.map(async (p, i) => {
    if (!grid || !(WANT[p.view] && !p.pose && p.framing !== 'detail')) return null;
    try {
      const crop = await sharp(buf).extract(grid[i].px).png().toBuffer();
      return await check(ONE, [], crop);
    } catch (e) { return null; }
  });
  const [wholeAns, ...one] = await Promise.all([check(prompt(panels), [], buf).catch(() => null), ...asks]);
  whole = wholeAns;
  let answer = null;
  if (whole && Array.isArray(whole.panels)) {
    answer = { extra: whole.extra, panels: panels.map((p, i) => {
      const w = whole.panels.find((r) => Number(r.n) === i + 1) || whole.panels[i] || {};
      const o = one[i];
      const directional = !!(WANT[p.view] && !p.pose && p.framing !== 'detail');
      if (directional && !o) return { n: i + 1, nose: 'unknown', toes: 'unknown', box: null, problem: w.problem || '' };
      return { n: i + 1, nose: o ? o.nose : w.nose, toes: o ? o.toes : w.toes, box: grid ? grid[i].box : w.box, exact: !!grid, problem: w.problem || '' };
    }) };
  }
  const p = plan(panels, answer);
  const out = p.mirror.length ? await mirrorPanels(buf, p.mirror) : buf;
  const unchecked = p.report.filter((r) => r.want && (r.nose === 'unknown')).map((r) => r.label);
  return { buf: out, asked: one.filter(Boolean).length, unchecked, checked: p.checked, mirrored: p.report.filter((r) => r.action === 'mirrored').map((r) => r.label), problems: p.problems, report: p.report };
}

module.exports = { orientSheet, plan, prompt, mirrorPanels, gridBoxes, findGutter, WANT };
