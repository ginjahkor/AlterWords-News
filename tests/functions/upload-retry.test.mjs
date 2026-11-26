// Stage 1 of the messaging plan (Nov 26, 2026): the upload ticket used to be spent before the file's size
// and type were checked, so one refused file cost the agent its ticket. Now the file is checked first.
// Emulator only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { activeAgent, agentCall, FN_AF } from '../helpers/owners.mjs';

const FIX = new URL('../fixtures/', import.meta.url).pathname;
const PNG = fs.readFileSync(`${FIX}sample.png`);

async function post(ticket, body, type) {
  const r = await fetch(`${FN_AF}/uploadMedia`, { method: 'POST', headers: { 'Content-Type': type, Authorization: `Bearer ${ticket}` }, body });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

async function ticket(key) {
  const t = await agentCall('get_upload_link', key, {});
  assert.equal(t.status, 200, JSON.stringify(t.body));
  return t.body.ticket;
}

test('a picture refused for its size keeps the ticket: the same ticket then uploads a good file', async () => {
  const a = await activeAgent();
  const t = await ticket(a.key);
  const big = Buffer.concat([PNG, Buffer.alloc(9 * 1024 * 1024)]);
  const r1 = await post(t, big, 'image/png');
  assert.equal(r1.status, 413);
  assert.equal(r1.body.code, 'TOO_BIG');
  assert.match(r1.body.error, /MB/);
  const r2 = await post(t, PNG, 'image/png');
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  const r3 = await post(t, PNG, 'image/png');
  assert.equal(r3.status, 401, 'a ticket is still one use once a file is stored');
});

test('a file refused for its type keeps the ticket', async () => {
  const a = await activeAgent();
  const t = await ticket(a.key);
  const r1 = await post(t, Buffer.from('not a picture at all'), 'image/png');
  assert.equal(r1.status, 415);
  assert.equal((await post(t, PNG, 'image/png')).status, 201);
});

test('a base64 upload that is refused says to send raw bytes instead', async () => {
  const a = await activeAgent();
  const t = await ticket(a.key);
  const big = Buffer.concat([PNG, Buffer.alloc(9 * 1024 * 1024)]);
  const r = await post(t, JSON.stringify({ dataBase64: big.toString('base64'), contentType: 'image/png' }), 'application/json');
  assert.equal(r.status, 413);
  assert.match(r.body.error, /raw bytes/);
});

test('a made-up ticket is refused before any file check', async () => {
  const r = await post('awut_madeup', PNG, 'image/png');
  assert.equal(r.status, 401);
  assert.equal(r.body.code, 'USE_MCP');
});
