// =========================================
// The shape of a post's video or picture: width / height, read from the file itself.
// Pure helpers plus a small remembered list (by link), so a feed redraw draws the box in its real shape
// straight away instead of jumping. No page access at import time, so the tests can load it in Node.
// =========================================

const MIN = 0.3; // taller than about 1:3 is drawn as 1:3
const MAX = 3.5; // wider than about 3.5:1 is drawn as 3.5:1
const STORE_KEY = 'altarword-media-ratios';
const STORE_MAX = 200;
const known = new Map();
let loaded = false;

// width / height as a number, or null when either side is missing or not a positive number.
export function ratioFromSize(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return Math.min(MAX, Math.max(MIN, w / h));
}

// 'vertical', 'square' or 'horizontal' (within 5% of 1:1 is square).
export function shapeOf(ratio) {
  if (!ratio) return 'horizontal';
  if (ratio < 0.95) return 'vertical';
  if (ratio <= 1.05) return 'square';
  return 'horizontal';
}

// The ratio to reserve before the file has told us its size:
// 1. the size this browser already read for the same link, 2. a size the post itself gives (videoMeta width and
// height), 3. the player's own shape (YouTube Shorts, TikTok and Reels are 9:16), 4. the post's mediaType,
// 5. 16:9 for a video, 4:3 for a picture.
export function initialRatio({ src = '', meta = null, playerVertical = null, mediaType = '', kind = 'video' } = {}) {
  const remembered = rememberedRatio(src);
  if (remembered) return remembered;
  const fromMeta = meta ? ratioFromSize(meta.width, meta.height) : null;
  if (fromMeta) return fromMeta;
  if (playerVertical === true) return 9 / 16;
  if (mediaType === 'video-vertical') return 9 / 16;
  return kind === 'image' ? 4 / 3 : 16 / 9;
}

// The CSS custom properties that size a box: --media-ar for aspect-ratio and --media-arn for the width cap.
export function ratioStyle(ratio) {
  const r = ratioFromSize(ratio, 1) || 16 / 9;
  const n = Math.round(r * 10000) / 10000;
  return `--media-ar:${n};--media-arn:${n};`;
}

function loadStore() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
    const obj = raw ? JSON.parse(raw) : {};
    Object.keys(obj).slice(-STORE_MAX).forEach((k) => {
      const r = ratioFromSize(obj[k], 1);
      if (r) known.set(k, r);
    });
  } catch (_) {
    // Private mode or a broken entry: start with an empty list.
  }
}

export function rememberedRatio(src) {
  if (!src) return null;
  loadStore();
  return known.get(String(src)) || null;
}

export function rememberRatio(src, ratio) {
  const r = ratioFromSize(ratio, 1);
  if (!src || !r) return;
  loadStore();
  known.delete(String(src));
  known.set(String(src), r);
  while (known.size > STORE_MAX) known.delete(known.keys().next().value);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(known)));
  } catch (_) {
    // Storage full or blocked: the ratio is still used for this visit.
  }
}
