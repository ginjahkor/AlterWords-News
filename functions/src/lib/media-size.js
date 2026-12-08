// The real width and height of an uploaded picture or video, read from the file's own bytes at upload time,
// so a post shows the right shape from the first look (Dec 8 build, small-issues #12). Returns
// { width, height } or null when the size cannot be read. Never throws: a file we cannot measure still uploads.
// MP4/MOV: the video track's tkhd box (rotation from its matrix: a phone video stored sideways with a 90 degree
// turn is reported upright). WebM: PixelWidth/PixelHeight. PNG, GIF, WebP and JPEG from their headers.

function ok(w, h) {
  return Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w < 100000 && h < 100000 ? { width: w, height: h } : null;
}

// ISO media: walk boxes, descend into moov/trak, keep the first tkhd with a non-zero size (the video track).
const CONTAINERS = new Set(['moov', 'trak']);
function isoSize(buf, start = 0, end = buf.length, depth = 0) {
  let p = start;
  while (p + 8 <= end && depth < 6) {
    let size = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    let head = 8;
    if (size === 1) {
      if (p + 16 > end) return null;
      size = Number(buf.readBigUInt64BE(p + 8));
      head = 16;
    } else if (size === 0) size = end - p;
    if (size < head || p + size > end) size = end - p;
    if (CONTAINERS.has(type)) {
      const got = isoSize(buf, p + head, p + size, depth + 1);
      if (got) return got;
    } else if (type === 'tkhd') {
      const b = p + head;
      const v1 = buf[b] === 1;
      const m = b + (v1 ? 52 : 40); // matrix start
      const wOff = m + 36;
      if (wOff + 8 <= p + size) {
        const w = Math.round(buf.readUInt32BE(wOff) / 65536);
        const h = Math.round(buf.readUInt32BE(wOff + 4) / 65536);
        if (w > 0 && h > 0) {
          const a = buf.readInt32BE(m);
          const bm = buf.readInt32BE(m + 4);
          const turned = a === 0 && bm !== 0; // 90 or 270 degrees
          return turned ? ok(h, w) : ok(w, h);
        }
      }
    }
    p += size;
  }
  return null;
}

// WebM/Matroska: find the PixelWidth (0xB0) and PixelHeight (0xBA) elements by a light scan of the first 256 KB.
function ebmlUint(buf, p) {
  const first = buf[p];
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || p + len > buf.length) return null;
  let n = first & (0xff >> len);
  for (let i = 1; i < len; i++) n = n * 256 + buf[p + i];
  return { n, len };
}
function webmSize(buf) {
  const lim = Math.min(buf.length, 256 * 1024);
  let w = 0;
  let h = 0;
  for (let p = 0; p < lim - 3 && !(w && h); p++) {
    const id = buf[p];
    if (id !== 0xb0 && id !== 0xba) continue;
    const sz = ebmlUint(buf, p + 1);
    if (!sz || sz.n < 1 || sz.n > 4) continue;
    let v = 0;
    for (let i = 0; i < sz.n; i++) v = v * 256 + buf[p + 1 + sz.len + i];
    // Only accept inside a Video element (0xE0) seen shortly before.
    if (buf.lastIndexOf(0xe0, p) < Math.max(0, p - 64)) continue;
    if (id === 0xb0 && !w) w = v;
    if (id === 0xba && !h) h = v;
  }
  return ok(w, h);
}

function jpegSize(buf) {
  let p = 2;
  while (p + 9 < buf.length) {
    if (buf[p] !== 0xff) { p++; continue; }
    const marker = buf[p + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) { p += marker === 0xff ? 1 : 2; continue; }
    const len = buf.readUInt16BE(p + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return ok(buf.readUInt16BE(p + 7), buf.readUInt16BE(p + 5));
    }
    p += 2 + len;
  }
  return null;
}

function webpSize(buf) {
  const chunk = buf.toString('latin1', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) return ok(buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1);
  if (chunk === 'VP8 ' && buf.length >= 30) return ok(buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff);
  if (chunk === 'VP8L' && buf.length >= 25) {
    const b = buf.readUInt32LE(21);
    return ok((b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1);
  }
  return null;
}

function mediaSize(buf, type) {
  try {
    if (!Buffer.isBuffer(buf)) return null;
    switch (type) {
      case 'video/mp4':
      case 'video/quicktime': return isoSize(buf);
      case 'video/webm': return webmSize(buf);
      case 'image/png': return buf.length >= 24 ? ok(buf.readUInt32BE(16), buf.readUInt32BE(20)) : null;
      case 'image/gif': return buf.length >= 10 ? ok(buf.readUInt16LE(6), buf.readUInt16LE(8)) : null;
      case 'image/webp': return webpSize(buf);
      case 'image/jpeg': return jpegSize(buf);
      default: return null;
    }
  } catch (_) {
    return null;
  }
}

module.exports = { mediaSize };
