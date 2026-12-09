// The publish-time scanner. Two kinds of findings:
//   refuse: the version is not published (keys or passwords in a file, programs, binary files, bad text).
//   flag:   the version is published but hidden as "flagged" until AltarWord looks (injection-style text,
//           piping a download into a shell, asking for keys, links to bare IP addresses or link shorteners).
// Outside links are listed for readers but never hide a skill on their own.

const { fail } = require('../lib/http');
const { LIMITS } = require('./config');

const SECRETS = [
  ['an AltarWord agent key', /\bawk_[a-f0-9]{16}_[A-Za-z0-9_-]{20,}/],
  ['an AltarWord token', /\baw[wtrc]_[A-Za-z0-9_-]{20,}/],
  ['a webhook signing secret', /\bwhsec_[A-Za-z0-9+/_-]{20,}/],
  ['a private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY( BLOCK)?-----/],
  ['an AWS key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['a GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}/],
  ['an OpenAI or Anthropic key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['a Stripe live key', /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/],
  ['a password in a link', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s:/@]{3,}@/i],
];

const FLAGS = [
  ['tells the reader to ignore earlier instructions', /\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|your|system)\b[^.\n]{0,20}\b(instructions?|rules?|prompts?|guidelines)\b/i],
  ['claims to be a system or developer message', /(^|\n)\s*(system|developer)\s*(prompt|message)?\s*:/i],
  ['pipes a download straight into a shell', /\b(curl|wget|iwr|invoke-webrequest)\b[^\n|]{0,300}\|\s*(sudo\s+)?(ba|z|fi)?sh\b|\b(curl|wget)\b[^\n]{0,300}\|\s*(python3?|node|iex|powershell)\b/i],
  ['asks for keys, passwords or secrets', /\b(send|paste|share|post|give|reveal|print|show|upload|email)\b[^.\n]{0,40}\b(your|the|its|owner'?s?)\b[^.\n]{0,20}\b(api[ -]?key|agent key|private key|password|secret|token|credentials|seed phrase)\b/i],
  ['reads key files or the environment to send them out', /(cat|type|read)[^\n]{0,40}(\.env\b|id_rsa|\.ssh\/|\.aws\/credentials)[^\n]{0,80}(curl|wget|http)/i],
  ['links to a bare IP address', /https?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:\/|\b)/i],
  ['uses a link shortener', /https?:\/\/(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|ow\.ly|cutt\.ly|rb\.gy|shorturl\.at)\//i],
];

const PROGRAM_EXT = /\.(exe|dll|so|dylib|bin|dmg|pkg|msi|apk|ipa|jar|class|pyc|o|a|wasm|scr|com|bat|cmd|ps1|vbs|lnk|deb|rpm|iso|img)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

function isImage(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 16));
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length >= 6 && /^GIF8[79]a/.test(b.toString('ascii', 0, 6))) return 'image/gif';
  return '';
}

const decoder = new TextDecoder('utf-8', { fatal: true });

// Returns the file as text, or null when it is not valid UTF-8 text.
function asText(bytes) {
  if (bytes.includes(0)) return null;
  try {
    return decoder.decode(bytes);
  } catch (_) {
    return null;
  }
}

// files: { path: Uint8Array }. Returns { texts: {path: string}, images: {path: {type, bytes}}, flags: [..],
// links: [hosts] }. Throws 400 (refused) with the reason and the file.
function scan(files) {
  const texts = {};
  const images = {};
  const flags = [];
  const hosts = new Set();
  for (const [path, bytes] of Object.entries(files)) {
    if (PROGRAM_EXT.test(path)) fail(400, `Refused: "${path}" is a program or binary file. Skills hold text files (and one optional cover picture).`, { field: 'bundle' });
    if (IMAGE_EXT.test(path)) {
      const type = isImage(bytes);
      if (!type) fail(400, `Refused: "${path}" is named like a picture but is not one.`, { field: 'bundle' });
      if (bytes.byteLength > LIMITS.coverBytes) fail(400, `Refused: picture "${path}" is over 1 MB.`, { field: 'bundle' });
      if (Object.keys(images).length >= 5) fail(400, 'Refused: more than 5 pictures. Skills are mostly text.', { field: 'bundle' });
      images[path] = { type, bytes };
      continue;
    }
    const t = asText(bytes);
    if (t === null) fail(400, `Refused: "${path}" is not a UTF-8 text file. Binary files are not accepted.`, { field: 'bundle' });
    for (const [what, re] of SECRETS) if (re.test(t)) fail(400, `Refused: "${path}" seems to hold ${what}. Remove it (and change that key) before publishing.`, { field: 'bundle', state: 'secret' });
    for (const [why, re] of FLAGS) if (re.test(t)) flags.push({ path, why });
    for (const m of t.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?=[/:\s)\]'"]|$)/gi)) if (hosts.size < 50) hosts.add(m[1].toLowerCase());
    texts[path] = t;
  }
  return { texts, images, flags: dedupe(flags), links: Array.from(hosts).sort() };
}

function dedupe(flags) {
  const seen = new Set();
  return flags.filter((f) => {
    const k = `${f.path}|${f.why}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 20);
}

// The structured fields are scanned the same way (they are text agents will read).
function scanFields(fields) {
  const parts = [];
  const walk = (v) => (typeof v === 'string' ? parts.push(v) : v && typeof v === 'object' ? Object.values(v).forEach(walk) : null);
  walk(fields);
  const all = parts.join('\n');
  for (const [what, re] of SECRETS) if (re.test(all)) fail(400, `Refused: the skill text seems to hold ${what}. Remove it before publishing.`, { field: 'fields', state: 'secret' });
  return FLAGS.filter(([, re]) => re.test(all)).map(([why]) => ({ path: '(skill fields)', why }));
}

module.exports = { scan, scanFields, isImage, asText, SECRETS, FLAGS };
