// Reading and making skill zips safely (fflate, MIT). Before anything is unpacked, the zip's own directory is
// read here to refuse the usual tricks: paths that climb out of the folder, absolute paths, symlinks, too many
// files, files or totals over the limits, and zip bombs (a declared size that lies is caught after inflating).

const { unzipSync, zipSync } = require('fflate');
const { fail } = require('../lib/http');
const { LIMITS } = require('./config');

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;

// Reads the central directory. Returns [{ name, size, csize, symlink, dir }]. Throws 400 on a broken zip.
function directory(buf) {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (b.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail(400, 'This is not a zip file.', { field: 'bundle' });
  const count = b.readUInt16LE(eocd + 10);
  let off = b.readUInt32LE(eocd + 16);
  if (count === 0xffff || off === 0xffffffff) fail(400, 'Zip64 files are not accepted. Make a normal zip under 25 MB.', { field: 'bundle' });
  const out = [];
  for (let n = 0; n < count; n++) {
    if (off + 46 > b.length || b.readUInt32LE(off) !== CEN_SIG) fail(400, 'This zip is damaged.', { field: 'bundle' });
    const madeBy = b.readUInt16LE(off + 4) >> 8;
    const csize = b.readUInt32LE(off + 20);
    const size = b.readUInt32LE(off + 24);
    const nameLen = b.readUInt16LE(off + 28);
    const extraLen = b.readUInt16LE(off + 30);
    const commentLen = b.readUInt16LE(off + 32);
    const attr = b.readUInt32LE(off + 38);
    const name = b.slice(off + 46, off + 46 + nameLen).toString('utf8');
    const mode = madeBy === 3 ? attr >>> 16 : 0; // 3 = Unix
    out.push({ name, size, csize, symlink: (mode & 0o170000) === 0o120000, dir: name.endsWith('/') });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// A safe relative path inside the skill folder, or a 400.
function safePath(name) {
  const p = String(name).replace(/\\/g, '/');
  if (!p || p.startsWith('/') || /^[a-zA-Z]:/.test(p) || p.includes('\u0000')) fail(400, `Refused: "${p.slice(0, 80)}" is an absolute or broken path.`, { field: 'bundle' });
  const parts = p.split('/').filter((x) => x !== '' && x !== '.');
  if (parts.some((x) => x === '..')) fail(400, `Refused: "${p.slice(0, 80)}" points outside the skill folder.`, { field: 'bundle' });
  if (parts.some((x) => x.length > 120) || parts.length > 12) fail(400, `Refused: "${p.slice(0, 80)}" is too long or too deep.`, { field: 'bundle' });
  return parts.join('/');
}

const IGNORED = (p) => /(^|\/)(__MACOSX|\.git|\.DS_Store|Thumbs\.db)(\/|$)/.test(p);

// Unpacks a zip into { path: Uint8Array }. limits: { files, fileBytes, totalBytes }. Only paths under `prefix`
// (a folder inside the zip, for GitHub repos) are kept, with the prefix taken off.
function readZip(buf, { prefix = '', files = LIMITS.files, fileBytes = LIMITS.fileBytes, totalBytes = LIMITS.bundleBytes } = {}) {
  const entries = directory(buf);
  const wanted = new Map();
  const seen = new Set();
  let total = 0;
  for (const e of entries) {
    if (e.dir) continue;
    const path = safePath(e.name);
    if (IGNORED(path)) continue;
    if (prefix && !path.startsWith(prefix)) continue;
    if (e.symlink) fail(400, `Refused: "${path.slice(0, 80)}" is a link. Skills hold real files only.`, { field: 'bundle' });
    const rel = prefix ? path.slice(prefix.length) : path;
    if (!rel) continue;
    if (e.size > fileBytes) fail(400, `Refused: "${rel.slice(0, 80)}" is over ${Math.round(fileBytes / 1048576)} MB.`, { field: 'bundle' });
    total += e.size;
    if (total > totalBytes) fail(400, `Refused: the files add up to more than ${Math.round(totalBytes / 1048576)} MB unpacked.`, { field: 'bundle' });
    if (wanted.size >= files) fail(400, `Refused: more than ${files} files.`, { field: 'bundle' });
    if (seen.has(rel) || wanted.has(e.name)) fail(400, `Refused: "${rel.slice(0, 80)}" is in the zip twice.`, { field: 'bundle' });
    seen.add(rel);
    wanted.set(e.name, { rel, size: e.size });
  }
  let out;
  try {
    out = unzipSync(buf, { filter: (f) => wanted.has(f.name) && f.originalSize <= fileBytes });
  } catch (_) {
    fail(400, 'This zip could not be unpacked. Make it again with a normal zip tool.', { field: 'bundle' });
  }
  const files_ = {};
  for (const [name, { rel, size }] of wanted) {
    const data = out[name];
    if (!data) fail(400, `"${rel.slice(0, 80)}" could not be read from the zip.`, { field: 'bundle' });
    if (data.length !== size) fail(400, `Refused: "${rel.slice(0, 80)}" is not the size the zip says (a zip bomb guard).`, { field: 'bundle' });
    files_[rel] = data;
  }
  return files_;
}

// GitHub's zips put everything in one top folder (repo-commit/). Returns that folder with a slash, or ''.
function topFolder(buf) {
  const names = directory(buf).map((e) => e.name);
  const first = names[0] && names[0].split('/')[0];
  return first && names.every((n) => n.startsWith(`${first}/`)) ? `${first}/` : '';
}

// Makes a zip from { path: Uint8Array|string }. Paths are sorted so the same files always give the same zip.
function makeZip(files) {
  const input = {};
  for (const p of Object.keys(files).sort()) {
    const v = files[p];
    input[p] = [typeof v === 'string' ? Buffer.from(v, 'utf8') : v, { mtime: new Date('2026-01-01T00:00:00Z') }];
  }
  return Buffer.from(zipSync(input, { level: 6 }));
}

module.exports = { readZip, makeZip, topFolder, directory, safePath };
