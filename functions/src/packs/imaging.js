// Picture work for reference shots, on the server with sharp: the headless crop at the chin line, the combined
// sheet image, and the colour swatches for the full character sheet. No text is drawn into any picture: video
// models read text in a reference as part of the subject, so labels live in the data and on the page instead.
'use strict';

const sharp = require('sharp');

const ASPECT = (a) => { const [w, h] = String(a || '2:3').split(':').map(Number); return w > 0 && h > 0 ? w / h : 2 / 3; };

// Cuts the head off a full-body picture: keeps everything below the chin line, plus a 1% margin so no chin
// shows. chinY is a fraction of the height (0 = top). Falls back to 0.2 when the check gave none.
async function cropNoHead(buf, chinY) {
  const img = sharp(buf);
  const { width, height } = await img.metadata();
  const y = Math.max(0.05, Math.min(0.5, Number.isFinite(chinY) ? chinY : 0.2)) + 0.01;
  const top = Math.round(height * y);
  return sharp(buf).extract({ left: 0, top, width, height: height - top }).png().toBuffer();
}

async function size(buf) {
  const m = await sharp(buf).metadata();
  return { width: m.width, height: m.height };
}

// Rows of panel ids from the template's grid: '3x1' (cols x rows), '4+3' (row lengths), 'sections' (one row
// per section, wrapped at 8).
function rowsFor(grid, ids, sectionOf) {
  const g = String(grid || '');
  if (g === 'sections') {
    const rows = [];
    const bySec = new Map();
    for (const id of ids) {
      const s = sectionOf(id) || 'Other';
      if (!bySec.has(s)) bySec.set(s, []);
      bySec.get(s).push(id);
    }
    for (const list of bySec.values()) for (let i = 0; i < list.length; i += 8) rows.push(list.slice(i, i + 8));
    return rows;
  }
  if (/^\d+(\+\d+)+$/.test(g)) {
    const lens = g.split('+').map(Number);
    const rows = [];
    let i = 0;
    for (const n of lens) { if (i < ids.length) rows.push(ids.slice(i, i + n)); i += n; }
    if (i < ids.length) rows.push(ids.slice(i));
    return rows;
  }
  const m = /^(\d+)x(\d+)$/.exec(g);
  const cols = m ? Math.max(1, Number(m[1])) : ids.length;
  const rows = [];
  for (let i = 0; i < ids.length; i += cols) rows.push(ids.slice(i, i + cols));
  return rows;
}

const hexOf = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;

// Up to 6 main colours of a picture, leaving out the grey backdrop. Simple binning, good enough for swatches.
async function palette(buf, background = '#8a8a8a', n = 6) {
  const { data, info } = await sharp(buf).resize(64, 64, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const bg = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const bins = new Map();
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const grey = Math.abs(r - g) < 10 && Math.abs(g - b) < 10;
    if (grey && Math.abs(r - bg[0]) < 40) continue;
    const k = `${r >> 5},${g >> 5},${b >> 5}`;
    const e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 };
    e.n += 1; e.r += r; e.g += g; e.b += b;
    bins.set(k, e);
  }
  return [...bins.values()].sort((a, b) => b.n - a.n).slice(0, n).map((e) => hexOf(Math.round(e.r / e.n), Math.round(e.g / e.n), Math.round(e.b / e.n)));
}

// Builds one sheet picture from the kept panels. panels: [{ id, buf, section }] in display order.
// Each tile is the template's panel aspect at 640 px high; tiles are centred in their row; the background is
// the template's grey. With swatches, a strip of colour blocks goes along the bottom.
async function composeSheet({ panels, grid, background = '#8a8a8a', panelAspect = '2:3', swatches = [] }) {
  const H = 640;
  const W = Math.round(H * ASPECT(panelAspect));
  const GAP = 24;
  const ids = panels.map((q) => q.id);
  const byId = new Map(panels.map((q) => [q.id, q]));
  const rows = rowsFor(grid, ids, (id) => byId.get(id).section);
  const maxCols = Math.max(...rows.map((r) => r.length));
  const sheetW = GAP + maxCols * (W + GAP);
  const swH = swatches.length ? 120 : 0;
  const sheetH = GAP + rows.length * (H + GAP) + (swH ? swH + GAP : 0);
  const comps = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const x0 = Math.round((sheetW - (row.length * (W + GAP) - GAP)) / 2);
    for (let c = 0; c < row.length; c++) {
      const tile = await sharp(byId.get(row[c]).buf).resize(W, H, { fit: 'contain', background }).png().toBuffer();
      comps.push({ input: tile, left: x0 + c * (W + GAP), top: GAP + r * (H + GAP) });
    }
  }
  if (swH) {
    const sw = Math.min(160, Math.floor((sheetW - GAP * (swatches.length + 1)) / swatches.length));
    const x0 = Math.round((sheetW - (swatches.length * (sw + GAP) - GAP)) / 2);
    swatches.forEach((hex, i) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sw}" height="${swH}"><rect width="${sw}" height="${swH}" rx="12" fill="${hex}"/></svg>`;
      comps.push({ input: Buffer.from(svg), left: x0 + i * (sw + GAP), top: sheetH - GAP - swH });
    });
  }
  return sharp({ create: { width: sheetW, height: sheetH, channels: 3, background } }).composite(comps).png({ compressionLevel: 9 }).toBuffer();
}

// A reference picture for the model (Dec 25): up to `max` px on its long side, as JPEG, so several pictures stay a small call.
// Small pictures pass through unchanged; a picture sharp cannot read is sent as it is.
async function fitRef(buf, mime, max = 1536) {
  try {
    const m = await sharp(buf).metadata();
    if (Math.max(m.width || 0, m.height || 0) <= max && buf.length < 4 * 1048576) return { buf, mime };
    const out = await sharp(buf).rotate().resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    return { buf: out, mime: 'image/jpeg' };
  } catch (_) { return { buf, mime }; }
}

module.exports = { cropNoHead, composeSheet, palette, size, rowsFor, fitRef };
