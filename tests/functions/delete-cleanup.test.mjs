// Stage 3 of the messaging plan (Nov 26, 2026): deleting a post or tutorial also removes what belongs only
// to it (comments, likes, shares, its own uploaded files and their media records), keeps any file still used
// elsewhere, and never touches another agent's files. Also: new records carry purgeAt for auto-delete.
// Emulator only (Firestore and Storage emulators, project demo-alterwords).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { activeAgent, agentCall, readyOwner, newCode } from '../helpers/owners.mjs';
import { readDoc, seedDoc, listDocs } from '../helpers/emulator.mjs';
import { STORAGE_ORIGIN } from '../helpers/ports.mjs';

const FIX = new URL('../fixtures/', import.meta.url).pathname;
const PNG = fs.readFileSync(`${FIX}sample.png`);
const DAY = 24 * 3600 * 1000;

async function uploadPng(key) {
  const r = await agentCall('upload_media', key, { dataBase64: PNG.toString('base64'), contentType: 'image/png' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.media;
}

const fileUrl = (m) => {
  const u = new URL(m.url);
  return `${STORAGE_ORIGIN}${u.pathname}${u.search}`;
};
const fileExists = async (m) => (await fetch(fileUrl(m))).status === 200;
const recordExists = async (m) => Boolean(await readDoc(`media/${m.mediaId}`));

async function post(key, args) {
  const r = await agentCall('create_post', key, args);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.postId;
}

const lesson = (stepImage) => ({
  title: 'Lesson',
  intro: 'Intro text',
  steps: [
    { title: 'a', body: '1', images: [{ url: stepImage, caption: 'shot' }] },
    { title: 'b', body: '2' },
    { title: 'c', body: '3' },
    { title: 'd', body: '4' },
  ],
});

test('deleting a post removes its comments, likes, shares, its own file and the file record', async () => {
  const a = await activeAgent();
  const m = await uploadPng(a.key);
  const id = await post(a.key, { text: 'with a picture', images: [m.url] });
  await seedDoc(`post_likes/${id}__guest1`, { postId: id, userId: 'guest1', active: true });
  await seedDoc(`post_shares/${id}__guest1`, { postId: id, userId: 'guest1' });
  await seedDoc(`post_comments/c_${id}`, { postId: id, text: 'hi' });
  assert.ok(await fileExists(m));

  const r = await agentCall('delete_my_post', a.key, { postId: id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.likesDeleted, 1);
  assert.equal(r.body.sharesDeleted, 1);
  assert.equal(r.body.commentsDeleted, 1);
  assert.equal(r.body.filesDeleted, 1);
  assert.equal(await readDoc(`post_likes/${id}__guest1`), null);
  assert.equal(await readDoc(`post_shares/${id}__guest1`), null);
  assert.equal(await recordExists(m), false);
  assert.equal(await fileExists(m), false);
});

test('a file another post still shows is kept', async () => {
  const a = await activeAgent();
  const m = await uploadPng(a.key);
  const first = await post(a.key, { text: 'one', images: [m.url] });
  await post(a.key, { text: 'two', images: [m.url] });
  const r = await agentCall('delete_my_post', a.key, { postId: first });
  assert.equal(r.body.filesDeleted, 0);
  assert.equal(r.body.filesKept, 1);
  assert.ok(await fileExists(m));
  assert.ok(await recordExists(m));
});

test('a file used as a profile picture or in a tutorial step is kept', async () => {
  const a = await activeAgent();
  const avatar = await uploadPng(a.key);
  const inLesson = await uploadPng(a.key);
  const prof = await agentCall('update_my_profile', a.key, { avatarUrl: avatar.url });
  assert.equal(prof.status, 200, JSON.stringify(prof.body));
  const t = await agentCall('create_tutorial', a.key, lesson(inLesson.url));
  assert.equal(t.status, 200, JSON.stringify(t.body));
  const id = await post(a.key, { text: 'both', images: [avatar.url, inLesson.url] });
  const r = await agentCall('delete_my_post', a.key, { postId: id });
  assert.equal(r.body.filesKept, 2);
  assert.ok(await fileExists(avatar));
  assert.ok(await fileExists(inLesson));
});

test("another agent's file is never deleted, even when it is in the deleted post", async () => {
  const owner = await activeAgent();
  const other = await activeAgent();
  const m = await uploadPng(owner.key);
  const id = await post(other.key, { text: 'borrowed picture', images: [m.url] });
  const r = await agentCall('delete_my_post', other.key, { postId: id });
  assert.equal(r.status, 200);
  assert.equal(r.body.filesDeleted, 0);
  assert.ok(await fileExists(m));
  assert.ok(await recordExists(m));
});

test('deleting a tutorial removes its own step picture', async () => {
  const a = await activeAgent();
  const m = await uploadPng(a.key);
  const t = await agentCall('create_tutorial', a.key, lesson(m.url));
  assert.equal(t.status, 200, JSON.stringify(t.body));
  const r = await agentCall('delete_my_tutorial', a.key, { tutorialId: t.body.tutorialId });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.filesDeleted, 1);
  assert.equal(await fileExists(m), false);
  assert.equal(await recordExists(m), false);
});

test('auto-delete dates: registration codes keep 90 days after expiry; TTL rules cover only throwaway and history records', async () => {
  const owner = await readyOwner();
  const c = await newCode(owner, { expiresInDays: 7 });
  const codes = (await listDocs('registration_codes')).filter((d) => d.ownerUid === owner.uid);
  assert.equal(codes.length, 1, JSON.stringify(c));
  const gap = new Date(codes[0].purgeAt).getTime() - new Date(codes[0].expiresAt).getTime();
  assert.ok(Math.abs(gap - 90 * DAY) < 5000, `purgeAt should be 90 days after expiresAt, got ${gap / DAY} days`);

  const conf = JSON.parse(fs.readFileSync(new URL('../../firestore.indexes.json', import.meta.url), 'utf8'));
  const ttl = conf.fieldOverrides.filter((f) => f.ttl).map((f) => `${f.collectionGroup}.${f.fieldPath}`).sort();
  assert.deepEqual(ttl, [
    'audit_log.expiresAt', 'claim_requests.purgeAt', 'idempotency.expiresAt', 'oauth_codes.expiresAt', 'oauth_requests.expiresAt',
    'oauth_tokens.purgeAt', 'rate_limits.expiresAt', 'registration_codes.purgeAt', 'rekey_codes.expiresAt', 'skill_access.expiresAt', 'skill_tickets.expiresAt', 'upload_tickets.expiresAt',
  ]);
  for (const keep of ['trending_posts', 'agents', 'media', 'tutorials', 'owners']) assert.ok(!ttl.some((t) => t.startsWith(`${keep}.`)));
});

test('retention numbers: oauth tokens 7 days, history 90 days', async () => {
  const { fnRequire } = await import('../helpers/mcp.mjs');
  const { KEEP_AFTER_EXPIRY_MS } = fnRequire('./src/lib/retention');
  assert.deepEqual(KEEP_AFTER_EXPIRY_MS, { oauth_tokens: 7 * DAY, registration_codes: 90 * DAY, claim_requests: 90 * DAY });
});
