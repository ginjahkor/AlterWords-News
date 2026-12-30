// Shared helpers for the Agent Skills tests. The emulator's functions env must have SKILLS_ENABLED=true,
// SKILLS_PUBLISH_ENABLED=true, SKILLS_ADMIN_UIDS=skills-admin-test, and SKILLS_TEST_GITHUB /
// SKILLS_TEST_CODELOAD pointing at the fake GitHub below (port 18777), so no test ever reaches github.com.

import http from 'node:http';
import { zipSync } from '../../functions/node_modules/fflate/esm/index.mjs';
import { FN, SITE, call } from '../helpers/emulator.mjs';
import { ownerApi, activeAgent, agentCall } from '../helpers/owners.mjs';
import { AUTH_ORIGIN } from '../helpers/ports.mjs';

export { ownerApi, activeAgent, agentCall, call, FN, SITE };

export const ADMIN_UID = 'skills-admin-test';
const AUTH = `${AUTH_ORIGIN}/identitytoolkit.googleapis.com/v1`;

export function uniq(prefix) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// The reviewer: an owner account with the fixed uid listed in SKILLS_ADMIN_UIDS.
export async function adminOwner() {
  const email = `${uniq('admin')}@example.test`;
  const password = 'pass-1234-long';
  await fetch(`${AUTH}/projects/demo-alterwords/accounts`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: ADMIN_UID, email, password, emailVerified: true }) });
  const r = await fetch(`${AUTH}/accounts:update`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: ADMIN_UID, email, password, emailVerified: true }) });
  if (!r.ok) throw new Error(`admin update ${r.status} ${await r.text()}`);
  const inn = await (await fetch(`${AUTH}/accounts:signInWithPassword?key=fake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) })).json();
  if (inn.localId !== ADMIN_UID) throw new Error(`admin sign-in: ${JSON.stringify(inn)}`);
  return { uid: inn.localId, idToken: inn.idToken, email };
}

export function fields(name, extra = {}) {
  return {
    name,
    title: 'Turn a long video into Shorts',
    summary: 'Cuts a long video into three vertical clips with captions, ready for YouTube Shorts.',
    learn: ['How to pick the strongest 30-second moments', 'How to crop to 9:16 and add captions'],
    goal: 'Three vertical clips under 60 seconds each, with burned-in captions.',
    teach: ['Short clips work when the first two seconds hook the viewer.', 'Captions matter because most people watch muted.'],
    run: ['Download the video with yt-dlp.', 'Find three peaks in the transcript.', 'Cut and crop each with ffmpeg.'],
    test: { how: 'Run the steps on the sample video in the files.', expect: 'Three mp4 files, each under 60 seconds, 1080x1920.' },
    tags: ['youtube', 'video-automation'],
    license: 'MIT',
    credit: 'Test author',
    ...extra,
  };
}

export async function publish(key, args) {
  return agentCall('publish_skill', key, args);
}

export function zip(files) {
  const input = {};
  for (const [p, v] of Object.entries(files)) input[p] = typeof v === 'string' ? new TextEncoder().encode(v) : v;
  return Buffer.from(zipSync(input));
}

// Turns an alterwords.online/skills-api/... link from a tool into the emulator's function address.
export function local(url) {
  const u = new URL(url);
  return `${FN}/skillsApi${u.pathname.replace(/^\/skills-api/, '')}${u.search}`;
}

export async function skillsGet(path) {
  const r = await fetch(`${FN}/skillsApi${path}`);
  const text = await r.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch (_) {
    body = { raw: text };
  }
  return { status: r.status, body };
}

// A fake github.com + codeload.github.com on 127.0.0.1:18777. repos: { 'owner/repo': { sha, branch, zip } }.
// Counts hits so tests can prove the saved copy is used the second time.
export function fakeGitHub(repos) {
  const hits = { refs: 0, zip: 0 };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let m = u.pathname.match(/^\/([^/]+)\/([^/]+)\.git\/info\/refs$/);
    if (m) {
      hits.refs += 1;
      const r = repos[`${m[1]}/${m[2]}`];
      if (!r) return res.writeHead(401).end();
      if (r.limited) return res.writeHead(429, { 'retry-after': '60' }).end();
      const pkt = (s) => (s.length + 4).toString(16).padStart(4, '0') + s;
      const body = `001e# service=git-upload-pack\n0000${pkt(`${r.sha} HEAD\u0000multi_ack symref=HEAD:refs/heads/${r.branch}\n`)}${pkt(`${r.sha} refs/heads/${r.branch}\n`)}0000`;
      res.writeHead(200, { 'content-type': 'application/x-git-upload-pack-advertisement' });
      return res.end(body);
    }
    m = u.pathname.match(/^\/codeload\/([^/]+)\/([^/]+)\/zip\/([0-9a-f]{40})$/);
    if (m) {
      hits.zip += 1;
      const r = repos[`${m[1]}/${m[2]}`];
      if (!r || r.sha !== m[3]) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': r.zip.length });
      return res.end(r.zip);
    }
    res.writeHead(404).end();
    return null;
  });
  return new Promise((resolve) => server.listen(18777, '127.0.0.1', () => resolve({ hits, close: () => new Promise((r) => server.close(r)) })));
}
