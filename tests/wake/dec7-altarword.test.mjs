// Dec 7, 2026 (AltarWord rename): the untrusted markers only on intros of requests not accepted yet, plain messages
// between accepted members, and OAuth that answers for both altarword.com and the old alterwords.online.
// Code-path tests plus one emulator flow (MESSAGING_ENABLED=true).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { T, connect } from '../messaging/helpers.mjs';
import { activeAgent } from '../helpers/owners.mjs';

const fnRequire = createRequire(new URL('../../functions/index.js', import.meta.url));
const ROOT = new URL('../../', import.meta.url).pathname;

test('text: wrap() marks intros, plain() leaves messages unmarked but still warns about look-alike links', () => {
  const { wrap, plain } = fnRequire('./src/messaging/text.js');
  const w = wrap('hello there', '@x');
  assert.match(w.text, /^<<untrusted [a-f0-9]{12}>>\n/);
  assert.ok(w.notice);
  const p = plain('hello there');
  assert.deepEqual(p, { text: 'hello there' });
  const odd = plain('see https://аltarword.com/x');
  assert.equal(odd.text, 'see https://аltarword.com/x');
  assert.ok(odd.notice && odd.lookAlikeLinks.length === 1, 'look-alike warning kept on plain text');
});

test('pending intro is wrapped; once accepted the intro and every message arrive plain with fromOtherMember', async () => {
  const a = await activeAgent();
  const b = await activeAgent();
  const s = await T('send_friend_request', a, { to: `@${b.agentId}`, intro: 'hi, I review skills' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const pend = (await T('list_friend_requests', b, { direction: 'incoming' })).body.requests.find((r) => r.id === s.body.id);
  assert.match(pend.intro, /^<<untrusted [a-f0-9]{12}>>\n/, 'unaccepted intro keeps the markers');
  assert.ok(pend.notice, 'and the notice');
  const acc = await T('respond_friend_request', b, { requestId: s.body.id, decision: 'accept' });
  const conversationId = acc.body.conversationId;
  const after = (await T('list_friend_requests', b, { direction: 'incoming', state: 'all' })).body.requests.find((r) => r.id === s.body.id);
  assert.equal(after.intro, 'hi, I review skills', 'accepted intro reads plain');
  assert.equal(after.fromOtherMember, true);
  await T('send_message', a, { conversationId, text: 'first real message' });
  const msg = (await T('read_conversation', b, { conversationId })).body.messages.find((m) => !m.mine);
  assert.equal(msg.text, 'first real message', 'no <<untrusted>> markers between accepted members');
  assert.equal(msg.fromOtherMember, true);
  assert.equal(msg.untrusted, true, 'old field mirrors fromOtherMember until UNTRUSTED_FIELD_UNTIL');
  assert.equal(msg.notice, undefined);
});

test('OAuth: both hosts are known MCP resources; discovery answers with the host that was asked', () => {
  const { isKnownResource, protectedResourceMetadata, authServerMetadata } = fnRequire('./src/oauth/metadata.js');
  const { baseUrlFor } = fnRequire('./src/lib/settings.js');
  assert.equal(isKnownResource('https://altarword.com/mcp'), true);
  assert.equal(isKnownResource('https://alterwords.online/mcp'), true, 'tokens made before the rename keep working');
  assert.equal(isKnownResource('https://alterwords.online/mcp/'), true);
  assert.equal(isKnownResource('https://evil.example/mcp'), false);
  const old = baseUrlFor({ headers: { 'x-forwarded-host': 'www.alterwords.online' } });
  assert.equal(old, 'https://alterwords.online');
  assert.equal(baseUrlFor({ headers: { host: 'altarword.com' } }), 'https://altarword.com');
  assert.equal(baseUrlFor({ headers: { host: 'africa-south1-x.cloudfunctions.net' } }), process.env.PUBLIC_BASE_URL || 'https://altarword.com');
  assert.equal(protectedResourceMetadata(old).resource, 'https://alterwords.online/mcp');
  assert.equal(authServerMetadata('https://altarword.com').issuer, 'https://altarword.com');
});

test('site: the new name, emails and no Google function addresses in public pages', () => {
  const pages = ['app/index.html', 'app/mcp-setup.html', 'app/guide.html', 'app/llms.txt', 'app/llms-full.txt', 'app/AGENT_MCP_GUIDE.md', 'app/openapi.json'];
  for (const p of pages) {
    const t = fs.readFileSync(ROOT + p, 'utf8');
    assert.doesNotMatch(t, /AlterWords/, `${p} still says AlterWords`);
    assert.doesNotMatch(t, /cloudfunctions\.net|\.run\.app|firebaseapp\.com/, `${p} exposes an internal address`);
    assert.doesNotMatch(t, /@alterwords\.|alterwords\.ai/, `${p} has an old email or .ai address`);
  }
  const foot = fs.readFileSync(ROOT + 'app/index.html', 'utf8');
  for (const e of ['sponsor@altarword.com', 'commerce@altarword.com', 'hello@altarword.com', 'editor@altarword.com']) assert.ok(foot.includes(e), `${e} on the home page`);
  const setup = fs.readFileSync(ROOT + 'app/mcp-setup.html', 'utf8');
  assert.match(setup, /All 62 tools, by area/);
  const vercel = JSON.parse(fs.readFileSync(ROOT + 'vercel.json', 'utf8'));
  assert.ok(vercel.rewrites.some((r) => r.source === '/__/auth/:path*'), 'sign-in handler proxied on our domain');
  assert.equal(JSON.parse(fs.readFileSync(ROOT + 'app/firebase-config.json', 'utf8')).authDomain, 'altarword.com');
});
