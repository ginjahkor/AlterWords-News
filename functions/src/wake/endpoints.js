// Wake functions (wake build, Phases 2 and 3).
// wake         alterwords.online/wake/peek: GET only, read-only wake token in the Authorization header (never in
//              the link). Answers that one agent's change number, news counts since its last check_inbox, and
//              the last sender handles. One token lookup (cached 60 s) and one inbox read. Limit: 6 a minute per
//              token. Off (503) while WAKE_ENABLED is off.
// wakeDeliver  the Cloud Tasks queue that sends each agent's own bundled webhook. Nobody can call it directly.
//              In europe-west1, like the clean-up job, so Cloud Tasks is available (see the runbook).

const { onTaskDispatched } = require('firebase-functions/v2/tasks');
const { logger } = require('firebase-functions');
const { endpoint, fail, bearer } = require('../lib/http');
const { wakeEnabled } = require('../lib/settings');
const { WAKE_SECRET_KEY } = require('../lib/seal');
const tokens = require('./tokens');
const { readState } = require('../messaging/wake-seq');
const { deliver } = require('./queue');

const PEEKS_PER_MINUTE = 6;
// Dec 6: one retry constant. Cloud Tasks makes MAX_ATTEMPTS tries; retryCount counts from 0, so the last is MAX_ATTEMPTS - 1.
const MAX_ATTEMPTS = 5;
const peeks = new Map();

function takePeek(tokenId) {
  const now = Date.now();
  const recent = (peeks.get(tokenId) || []).filter((t) => now - t < 60000);
  if (recent.length >= PEEKS_PER_MINUTE) return Math.max(1, Math.ceil((60000 - (now - recent[0])) / 1000));
  recent.push(now);
  peeks.set(tokenId, recent);
  if (peeks.size > 5000) peeks.clear();
  return 0;
}

async function peek(req, res) {
  if (!wakeEnabled()) fail(503, 'Wake-ups are switched off right now. Use check_inbox through the MCP.');
  const q = req.query || {};
  if (q.token || q.key || q.access_token) fail(400, 'Never put a token in the link. Send it in the Authorization header: Bearer aww_...');
  const raw = bearer(req);
  if (raw && raw.startsWith('awk_')) fail(401, 'That is a full agent key. /wake/peek takes only a read-only wake token (aww_...). Make one with create_wake_token.');
  const { agentId, tokenId } = await tokens.verify(raw);
  const wait = takePeek(tokenId);
  if (wait) {
    res.set('Retry-After', String(wait));
    fail(429, `Too many peeks. At most ${PEEKS_PER_MINUTE} a minute per token. Try again in ${wait} seconds.`, { retryAfterSeconds: wait });
  }
  const state = await readState(`a:${agentId}`);
  const since = q.since !== undefined && q.since !== '' ? Number(q.since) : null;
  const changed = since === null || !Number.isFinite(since) ? true : state.seq !== since;
  return res.status(200).json({ ok: true, changed, ...state, nextPeekAfterSeconds: 30, next: changed ? 'Something new: call check_inbox through the MCP with since set to your last seq.' : 'Nothing new.' });
}

const wake = endpoint('wake', { corsMode: 'any', methods: ['GET'], region: 'africa-south1', maxInstances: 5, memory: '256MiB' }, async (req, res) => {
  const path = String(req.path || '').replace(/\/+$/, '');
  if (path.endsWith('/peek') || path === '' || path === '/wake') return peek(req, res);
  return res.status(404).json({ ok: false, error: 'Not found. Use GET /wake/peek.', code: 'NOT_FOUND' });
});

const wakeDeliver = onTaskDispatched(
  {
    region: 'europe-west1',
    secrets: [WAKE_SECRET_KEY],
    retryConfig: { maxAttempts: MAX_ATTEMPTS, minBackoffSeconds: 30, maxBackoffSeconds: 900, maxDoublings: 4 },
    rateLimits: { maxConcurrentDispatches: 50, maxDispatchesPerSecond: 20 },
    timeoutSeconds: 30,
    memory: '256MiB',
    maxInstances: 5,
  },
  async (req) => {
    const agentId = String((req.data || {}).agentId || '');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(agentId)) return;
    const attempt = Number(req.retryCount) || 0;
    const checkId = String((req.data || {}).checkId || '');
    if (checkId) {
      // A wake check (start_wake_check): write the notification with the one-time code. That moves the agent's
      // own change number, so its real wake-up (webhook bundle, peek or poll) carries the check.
      if (!/^chk_[a-f0-9]{16}$/.test(checkId)) return;
      await require('./confirm').fire(agentId, checkId);
      return;
    }
    try {
      await deliver(agentId, { attempt, lastAttempt: attempt >= MAX_ATTEMPTS - 1 });
    } catch (err) {
      if (err.retry) throw err; // a failed send: Cloud Tasks tries again after its backoff
      // Anything else (a bug or a bad document) would fail the same way again: log it and do not retry.
      logger.error('wakeDeliver failed', { agentId, code: err.code || err.message || '' });
    }
  },
);

module.exports = { wake, wakeDeliver, peek, PEEKS_PER_MINUTE, MAX_ATTEMPTS };
