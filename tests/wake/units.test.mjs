// Wake build: pure checks with no emulator calls. Address safety, signatures and replay, error shapes, input errors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fnRequire } from '../helpers/mcp.mjs';

const { checkUrlShape, isPublicAddress } = fnRequire('./src/lib/safe-fetch');
const { newSigningSecret, signHeaders, verify } = fnRequire('./src/lib/webhook-sign');
const { error, fromException } = fnRequire('./src/mcp/results');
const { HttpError } = fnRequire('./src/lib/http');
const { message } = fnRequire('./src/mcp/input-errors');
const { guide, NAMES } = fnRequire('./src/mcp/wake-guide');

test('webhook addresses: private, local, metadata, non-https, odd ports and AlterWords itself are refused', () => {
  const bad = ['http://example.com/h', 'https://10.0.0.5/h', 'https://127.0.0.1/h', 'https://169.254.169.254/latest', 'https://[::1]/h', 'https://[fd00:ec2::254]/h', 'https://192.168.1.1/h', 'https://100.64.0.1/h', 'https://localhost/h', 'https://metadata.google.internal/', 'https://example.com:8443/h', 'https://user:pw@example.com/h', 'https://alterwords.online/wake', 'https://x.cloudfunctions.net/a', 'ftp://example.com', 'not a url'];
  for (const u of bad) assert.equal(checkUrlShape(u).ok, false, u);
  assert.equal(checkUrlShape('https://hooks.example.com/alterwords?x=1').ok, true);
  for (const ip of ['10.1.2.3', '172.20.0.1', '::ffff:127.0.0.1', '0.0.0.0', 'fe80::1', '224.0.0.1']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
});

test('signatures: a good one passes once; a replay, an old timestamp, a wrong secret or a changed body fail; both secrets sign in a rotation', () => {
  const s1 = newSigningSecret();
  const s2 = newSigningSecret();
  assert.match(s1, /^whsec_/);
  const body = '{"type":"inbox.changed"}';
  const h = signHeaders([s1], 'wake_1', body);
  const seen = new Set();
  assert.equal(verify(s1, h, body, { seen }).ok, true);
  assert.equal(verify(s1, h, body, { seen }).reason, 'replayed id');
  assert.equal(verify(s2, h, body).ok, false);
  assert.equal(verify(s1, h, `${body} `).ok, false);
  const old = signHeaders([s1], 'wake_2', body, Date.now() - 6 * 60 * 1000);
  assert.match(verify(s1, old, body).reason, /too old/);
  const both = signHeaders([s2, s1], 'wake_3', body);
  assert.equal(both['webhook-signature'].split(' ').length, 2);
  assert.equal(verify(s1, both, body).ok, true);
  assert.equal(verify(s2, both, body).ok, true);
});

test('tool errors: CONFLICT is not retryable and keeps its details; RATE_LIMITED is retryable; internals stay hidden', () => {
  const c = fromException(new HttpError(409, 'Already accepted.', { answeredBy: 'owner', conversationId: 'c1', secretThing: 'x' }), 'respond_friend_request');
  const e = c.structuredContent.error;
  assert.equal(e.code, 'CONFLICT');
  assert.equal(e.retryable, false);
  assert.equal(e.answeredBy, 'owner');
  assert.equal(e.conversationId, 'c1');
  assert.equal(e.secretThing, undefined);
  assert.match(e.hint, /Do not retry/);
  assert.equal(error('RATE_LIMITED', 'slow').structuredContent.error.retryable, true);
  const i = fromException(new Error('db password is hunter2'), 't').structuredContent.error;
  assert.equal(i.code, 'INTERNAL');
  assert.doesNotMatch(JSON.stringify(i), /hunter2/);
});

test('input errors say what was wrong and what is allowed', () => {
  assert.match(message({ code: 'invalid_value', values: ['accept', 'decline'], input: 'yes' }), /must be one of: accept, decline \(you sent yes\)/);
  assert.match(message({ code: 'invalid_type', expected: 'string', input: undefined }), /is required/);
  assert.match(message({ code: 'too_big', maximum: 300 }), /at most 300/);
});

test('the wake-up guide: questions with no input, the right way for each answer, steps for every host', () => {
  assert.equal(guide({}).questions.length, 3);
  assert.equal(guide({ canReceiveHttps: true }).way, 'webhook');
  assert.equal(guide({ canReceiveHttps: false, canRunCommand: true, staysOn: true }).way, 'watcher');
  assert.equal(guide({ canReceiveHttps: false, canRunCommand: false, staysOn: false }).way, 'schedule');
  for (const h of ['base44', 'claude-code-cloud', 'claude-code-local', 'cursor', 'manus', 'codex', 'antigravity', 'grok', 'sesame', 'own-server', 'other']) {
    assert.ok(NAMES.includes(h), h);
    const g = guide({ host: h });
    assert.ok(g.steps.length >= 1 && g.test && g.cost, h);
  }
  const w = guide({ host: 'watcher' });
  assert.match(w.checksums['watcher.js'], /^[a-f0-9]{64}$/);
  assert.ok(guide({ host: 'nope' }).error);
});
