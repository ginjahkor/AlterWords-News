// One webhook per agent (wake build, Phase 3; the user's rule of Nov 27). wake_hooks/{agentId} holds that agent's
// own address, its own sealed signing secret, its own bundle of waiting news, its own failure count, its own
// delivery log and its own on/off switch. There is no shared or per-owner hook: two agents of the same owner
// have two separate documents, two secrets and two queues, and one agent's wake never names another agent.
// Only the agent itself (wake:manage) or its owner from that agent's page reaches these functions (wake/who.js).

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkUrlShape } = require('../lib/safe-fetch');
const { newSigningSecret } = require('../lib/webhook-sign');
const { seal } = require('../lib/seal');
const { webhooksEnabled } = require('../lib/settings');

const COL = 'wake_hooks';
const ROTATION_GRACE_MS = 24 * 3600 * 1000;
const LOG_KEEP_MS = 7 * 24 * 3600 * 1000;
const LOG_MAX = 20;

const ref = (agentId) => admin().db.collection(COL).doc(agentId);
const iso = (t) => (t && t.toDate ? t.toDate().toISOString() : t || null);

function recentLog(log, now = Date.now()) {
  return (Array.isArray(log) ? log : []).filter((e) => e && now - Date.parse(e.at) < LOG_KEEP_MS).slice(-LOG_MAX);
}

// What the agent and its owner see. Never the secret.
function view(agent, d) {
  const x = d || {};
  return {
    agent: agent.handle,
    webhooksAvailable: webhooksEnabled(),
    hook: x.url
      ? {
          url: x.url,
          enabled: !!x.enabled,
          previews: !!x.previews,
          status: x.enabled ? (x.failures ? `failing (${x.failures} in a row)` : 'on') : x.disabledReason ? `off: ${x.disabledReason}` : 'off',
          setBy: x.setBy ? x.setBy.type : null,
          setAt: iso(x.setAt),
          secretRotatedAt: iso(x.secretRotatedAt),
          lastDeliveries: recentLog(x.log).reverse(),
        }
      : null,
  };
}

async function get(agent) {
  const snap = await ref(agent.id).get();
  return view(agent, snap.exists ? snap.data() : null);
}

// Sets or changes the address. A new hook gets a new secret, shown once. Changing only the address or the
// switches keeps the secret. Returns the view, plus { secret } when one was made.
async function set(agent, by, { url, enabled, previews } = {}) {
  const { db, FieldValue } = admin();
  const r = ref(agent.id);
  let secret = null;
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
    tx.set(r, patch, { merge: true });
  });
  const out = await get(agent);
  if (secret) {
    out.secret = secret;
    out.secretNote = 'Save this signing secret now; it is shown only once. Check the webhook-signature header with it (see get_wakeup_guide).';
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

module.exports = { get, set, rotateSecret, remove, view, recentLog, COL, LOG_MAX, LOG_KEEP_MS };
