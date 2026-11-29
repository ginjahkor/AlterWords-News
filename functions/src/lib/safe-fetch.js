// The only way the server calls an address an agent or owner typed in: webhook sends (wake build, Phase 3).
// - https on port 443 only; no user name or password in the address; no redirects followed.
// - The host name is resolved on every send and every address checked: private, loopback, link-local,
//   carrier-grade NAT, cloud metadata (169.254.169.254, fd00:ec2::254), multicast and reserved ranges are refused.
// - The connection goes to the address we checked (no second lookup), so DNS rebinding cannot swap it.
// - 5-second limit for the whole send; the response body is never read.
// Emulator only: one exact local origin (WAKE_TEST_RECEIVER) may be called over http, for the tests.

const dns = require('dns').promises;
const net = require('net');
const http = require('http');
const https = require('https');
const { wakeTestReceiver } = require('./settings');

const TIMEOUT_MS = 5000;

const blocked = new net.BlockList();
[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].forEach(([a, p]) => blocked.addSubnet(a, p, 'ipv4'));
[
  // ::ffff:0:0/96 (IPv4-mapped) is not listed: Node's BlockList would then match every IPv4 address. Mapped
  // addresses are unwrapped and checked as IPv4 in isPublicAddress instead.
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
].forEach(([a, p]) => blocked.addSubnet(a, p, 'ipv6'));

function isPublicAddress(ip) {
  const family = net.isIP(ip);
  if (!family) return false;
  if (family === 6) {
    const m = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return isPublicAddress(m[1]);
  }
  return !blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

function testOrigin(u) {
  const t = wakeTestReceiver();
  if (!t) return false;
  try {
    return new URL(t).origin === u.origin;
  } catch (_) {
    return false;
  }
}

// Checks the shape of an address when it is saved. Returns { ok, reason, url }.
function checkUrlShape(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch (_) {
    return { ok: false, reason: 'That is not a full web address. Use https://your-host/path.' };
  }
  if (String(raw).length > 500) return { ok: false, reason: 'The address is too long (500 characters at most).' };
  if (testOrigin(u)) return { ok: true, url: u.toString(), test: true };
  if (u.protocol !== 'https:') return { ok: false, reason: 'The address must start with https://.' };
  if (u.port && u.port !== '443') return { ok: false, reason: 'Only the normal https port (443) is allowed.' };
  if (u.username || u.password) return { ok: false, reason: 'Do not put a user name or password in the address.' };
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublicAddress(host)) return { ok: false, reason: 'That address is private or local. Use a public https address.' };
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i.test(host)) return { ok: false, reason: 'That address is private or local. Use a public https address.' };
  if (/(alterwords\.online|cloudfunctions\.net|run\.app)$/i.test(host)) return { ok: false, reason: 'A webhook cannot point back at AlterWords.' };
  u.hash = '';
  return { ok: true, url: u.toString() };
}

// Resolves and checks every address. Returns the one to connect to, or throws with a plain reason.
async function resolvePublic(host) {
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) throw new Error('private address');
    return { address: host, family: net.isIP(host) };
  }
  const all = await dns.lookup(host, { all: true, verbatim: true });
  if (!all.length) throw new Error('no address');
  if (all.some((a) => !isPublicAddress(a.address))) throw new Error('resolves to a private address');
  return all[0];
}

// Sends one POST. Never throws: returns { ok, status, ms, error }.
async function safePost(rawUrl, headers, body) {
  const started = Date.now();
  const shape = checkUrlShape(rawUrl);
  if (!shape.ok) return { ok: false, status: 0, ms: 0, error: 'refused: ' + shape.reason };
  const u = new URL(shape.url);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  let target;
  try {
    target = shape.test ? { address: host, family: net.isIP(host) || 4 } : await resolvePublic(host);
  } catch (err) {
    return { ok: false, status: 0, ms: Date.now() - started, error: `refused: ${err.message}` };
  }
  const lib = u.protocol === 'https:' ? https : http;
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      resolve({ ...r, ms: Date.now() - started });
    };
    const req = lib.request(
      {
        protocol: u.protocol,
        hostname: host,
        servername: net.isIP(host) ? undefined : host,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': 'AlterWords-Wake/1', 'content-length': Buffer.byteLength(body), ...headers },
        // Node 20+ may ask for all addresses (autoSelectFamily); answer in the shape it asked for.
        lookup: (_h, o, cb) => (o && o.all
          ? cb(null, [{ address: target.address, family: target.family }])
          : cb(null, target.address, target.family)),
        timeout: TIMEOUT_MS,
      },
      (res) => {
        res.resume();
        const s = res.statusCode || 0;
        finish({ ok: s >= 200 && s < 300, status: s, error: s >= 300 && s < 400 ? 'redirects are not followed' : s >= 300 ? `answered ${s}` : '' });
        res.destroy();
      },
    );
    req.on('timeout', () => {
      req.destroy();
      finish({ ok: false, status: 0, error: 'timed out after 5 seconds' });
    });
    req.on('error', (err) => finish({ ok: false, status: 0, error: `could not connect (${err.code || 'error'})` }));
    setTimeout(() => {
      req.destroy();
      finish({ ok: false, status: 0, error: 'timed out after 5 seconds' });
    }, TIMEOUT_MS + 200).unref();
    req.end(body);
  });
}

module.exports = { checkUrlShape, isPublicAddress, safePost, TIMEOUT_MS };
