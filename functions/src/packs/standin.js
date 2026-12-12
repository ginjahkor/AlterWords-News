// Stand-in angle shots for the emulator and the test preview, when no image model key is set. Draws a plain
// figure in AltarWord's colours, turned to match the shot, with a striped corner that marks it as a stand-in.
// No image model is called and nothing costs money. Real releases use OpenRouter (OpenAI fallback) instead.
const zlib = require('zlib');

function crc32(buf) {
  let c;
  const table = crc32.t || (crc32.t = Array.from({ length: 256 }, (_, n) => {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  }));
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, px) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// AltarWord palette (from the site CSS): deep blue, soft blue, green and pink accents on a light grey.
const BG = hex('#eef1f6');
const BODY = hex('#2f3e9e');
const SKIN = hex('#c9d3ff');
const ACCENT = { green: hex('#22a06b'), pink: hex('#d6409f'), blue: hex('#3d6bff') };

// shot: front, three_quarter_left, side_left, back, three_quarter_right, headshot, full_body, expr_<name>
function draw(shot, seed = 0) {
  const W = 512;
  const H = 512;
  const px = Buffer.alloc(W * H * 3);
  const set = (x, y, c) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, BG);
  const ellipse = (cx, cy, rx, ry, c) => {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) set(x, y, c);
  };
  const rect = (x0, y0, x1, y1, c) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c);
  };
  const close = shot === 'headshot' || String(shot).startsWith('expr_');
  const turn = { front: 1, full_body: 1, three_quarter_left: 0.7, three_quarter_right: 0.7, side_left: 0.38, back: 1, headshot: 1 }[shot] ?? 1;
  const shift = { three_quarter_left: -26, side_left: -40, three_quarter_right: 26 }[shot] || 0;
  const back = shot === 'back';
  const cx = 256;
  if (close) {
    rect(cx - 150, 400, cx + 150, 512, BODY);
    ellipse(cx, 240, 120, 150, back ? BODY : SKIN);
    if (!back) {
      ellipse(cx - 42, 215, 14, 16, BODY);
      ellipse(cx + 42, 215, 14, 16, BODY);
      const ex = String(shot).replace('expr_', '');
      const mouthY = 300;
      for (let x = -40; x <= 40; x++) {
        const curve = ex === 'smile' || ex === 'laugh' ? Math.round((1 - (x / 40) ** 2) * 18) : ex === 'sad' || ex === 'angry' ? -Math.round((1 - (x / 40) ** 2) * 14) : 0;
        for (let t = 0; t < (ex === 'laugh' || ex === 'surprised' ? 10 : 5); t++) set(cx + x, mouthY + curve + t, BODY);
      }
    }
  } else {
    const bw = Math.round(90 * turn);
    rect(cx + shift - bw, 200, cx + shift + bw, 380, BODY);
    rect(cx + shift - Math.round(70 * turn), 380, cx + shift - 8, 490, BODY);
    rect(cx + shift + 8, 380, cx + shift + Math.round(70 * turn), 490, BODY);
    ellipse(cx + shift + (shot === 'side_left' ? -12 : 0), 140, Math.round(56 * Math.max(turn, 0.7)), 62, back ? BODY : SKIN);
    if (!back && turn > 0.5) {
      ellipse(cx + shift - 18 * turn - (shift ? 8 : 0), 132, 7, 8, BODY);
      ellipse(cx + shift + 18 * turn - (shift ? 8 : 0), 132, 7, 8, BODY);
    }
  }
  // Stand-in mark: green, pink and blue stripes in the top-left corner.
  const cols = [ACCENT.green, ACCENT.pink, ACCENT.blue];
  for (let y = 0; y < 70; y++) for (let x = 0; x < 70 - y; x++) set(x, y, cols[Math.floor((x + y + seed) / 12) % 3]);
  return png(W, H, px);
}

// Stand-in for one reference-shot panel: picks the closest old drawing for the panel's view and framing.
function drawPanel(panel, seed = 0) {
  const close = panel.framing === 'closeup' || panel.framing === 'headshot' || panel.framing === 'detail';
  if (close) {
    if (panel.view === 'back') return draw('back', seed);
    const ex = /smile|laugh|angry|sad|surprised/.exec(String(panel.expression || panel.id));
    return draw(ex ? `expr_${ex[0]}` : 'headshot', seed);
  }
  const map = { front: 'front', back: 'back', left: 'side_left', right: 'side_left', three_quarter_left: 'three_quarter_left', three_quarter_right: 'three_quarter_right' };
  return draw(map[panel.view] || 'front', seed);
}

module.exports = { draw, drawPanel, png };
