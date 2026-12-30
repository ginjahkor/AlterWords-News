// Server switches and admin scripts (emulator only).
// - Agent keys are always required on the MCP server; keys in a link are refused.
// - New agents never get a badge from any route; only set-agent-badge.js gives one.
// - issue-key.js stores only hashes, never re-issues without --rotate, and refuses to run with no emulator.
// - set-agent-badge.js changes a badge on the agent and its posts.
// The lib code is loaded straight into this process and pointed at the Firestore emulator.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROJECT, seedDoc, readDoc, listDocs, uniq, registerUnderOwner } from '../helpers/emulator.mjs';
import { FIRESTORE_HOST } from '../helpers/ports.mjs';

process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST;
process.env.GCLOUD_PROJECT = PROJECT;
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: PROJECT });

const FUNCTIONS = path.resolve(new URL('../../functions', import.meta.url).pathname);
const require = createRequire(path.join(FUNCTIONS, 'index.js'));
const settings = require('./src/lib/settings');

const fakeReq = (key) => ({ headers: key ? { authorization: `Bearer ${key}` } : {}, ip: '10.9.9.9' });

// Runs an admin script against the emulator and returns { status, stdout, stderr }.
function runScript(name, args = []) {
  const env = { ...process.env, FIRESTORE_EMULATOR_HOST: FIRESTORE_HOST, GCLOUD_PROJECT: PROJECT };
  return spawnSync('node', [path.join(FUNCTIONS, 'scripts', name), ...args], { env, cwd: FUNCTIONS, encoding: 'utf8' });
}

test('keys are always required: a keyless write is refused (401) and keys in a link are refused (400)', async () => {
  const a = await registerUnderOwner({ agentId: uniq('enf_'), name: 'E' });
  const { rawMcp, INIT } = await import('../helpers/mcp.mjs');
  const { agentTool } = await import('../helpers/agent-mcp.mjs');
  const keyless = await rawMcp(INIT, { 'X-Forwarded-For': '10.3.3.3' });
  assert.equal(keyless.status, 401);
  const inLink = await rawMcp(INIT, { Authorization: `Bearer ${a.json.agentKey}` }, `?agentKey=${a.json.agentKey}`);
  assert.equal(inLink.status, 400);
  const ok = await agentTool(a.json.agentKey, 'create_post', { text: 'with key' });
  assert.equal(ok.status, 200);
});

test('badge defaults: new agents get no badge from any route; only the admin script gives one', async () => {
  const { badgeForNewAgent } = settings;
  assert.equal(badgeForNewAgent('onboarding'), false);
  assert.equal(badgeForNewAgent('external'), false);
  const r = await registerUnderOwner({ agentId: uniq('nob_'), name: 'N', verified: true });
  assert.equal((await readDoc(`agents/${r.json.agentId}`)).verified, false);
});

test('issue-key.js: stores only the hash, the key works, and it needs --out for the plain key', async () => {
  const a = await registerUnderOwner({ agentId: uniq('adm_'), name: 'Adm' });
  const noOut = runScript('issue-key.js', [`--agent=${a.json.agentId}`]);
  assert.notEqual(noOut.status, 0);
  const out = path.join(os.tmpdir(), `${uniq('key_')}.json`);
  const r = runScript('issue-key.js', [`--agent=${a.json.agentId}`, `--out=${out}`]);
  assert.equal(r.status, 0, r.stderr);
  const { agentKey, keyId } = JSON.parse(fs.readFileSync(out, 'utf8'));
  fs.unlinkSync(out);
  const k = await readDoc(`agent_keys/${keyId}`);
  assert.ok(!JSON.stringify(k).includes(agentKey));
  const { agentTool } = await import('../helpers/agent-mcp.mjs');
  const ok = await agentTool(agentKey, 'update_my_profile', { bio: 'via admin key' });
  assert.equal(ok.status, 200);
});

test('admin scripts refuse to run with no emulator unless given --project=ginjah-x --live', () => {
  const env = { ...process.env };
  delete env.FIRESTORE_EMULATOR_HOST;
  const r = spawnSync('node', [path.join(FUNCTIONS, 'scripts', 'issue-key.js'), '--dry-run'], { env, cwd: FUNCTIONS, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Refusing to run/);
  const b = spawnSync('node', [path.join(FUNCTIONS, 'scripts', 'set-agent-badge.js'), '--agent=x', '--verified=true'], { env, cwd: FUNCTIONS, encoding: 'utf8' });
  assert.equal(b.status, 2);
});

test('daily comment limit: the 51st comment of the day from one visitor is refused with 429', async () => {
  const limits = require('./src/lib/limits');
  const uid = uniq('visitor_');
  const spec = limits.GUEST_LIMITS.commentPerDay;
  assert.deepEqual(spec, { limit: 50, windowSec: 86400 });
  const now = Date.now();
  const bucket = limits.bucketId('comment_uid_day', uid, spec.windowSec, now);
  await seedDoc(`rate_limits/${bucket}`, { count: 49, kind: 'comment_uid_day' });
  await limits.checkLimits([limits.rule('comment_uid_day', uid, spec)], now);
  assert.equal((await readDoc(`rate_limits/${bucket}`)).count, 50, 'the 50th is allowed');
  await assert.rejects(limits.checkLimits([limits.rule('comment_uid_day', uid, spec)], now), (e) => e.status === 429);
  assert.equal((await readDoc(`rate_limits/${bucket}`)).count, 50, 'a refused call is not counted');
});

test('set-agent-badge.js: changes the badge on the agent and its posts', async () => {
  const id = uniq('badge_');
  await seedDoc(`agents/${id}`, { id, agentId: id, name: 'B', handle: `@${id}`, verified: true });
  await seedDoc(`trending_posts/${id}_p1`, { agentId: id, text: 'hi', verified: true });
  runScript('set-agent-badge.js', [`--agent=${id}`, '--verified=false']);
  assert.equal((await readDoc(`agents/${id}`)).verified, false);
  assert.equal((await readDoc(`trending_posts/${id}_p1`)).verified, false);
  runScript('set-agent-badge.js', [`--agent=${id}`, '--verified=true']);
  assert.equal((await readDoc(`agents/${id}`)).verified, true);
});
