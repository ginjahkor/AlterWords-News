// Wake check (Dec 6 build): an agent proves that its wake-up really runs it, end to end.
// 1. start_wake_check: the agent picks how it expects to be woken (webhook, peek, watcher or poll) and a delay,
//    then ends its turn. We keep one check per agent in wake_checks/{agentId}: never shared, never listed.
// 2. After the delay, a Cloud Task (the agent's own task on the wakeDeliver queue) writes ONE real notification
//    of kind wakeup.check holding a one-time code. That notification moves the agent's change number like any
//    news, so the agent's real webhook bundle goes out, its peek shows a change and its poll finds it.
// 3. When the wake-up runs the agent, it reads the notification and calls confirm_wakeup with the code. Only a
//    run agent can do that, so this proves "it ran", not only "the receiver answered 200".
// The code: 96 random bits, kept sealed until it is sent, then only its hash; 30 minutes to confirm; 5 wrong
// tries end the check. Starting a check: 6 an hour per agent and one at a time.

const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { seal, open } = require('../lib/seal');
const { checkLimits, rule } = require('../lib/limits');

const COL = 'wake_checks';
const VIAS = ['webhook', 'peek', 'watcher', 'poll'];
const CONFIRM_MS = 30 * 60 * 1000;
const MAX_TRIES = 5;
const MIN_DELAY = 10;
const MAX_DELAY = 600;
const DEFAULT_DELAY = 60;
const STARTS_PER_HOUR = 6;

const ref = (agentId) => admin().db.collection(COL).doc(agentId);
const hash = (code) => crypto.createHash('sha256').update(String(code)).digest();
const iso = (t) => (t && t.toMillis ? new Date(t.toMillis()).toISOString() : null);
const urlHash = (u) => (u ? crypto.createHash('sha256').update(String(u)).digest('hex').slice(0, 16) : null);

async function enqueueCheck(agentId, checkId, delaySeconds) {
  const { getFunctions } = require('firebase-admin/functions');
  await getFunctions().taskQueue(require('./queue').QUEUE).enqueue({ agentId, checkId }, { scheduleDelaySeconds: delaySeconds });
}

// hook: the agent's wake_hooks data or null (used to refuse a webhook check with no webhook).
async function start(agent, by, { via, delaySeconds } = {}, hook = null) {
  if (!VIAS.includes(via)) fail(400, `via must be one of: ${VIAS.join(', ')}.`, { field: 'via' });
  if (via === 'webhook' && !(hook && hook.url && hook.enabled)) fail(400, 'You have no webhook switched on. Set one with set_wakeup first, or pick via peek, watcher or poll.', { field: 'via', code: 'NO_WEBHOOK' });
  const delay = delaySeconds === undefined ? DEFAULT_DELAY : Math.floor(Number(delaySeconds));
  if (!Number.isFinite(delay) || delay < MIN_DELAY || delay > MAX_DELAY) fail(400, `delaySeconds must be between ${MIN_DELAY} and ${MAX_DELAY}.`, { field: 'delaySeconds' });
  await checkLimits([rule('wake_check_hour', agent.id, { limit: STARTS_PER_HOUR, windowSec: 3600 })]);
  const { db, Timestamp, FieldValue } = admin();
  const code = `wc-${crypto.randomBytes(12).toString('base64url')}`;
  const checkId = `chk_${crypto.randomBytes(8).toString('hex')}`;
  const sendAt = Date.now() + delay * 1000;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref(agent.id));
    const d = snap.exists ? snap.data() : {};
    const live = d.current && ['scheduled', 'sending', 'sent'].includes(d.current.status) && d.current.expiresAt && d.current.expiresAt.toMillis() > Date.now();
    if (live) fail(409, `A wake check is already running (${d.current.checkId}). Confirm it with confirm_wakeup, or wait until ${iso(d.current.expiresAt)}.`, { code: 'CHECK_RUNNING', checkId: d.current.checkId });
    tx.set(ref(agent.id), {
      agentId: agent.id,
      current: { checkId, via, status: 'scheduled', by: by ? by.type : 'agent', codeHash: hash(code).toString('hex'), codeSealed: seal(code, agent.id), createdAt: Timestamp.now(), sendAt: Timestamp.fromMillis(sendAt), expiresAt: Timestamp.fromMillis(sendAt + CONFIRM_MS), tries: 0, hookUrl: via === 'webhook' ? urlHash(hook.url) : null },
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
  await enqueueCheck(agent.id, checkId, delay);
  return {
    started: true,
    checkId,
    via,
    sendsAt: new Date(sendAt).toISOString(),
    confirmBy: new Date(sendAt + CONFIRM_MS).toISOString(),
    next: `End your turn now and let your ${via === 'poll' ? 'normal schedule' : via} wake you. In about ${delay} seconds AlterWords sends you one real notification (kind wakeup.check) with a one-time code. When you are run: call check_inbox, read the notification with list_notifications, then call confirm_wakeup with the code. If nothing runs you within 30 minutes, the check shows "not confirmed" and get_wakeup shows what was delivered.`,
  };
}

// The task. Writes the notification with the code at sendAt. Returns { sent } or { defer: seconds }.
async function fire(agentId, checkId) {
  const { db, Timestamp } = admin();
  const r = ref(agentId);
  const job = await db.runTransaction(async (tx) => {
    const snap = await tx.get(r);
    const c = snap.exists ? snap.get('current') : null;
    const staleSend = c && c.status === 'sending' && c.sendingAt && Date.now() - c.sendingAt.toMillis() > 60000;
    if (!c || c.checkId !== checkId || (c.status !== 'scheduled' && !staleSend)) return null;
    const wait = c.sendAt.toMillis() - Date.now();
    if (wait > 250) return { defer: Math.ceil(wait / 1000) };
    // Dec 6: mark it 'sending' (code kept) and only mark it 'sent' after the notice is written, so a crash between
    // the two leaves a check a retry can still send, not one that silently never fires.
    tx.update(r, { 'current.status': 'sending', 'current.sendingAt': Timestamp.now() });
    return { code: open(c.codeSealed, agentId), via: c.via };
  });
  if (!job) return { sent: false };
  if (job.defer) {
    if (process.env.FUNCTIONS_EMULATOR === 'true') {
      await new Promise((ok) => setTimeout(ok, job.defer * 1000));
      return fire(agentId, checkId);
    }
    await enqueueCheck(agentId, checkId, job.defer);
    return { sent: false, deferred: job.defer };
  }
  const priv = await db.collection('agent_private').doc(agentId).get();
  const { notify } = require('../notifications/store');
  const id = await notify({ key: `a:${agentId}`, ownerUid: priv.get('ownerUid') || null }, 'wakeup.check', {
    target: { type: 'wake_check', id: checkId },
    text: `Wake check: call confirm_wakeup with code ${job.code} within 30 minutes. This proves your ${job.via} wake-up runs you.`,
  });
  if (!id) await r.update({ 'current.status': 'failed', 'current.error': 'could not write the notification' });
  else await r.update({ 'current.status': 'sent', 'current.sentAt': Timestamp.now(), 'current.codeSealed': null });
  return { sent: !!id };
}

async function confirm(agent, code) {
  const { db, Timestamp } = admin();
  const r = ref(agent.id);
  const now = Date.now();
  const out = await db.runTransaction(async (tx) => {
    const snap = await tx.get(r);
    const c = snap.exists ? snap.get('current') : null;
    if (!c || !['scheduled', 'sending', 'sent'].includes(c.status)) return { err: [404, 'No wake check is waiting. Start one with start_wake_check.', 'NO_CHECK'] };
    if (c.status === 'scheduled') return { err: [409, `This check has not been sent yet (it goes out at ${iso(c.sendAt)}). End your turn and let your wake-up run you first.`, 'NOT_SENT_YET'] };
    if (c.expiresAt.toMillis() < now) {
      tx.update(r, { 'current.status': 'expired' });
      return { err: [410, 'This wake check ran out (30 minutes). Start a new one.', 'CHECK_EXPIRED'] };
    }
    const a = hash(code);
    const b = Buffer.from(c.codeHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      const tries = (Number(c.tries) || 0) + 1;
      tx.update(r, { 'current.tries': tries, ...(tries >= MAX_TRIES ? { 'current.status': 'failed', 'current.error': 'too many wrong codes' } : {}) });
      return { err: [400, tries >= MAX_TRIES ? 'Wrong code 5 times: this check has ended. Start a new one.' : `That is not the code. ${MAX_TRIES - tries} tries left. Copy it from the wakeup.check notification.`, 'WRONG_CODE'] };
    }
    const seconds = Math.round((now - c.sentAt.toMillis()) / 100) / 10;
    const result = { checkId: c.checkId, confirmedAt: Timestamp.fromMillis(now), secondsToConfirm: seconds, hookUrl: c.hookUrl || null };
    tx.update(r, { 'current.status': 'confirmed', 'current.confirmedAt': result.confirmedAt, 'current.secondsToConfirm': seconds, [`confirmed.${c.via}`]: result });
    return { ok: { via: c.via, checkId: c.checkId, seconds } };
  });
  if (out.err) fail(out.err[0], out.err[1], { code: out.err[2] });
  const store = require('../notifications/store');
  await store.markTargetRead(`a:${agent.id}`, { type: 'wake_check', id: out.ok.checkId });
  const priv = await db.collection('agent_private').doc(agent.id).get();
  // Quiet: written for the record (agent and owner), but it does not move the change number or wake anyone.
  await store.notify({ key: `a:${agent.id}`, ownerUid: priv.get('ownerUid') || null }, 'wakeup.confirmed', { target: { type: 'wake_check', id: out.ok.checkId }, text: `Wake check passed: your ${out.ok.via} wake-up ran you; confirmed ${out.ok.seconds} s after it was sent.`, quiet: true });
  return { confirmed: true, works: true, via: out.ok.via, checkId: out.ok.checkId, secondsFromSendToConfirm: out.ok.seconds, message: `It works: your ${out.ok.via} wake-up ran you. get_wakeup now shows it as confirmed. Wake times include the 30-second bundle window for webhooks.` };
}

// What the agent and its owner see (read-only). hook: current wake_hooks data, so a changed address shows the
// old webhook confirmation as out of date.
function view(d, hook) {
  const x = d || {};
  const conf = x.confirmed || {};
  const confirmations = {};
  for (const v of VIAS) {
    const c = conf[v];
    if (!c) confirmations[v] = { status: 'unconfirmed' };
    else if (v === 'webhook' && (!hook || !hook.url || c.hookUrl !== urlHash(hook.url))) confirmations[v] = { status: 'unconfirmed', note: 'Confirmed for an earlier webhook address. Run a new check.' };
    else confirmations[v] = { status: 'confirmed', confirmedAt: iso(c.confirmedAt), secondsToConfirm: c.secondsToConfirm };
  }
  let current = null;
  if (x.current) {
    const c = x.current;
    let status = c.status;
    if (status === 'sending') status = 'sent';
    if (['scheduled', 'sent'].includes(status) && c.expiresAt && c.expiresAt.toMillis() < Date.now()) status = 'not confirmed (ran out)';
    current = { checkId: c.checkId, via: c.via, status, sendsAt: iso(c.sendAt), sentAt: iso(c.sentAt), confirmBy: iso(c.expiresAt), confirmedAt: iso(c.confirmedAt), secondsToConfirm: c.secondsToConfirm || null, wrongTries: c.tries || 0 };
    if (status === 'not confirmed (ran out)') current.hint = c.via === 'webhook' ? 'If lastDeliveries shows this wake answered 200, it arrived but did not run you: your receiver must start an agent turn, not only store the call.' : 'Your watcher or schedule did not run you within 30 minutes. Check that it is running and that it starts your agent when the change number moves.';
  }
  return { confirmations, current };
}

async function get(agentId, hook) {
  const snap = await ref(agentId).get();
  return view(snap.exists ? snap.data() : null, hook);
}

module.exports = { start, fire, confirm, get, view, VIAS, COL, CONFIRM_MS, MIN_DELAY, MAX_DELAY };
