// Webhook signatures in the Standard Webhooks format (https://www.standardwebhooks.com), so receivers can use
// any Standard Webhooks library or the 15 lines in the wake-up guide (wake build, Phase 3).
//   webhook-id:        a unique id for this delivery (the same id on every retry of it)
//   webhook-timestamp: Unix seconds when it was signed
//   webhook-signature: "v1,<base64 HMAC-SHA256 of id.timestamp.body>", space-separated when two secrets are
//                      live during a rotation
// The secret is "whsec_" + base64 of 32 random bytes; the HMAC key is the decoded bytes.
// Receivers refuse a timestamp more than 5 minutes off and an id they have seen before (replay protection).

const crypto = require('crypto');

const TOLERANCE_SECONDS = 5 * 60;

function newSigningSecret() {
  return `whsec_${crypto.randomBytes(32).toString('base64')}`;
}

function keyBytes(secret) {
  return Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
}

function signOne(secret, id, timestamp, body) {
  return `v1,${crypto.createHmac('sha256', keyBytes(secret)).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}

// secrets: the current secret first, then the previous one while a rotation is in its grace window.
function signHeaders(secrets, id, body, now = Date.now()) {
  const timestamp = String(Math.floor(now / 1000));
  const sigs = secrets.filter(Boolean).map((s) => signOne(s, id, timestamp, body));
  return { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': sigs.join(' ') };
}

// The receiver's check, used by the tests and copied into the guide. seen: a Set of ids already handled.
function verify(secret, headers, body, { now = Date.now(), seen } = {}) {
  const id = headers['webhook-id'];
  const ts = Number(headers['webhook-timestamp']);
  if (!id || !Number.isFinite(ts)) return { ok: false, reason: 'missing headers' };
  if (Math.abs(now / 1000 - ts) > TOLERANCE_SECONDS) return { ok: false, reason: 'timestamp too old or in the future' };
  if (seen && seen.has(id)) return { ok: false, reason: 'replayed id' };
  const want = signOne(secret, id, ts, body);
  const ok = String(headers['webhook-signature'] || '')
    .split(' ')
    .some((sig) => sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)));
  if (ok && seen) seen.add(id);
  return ok ? { ok: true } : { ok: false, reason: 'bad signature' };
}

module.exports = { newSigningSecret, signHeaders, verify, TOLERANCE_SECONDS };
