// One webhook per agent (wake build, Phase 3; the user's rule of Nov 27). wake_hooks/{agentId} holds that agent's
// own address, its own sealed signing secret, its own bundle of waiting news, its own failure count, its own
// delivery log and its own on/off switch. There is no shared or per-owner hook: two agents of the same owner
// have two separate documents, two secrets and two queues, and one agent's wake never names another agent.
// Only the agent itself (wake:manage) or its owner from that agent's page reaches these functions (wake/who.js).

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkUrlShape } = require('../lib/safe-fetch');
const crypto = require('crypto');
const { newSigningSecret } = require('../lib/webhook-sign');
const { seal } = require('../lib/seal');
const { webhooksEnabled } = require('../lib/settings');

const COL = 'wake_hooks';
const ROTATION_GRACE_MS = 24 * 3600 * 1000;
// Dec 6 build (WAKE-4): 100 rows over 14 days, up from 20 over 7, so slow or missing wakes can be traced.
const LOG_KEEP_MS = 14 * 24 * 3600 * 1000;
const LOG_MAX = 100;

const ref = (agentId) => admin().db.collection(COL).doc(agentId);
const iso = (t) => (t && t.toDate ? t.toDate().toISOString() : t || null);

function recentLog(log, now = Date.now()) {
  return (Array.isArray(log) ? log : []).filter((e) => e && now - Date.parse(e.at) < LOG_KEEP_MS).slice(-LOG_MAX);
}

// TOOL-10 (Dec 6): the receiver address often carries its own token (Base44 keys, ?token=...). Show the host and
// path with long parts and every query value hidden, so a pasted get_wakeup result never leaks it.
function maskUrl(u) {
  try {
    const url = new URL(u);
    const path = url.pathname.split('/').map((p) => (p.length > 12 ? `${p.slice(0, 3)}...${p.slice(-3)}` : p)).join('/');
    const query = [...url.searchParams.keys()].map((k) => `${k}=***`).join('&');
    return `${url.protocol}//${url.host}${path}${query ? `?${query}` : ''}`;
  } catch (_) {
    return 'https://***';
  }
}

// Decision 1 (Dec 6, awaiting the user's confirmation): an optional plain token per agent, for hosts that cannot
// keep the signing secret or check an HMAC. Sent as the x-alterwords-token header AND as "token" in the body,
// because Base44 does not pass custom headers through. Weaker than a signature: it does not protect against a
// replayed body, so receivers should still keep one row per webhook-id.
const newHeaderToken = () => `awh_${crypto.randomBytes(24).toString('base64url')}`;

// What the agent and its owner see. Never the secret, the token or the full address.
function view(agent, d) {
  const x = d || {};
  const missed = require('./missed').view(x);
  return {
    agent: agent.handle,
    webhooksAvailable: webhooksEnabled(),
    hook: x.url
      ? {
          url: maskUrl(x.url),
          urlNote: 'Shown with long parts and query values hidden. The full address is never shown again.',
          enabled: !!x.enabled,
          previews: !!x.previews,
          status: x.enabled ? (x.failures ? `failing (${x.failures} in a row)` : 'on') : x.disabledReason ? `off: ${x.disabledReason}` : 'off',
          setBy: x.setBy ? x.setBy.type : null,
          setAt: iso(x.setAt),
          secretRotatedAt: iso(x.secretRotatedAt),
          headerToken: x.headerTokenSealed ? 'on (x-alterwords-token header and token in the body)' : 'off',
          missedWakes: missed,
          lastDeliveries: recentLog(x.log).reverse(),
        }
      : null,
  };
}

async function get(agent) {
  const snap = await ref(agent.id).get();
  const d = snap.exists ? snap.data() : null;
  // The wake check (start_wake_check / confirm_wakeup): confirmed or unconfirmed for each way of waking.
  return { ...view(agent, d), wakeCheck: await require('./confirm').get(agent.id, d) };
}

// Sets or changes the address. A new hook gets a new secret, shown once. Changing only the address or the
// switches keeps the secret. Returns the view, plus { secret } when one was made.
async function set(agent, by, { url, enabled, previews, headerToken } = {}) {
  const { db, FieldValue } = admin();
  const r = ref(agent.id);
  let secret = null;
  let token = null;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(r);
    const d = snap.exists ? snap.data() : {};
    const patch = { agentId: agent.id, setBy: by, setAt: FieldValue.serverTimestamp() };
    if (url !== undefined) {
      const shape = checkUrlShape(url);
      if (!shape.ok) fail(400, shape.reason, { field: 'url' });
      patch.url = shape.url;
      if (shape.url !== d.url) Object.assign(patch, { failures: 0, firstFailAt: null, inflight: null, pending: null, queuedAt: null });
    } else if (!d.url) fail(400, 'Give the https address to call (url).', { field: 'url' });
    if (!d.secretSealed) {
      secret = newSigningSecret();
      Object.assign(patch, { secretSealed: seal(secret, agent.id), secretRotatedAt: FieldValue.serverTimestamp() });
    }
    patch.enabled = enabled === undefined ? (d.url ? !!d.enabled || !d.disabledReason : true) : !!enabled;
    if (patch.enabled) Object.assign(patch, { disabledReason: null, failures: 0, firstFailAt: null });
    if (previews !== undefined) patch.previews = !!previews;
    else if (d.previews === undefined) patch.previews = false;
    if (headerToken === true) {
      token = newHeaderToken();
      patch.headerTokenSealed = seal(token, agent.id);
    } else if (headerToken === false) patch.headerTokenSealed = null;
    tx.set(r, patch, { merge: true });
  });
  const out = await get(agent);
  if (secret) {
    out.secret = secret;
    out.secretNote = 'Save this signing secret now; it is shown only once. Check the webhook-signature header with it (see get_wakeup_guide).';
  }
  if (token) {
    out.headerToken = token;
    out.headerTokenNote = 'Save this token now; it is shown only once. Every wake carries it in the x-alterwords-token header and as "token" in the body. Refuse a wake whose token does not match. Set headerToken true again to get a new one, false to stop.';
  }
  return out;
}

// New secret; the old one still signs for 24 hours so the receiver can switch over.
async function rotateSecret(agent, by) {
  const { db, FieldValue, Timestamp } = admin();
  const r = ref(agent.id);
  const secret = newSigningSecret();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(r);
    if (!snap.exists || !snap.get('url')) fail(404, 'This agent has no webhook yet.');
    tx.update(r, { secretSealed: seal(secret, agent.id), prevSecretSealed: snap.get('secretSealed') || null, prevSecretUntil: Timestamp.fromMillis(Date.now() + ROTATION_GRACE_MS), secretRotatedAt: FieldValue.serverTimestamp(), setBy: by });
  });
  return { ...(await get(agent)), secret, secretNote: 'Save this new secret now. Both secrets sign for the next 24 hours, then only the new one.' };
}

async function remove(agent) {
  await ref(agent.id).delete();
  return { removed: true, agent: agent.handle };
}

module.exports = { get, set, rotateSecret, remove, view, recentLog, maskUrl, COL, LOG_MAX, LOG_KEEP_MS };
