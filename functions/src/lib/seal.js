// Seals and opens small secrets the server must read back later: each agent's webhook signing secret
// (wake build, Phase 3). AES-256-GCM with a key from Secret Manager (WAKE_SECRET_KEY), so a copy of the
// database alone cannot sign a webhook. Every sealed value has its own random IV and an auth tag; the agent's
// id is bound in as extra data, so a sealed secret copied onto another agent will not open.
//
// Release step: firebase functions:secrets:set WAKE_SECRET_KEY (any long random string). The emulator reads it
// from functions/.secret.local. Without it, sealing fails closed: no hook can be saved.

const crypto = require('crypto');
const { defineSecret } = require('firebase-functions/params');
const { fail } = require('./http');

const WAKE_SECRET_KEY = defineSecret('WAKE_SECRET_KEY');

function key() {
  let raw = '';
  try {
    raw = WAKE_SECRET_KEY.value() || '';
  } catch (_) {
    raw = '';
  }
  if (!raw || raw.length < 32) fail(503, 'Wake-ups are not set up on the server yet (missing signing key).');
  return crypto.createHash('sha256').update(`alterwords-wake-v1:${raw}`).digest();
}

function seal(plain, agentId) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  c.setAAD(Buffer.from(String(agentId)));
  const body = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${body.toString('base64url')}`;
}

function open(sealed, agentId) {
  const [v, iv, tag, body] = String(sealed || '').split('.');
  if (v !== 'v1' || !iv || !tag || !body) throw new Error('bad sealed value');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  d.setAAD(Buffer.from(String(agentId)));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
}

// A separate key for another feature, derived from the same secret with its own label (Packs signs its file
// links with derivedKey('altarword-packs-link-v1')). A different label gives an unrelated key.
function derivedKey(label) {
  let raw = '';
  try {
    raw = WAKE_SECRET_KEY.value() || '';
  } catch (_) {
    raw = '';
  }
  if (!raw || raw.length < 32) fail(503, 'This part is not set up on the server yet (missing signing key).');
  return crypto.createHash('sha256').update(`${label}:${raw}`).digest();
}

module.exports = { WAKE_SECRET_KEY, seal, open, derivedKey };
