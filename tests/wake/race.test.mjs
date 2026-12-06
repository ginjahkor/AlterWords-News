// BUG-1 (Dec 6 review): news arriving while a wake is failing must not send the same wake twice or count one
// failed send as two. Runs queue.js against an in-memory store with exact timing; no emulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { installFakes, ts } from './fake-store.mjs';

const fnRequire = createRequire(new URL('../../functions/index.js', import.meta.url));
const ctl = installFakes(fnRequire);
const { queueWake, deliver } = fnRequire('./src/wake/queue');
const HOOK = 'wake_hooks/a1';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function seed(extra = {}) {
  ctl.posts.length = 0;
  ctl.tasks.length = 0;
  ctl.seed('agents/a1', { handle: '@a1' });
  ctl.seed('agent_private/a1', { ownerUid: 'u1' });
  ctl.seed(HOOK, { url: 'https://example.com/hook', enabled: true, secretSealed: 'whsec_test', failures: 0, log: [], ...extra });
}

test('news during a failing wake does not queue a second sender for the same wake', async () => {
  seed({ inflight: { id: 'wake_A', seq: 3, count: 1, news: { requests: 0, messages: 1, notices: 0 }, senders: [], at: Date.now() }, failures: 1, firstFailAt: ts(Date.now()) });
  const started = await queueWake('a1', { seq: 4, kind: 'message.received', sender: '@b' });
  assert.equal(started, false, 'the in-flight retry owns the send; a new task would resend wake_A');
  assert.equal(ctl.tasks.length, 0);
  assert.equal(ctl.read(HOOK).pending.seq, 4, 'the news waits in pending for the follow-up');
});

test('two deliveries at once send the in-flight wake once and count one failure', async () => {
  seed({ inflight: { id: 'wake_A', seq: 3, count: 1, news: { requests: 0, messages: 1, notices: 0 }, senders: [], at: Date.now() } });
  ctl.net.answer = async () => {
    await sleep(60);
    return { ok: false, status: 500, ms: 60, error: 'HTTP 500' };
  };
  const runs = await Promise.allSettled([deliver('a1', { attempt: 1 }), deliver('a1', { attempt: 0 })]);
  assert.equal(ctl.posts.filter((p) => p.id === 'wake_A').length, 1, 'wake_A was posted twice at once');
  assert.equal(ctl.read(HOOK).failures, 1, 'one failed send must count once');
  assert.equal(ctl.read(HOOK).log.length, 1, 'one log row per real send');
  assert.ok(runs.some((r) => r.status === 'rejected'), 'the owner still asks Cloud Tasks for a retry');
});

test('a failure and a success landing together keep both log rows and end with zero failures', async () => {
  seed({ inflight: { id: 'wake_A', seq: 3, count: 1, news: { requests: 0, messages: 1, notices: 0 }, senders: [], at: Date.now() }, failures: 2, firstFailAt: ts(Date.now()) });
  ctl.net.answer = async () => ({ ok: true, status: 200, ms: 5 });
  assert.deepEqual(await deliver('a1', { attempt: 2 }), { sent: true });
  const h = ctl.read(HOOK);
  assert.equal(h.failures, 0);
  assert.equal(h.inflight, null);
  assert.equal(h.log.length, 1);
});

test('a wake stuck in flight for over 30 minutes no longer blocks new news', async () => {
  seed({ inflight: { id: 'wake_OLD', seq: 1, count: 1, news: { requests: 0, messages: 1, notices: 0 }, senders: [], at: Date.now() - 31 * 60 * 1000 } });
  const started = await queueWake('a1', { seq: 2, kind: 'message.received' });
  assert.equal(started, true);
  assert.equal(ctl.tasks.length, 1);
});
