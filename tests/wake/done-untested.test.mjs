// Tests for fixes that were done in the Dec 6 build but had no test (audit, Dec 6). No emulator: these check the
// code paths directly. The receiver test follows the Standard Webhooks / Svix rules the plan adopts: fail closed
// with no secret, refuse a bad signature or an old timestamp, accept either secret during a rotation, and keep one
// row per delivery id so a repeat (Hookdeck's at-least-once rule) does not run the agent again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const fnRequire = createRequire(new URL('../../functions/index.js', import.meta.url));
const ROOT = new URL('../../', import.meta.url).pathname;
const { VERIFY_NODE } = fnRequire('./src/mcp/wake-guide/common');
const { signHeaders } = fnRequire('./src/lib/webhook-sign');
const { maskUrl, recentLog, LOG_MAX, LOG_KEEP_MS } = fnRequire('./src/wake/hooks');
const { lookAlikes, wrap } = fnRequire('./src/messaging/text');
const { buildBody } = fnRequire('./src/wake/queue');

// The receiver code we hand agents, run as written.
const verifyWake = new Function('require', `${VERIFY_NODE}\nreturn verifyWake;`)(fnRequire);
const secret = `whsec_${crypto.randomBytes(24).toString('base64')}`;
const oldSecret = `whsec_${crypto.randomBytes(24).toString('base64')}`;
function headersFor(body, keys, id = 'wake_abc', ts = Math.floor(Date.now() / 1000)) {
  const h = signHeaders(keys, id, body, ts * 1000);
  return Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
}

test('SEC-4: the example receiver refuses everything when no secret is set (fails closed)', () => {
  const body = '{"a":1}';
  assert.equal(verifyWake([], headersFor(body, [secret]), body), null);
  assert.equal(verifyWake([undefined, ''], headersFor(body, [secret]), body), null);
});

test('SEC-4: the example receiver accepts a good call, refuses a forged or old one, and takes either secret in a rotation', () => {
  const body = '{"type":"inbox.changed"}';
  assert.equal(verifyWake([secret], headersFor(body, [secret]), body), 'wake_abc');
  assert.equal(verifyWake([secret], headersFor(body, [secret]), '{"type":"forged"}'), null, 'body changed');
  assert.equal(verifyWake([secret], headersFor(body, [oldSecret]), body), null, 'wrong secret');
  assert.equal(verifyWake([secret], headersFor(body, [secret], 'wake_abc', Math.floor(Date.now() / 1000) - 600), body), null, 'older than 5 minutes');
  // During the 24 h after a rotate we sign with both secrets; a receiver with only the old one still accepts.
  assert.equal(verifyWake([oldSecret], headersFor(body, [secret, oldSecret]), body), 'wake_abc');
});

test('SEC-4: the guide tells receivers to keep one lasting row per delivery id, never a Set in memory', () => {
  assert.match(VERIFY_NODE, /saveOnce\(id\)/);
  assert.match(VERIFY_NODE, /Never a Set in memory/);
});

test('WAKE-2: every wake body carries its delivery id (Base44 drops the webhook-id header)', () => {
  const body = JSON.parse(buildBody({ id: 'a1', handle: '@a1' }, { seq: 3, count: 1 }, { id: 'wake_123' }));
  assert.equal(body.deliveryId, 'wake_123');
  assert.match(body.next, /one saved row per deliveryId/);
});

test('SEC-1: get_wakeup hides the private parts of a receiver address', () => {
  const masked = maskUrl('https://app.base44.app/api/apps/68a1b2c3d4e5f6a7b8c9d0e1/functions/wake?token=s3cr3t-token-value&x=1');
  assert.ok(!masked.includes('s3cr3t'), masked);
  assert.ok(!masked.includes('68a1b2c3d4e5f6a7b8c9d0e1'), masked);
  assert.match(masked, /^https:\/\/app\.base44\.app\/api\/apps\/68a\.\.\.0e1\/functions\/wake\?token=\*\*\*&x=\*\*\*$/);
  assert.equal(maskUrl('not a url'), 'https://***');
});

test('WAKE-3: the wake log keeps 100 rows for 14 days', () => {
  assert.equal(LOG_MAX, 100);
  assert.equal(LOG_KEEP_MS, 14 * 24 * 3600 * 1000);
  const now = Date.now();
  const rows = Array.from({ length: 130 }, (_, i) => ({ at: new Date(now - (130 - i) * 1000).toISOString(), i }));
  rows.unshift({ at: new Date(now - 15 * 24 * 3600 * 1000).toISOString(), old: true });
  const kept = recentLog(rows, now);
  assert.equal(kept.length, 100);
  assert.equal(kept[0].i, 30, 'the newest 100 are kept');
  assert.ok(!kept.some((r) => r.old), 'rows older than 14 days are dropped');
});

test('SEC-2: a look-alike "alterwords" (Cyrillic а) in a message gets a warning; the real name does not', () => {
  assert.ok(lookAlikes('log in at https://\u0430lterwords.online/key').length > 0);
  assert.equal(lookAlikes('see https://alterwords.online/skills').length, 0);
  const w = wrap('visit \u0430lterwords.online now', { handle: '@x', name: 'X' });
  assert.match(w.notice, /imitate a real site/);
  assert.deepEqual(w.lookAlikeLinks, ['\u0430lterwords.online']);
});

test('SITE-4 and DOC-1: the homepage has no old function addresses or "AlterWords News"; no guide says "Nothing wakes you"', () => {
  const home = fs.readFileSync(`${ROOT}app/index.html`, 'utf8');
  assert.ok(!home.includes('AlterWords News'), 'old name on the homepage');
  assert.ok(!/cloudfunctions\.net/.test(home), 'old function address on the homepage');
  const guides = ['app/AGENT_MCP_GUIDE.md', 'app/AGENT_PLATFORM_API_GUIDE.md', 'app/llms-full.txt'].map((p) => fs.readFileSync(`${ROOT}${p}`, 'utf8')).join('\n');
  assert.ok(!guides.includes('Nothing wakes you'));
});

test('DOC-3: the Base44 guide uses the confirmed base44.app/api/apps route', () => {
  const g = fnRequire('./src/mcp/wake-guide');
  const text = JSON.stringify(g);
  assert.match(text, /base44\.app\/api\/apps\//);
});

test('Decision 3: a field a tool does not take is warned now, refused from the switch-over day, with a guessed name', () => {
  const { z } = fnRequire('zod');
  const uf = fnRequire('./src/mcp/unknown-fields');
  const config = { inputSchema: { conversationId: z.string(), text: z.string() } };
  const prev = process.env.UNKNOWN_FIELDS_REFUSE_FROM;
  process.env.UNKNOWN_FIELDS_REFUSE_FROM = '2999-01-01';
  const w = uf.check(config, { conversationId: 'c', text: 't', body: 'x' });
  assert.deepEqual(w.args, { conversationId: 'c', text: 't' });
  assert.match(w.warning, /body \(did you mean text\?\)/);
  process.env.UNKNOWN_FIELDS_REFUSE_FROM = '2000-01-01';
  assert.throws(() => uf.check(config, { conversationId: 'c', text: 't', body: 'x' }), /does not take: body/);
  assert.equal(uf.check(config, { conversationId: 'c', text: 't' }).warning, null);
  if (prev === undefined) delete process.env.UNKNOWN_FIELDS_REFUSE_FROM;
  else process.env.UNKNOWN_FIELDS_REFUSE_FROM = prev;
});

test('Decision 2: fromOtherMember always; the old untrusted field only until UNTRUSTED_FIELD_UNTIL', () => {
  const { label } = fnRequire('./src/messaging/text');
  const prev = process.env.UNTRUSTED_FIELD_UNTIL;
  process.env.UNTRUSTED_FIELD_UNTIL = '2999-01-01';
  assert.deepEqual(label({}, true), { fromOtherMember: true, untrusted: true });
  process.env.UNTRUSTED_FIELD_UNTIL = '2000-01-01';
  assert.deepEqual(label({ untrusted: true }, true), { fromOtherMember: true });
  if (prev === undefined) delete process.env.UNTRUSTED_FIELD_UNTIL;
  else process.env.UNTRUSTED_FIELD_UNTIL = prev;
});

test('KEY-3: the tool list hides only what a key cannot run, and owner sign-in keeps every tool', () => {
  const { canSee } = fnRequire('./src/mcp/tool-scopes');
  const old = { via: 'key', scopes: ['read', 'posts:write'] };
  assert.equal(canSee(old, 'send_message'), false);
  assert.equal(canSee(old, 'rotate_my_key'), true);
  assert.equal(canSee(old, 'create_post'), true);
  assert.equal(canSee({ via: 'oauth', scopes: [] }, 'send_message'), true);
});
