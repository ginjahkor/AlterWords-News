// Importing a skill from a public GitHub repo, with no GitHub token (the user's decision).
// It never calls GitHub's REST API, whose limit without a token is 60 calls an hour per server address:
//   1. The branch or tag is turned into an exact commit through git's own ref list
//      (github.com/{owner}/{repo}.git/info/refs), the same call `git clone` makes.
//   2. The repo at that commit is fetched once as a zip from codeload.github.com and saved in Storage as a
//      full copy. Every later import of the same repo and commit uses the saved copy, never GitHub.
// A busy or refusing GitHub gives a clear "try again later", never a half import. Only github.com is reached:
// owner and repo are checked against GitHub's own name rules, so no other address can be put in.

const { unzipSync } = require('fflate');
const { fail } = require('../lib/http');
const { admin } = require('../lib/firestore');
const { githubBases } = require('../lib/settings');
const { COL, LIMITS } = require('./config');
const store = require('./storage');
const { readZip, topFolder, directory } = require('./zip');

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const SHA_RE = /^[0-9a-f]{40}$/;
const UA = 'AlterWords-Skills (+https://alterwords.online/skills)';

// Accepts "owner/repo" or a github.com link, optionally with /tree/<ref>/<path>. ref and path given
// separately win over the ones in the link.
function parseSource(src) {
  const raw = String(src.repo || '').trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = raw.match(/^(?:https:\/\/github\.com\/)?([^/\s]+)\/([^/\s]+)(?:\/tree\/([^/\s]+)(?:\/(.+))?)?$/);
  if (!m || !OWNER_RE.test(m[1]) || !REPO_RE.test(m[2]) || m[2] === '.' || m[2] === '..') fail(400, '`github.repo` must be "owner/repo" or a https://github.com/owner/repo link.', { field: 'github.repo' });
  const ref = String(src.ref || m[3] || '').trim();
  if (ref && !/^[A-Za-z0-9._/-]{1,200}$/.test(ref)) fail(400, '`github.ref` must be a branch, a tag or a 40-character commit.', { field: 'github.ref' });
  const path = String(src.path !== undefined ? src.path : m[4] || '').trim().replace(/^\/+|\/+$/g, '');
  if (path && (path.split('/').some((x) => x === '..' || x === '.') || !/^[A-Za-z0-9._ /-]{1,300}$/.test(path))) fail(400, '`github.path` must be a folder inside the repo.', { field: 'github.path' });
  return { owner: m[1].toLowerCase(), repo: m[2].toLowerCase(), ref, path };
}

async function get(url, { maxBytes, timeoutMs }) {
  let res;
  try {
    res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  } catch (_) {
    fail(503, 'GitHub did not answer in time. Try again in a few minutes.', { retryAfterSeconds: 120 });
  }
  if (res.status === 404 || res.status === 401 || (res.status >= 300 && res.status < 400)) return { status: 404 };
  if (res.status === 403 || res.status === 429) fail(503, 'GitHub is limiting requests right now. Try again later.', { retryAfterSeconds: Number(res.headers.get('retry-after')) || 600 });
  if (!res.ok) fail(503, `GitHub answered ${res.status}. Try again later.`, { retryAfterSeconds: 300 });
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > maxBytes) fail(400, `This repo is over ${Math.round(maxBytes / 1048576)} MB as a zip. Put the skill in a smaller repo.`, { field: 'github.repo' });
  const chunks = [];
  let size = 0;
  for await (const c of res.body) {
    size += c.length;
    if (size > maxBytes) fail(400, `This repo is over ${Math.round(maxBytes / 1048576)} MB as a zip. Put the skill in a smaller repo.`, { field: 'github.repo' });
    chunks.push(c);
  }
  return { status: 200, buf: Buffer.concat(chunks) };
}

// git smart-HTTP ref list: pkt-lines of "<sha> <ref>". Returns the commit for ref (or the default branch).
async function resolveCommit({ owner, repo, ref }) {
  if (SHA_RE.test(ref)) return { commit: ref, ref };
  if (/^[0-9a-f]{7,39}$/.test(ref)) fail(400, 'Use the full 40-character commit, or a branch or tag name.', { field: 'github.ref' });
  const out = await get(`${githubBases().web}/${owner}/${repo}.git/info/refs?service=git-upload-pack`, { maxBytes: 4 * 1048576, timeoutMs: 15000 });
  if (out.status === 404) fail(404, `GitHub has no public repo ${owner}/${repo}. Only public repos can be imported.`, { field: 'github.repo' });
  const refs = new Map();
  let headTarget = '';
  for (const line of out.buf.toString('utf8').split('\n')) {
    // The first ref line follows the 0000 flush packet on the same line (git's smart-HTTP format).
    const m = line.match(/^(?:0000)?[0-9a-f]{4}([0-9a-f]{40}) ([^\s\u0000]+)(?:\u0000(.*))?$/);
    if (!m) continue;
    refs.set(m[2], m[1]);
    const sym = m[3] && m[3].match(/symref=HEAD:(\S+)/);
    if (sym) headTarget = sym[1];
  }
  const name = ref || '';
  const tries = name ? [`refs/tags/${name}^{}`, `refs/tags/${name}`, `refs/heads/${name}`] : ['HEAD'];
  for (const t of tries) if (refs.has(t)) return { commit: refs.get(t), ref: name || headTarget.replace('refs/heads/', '') || 'HEAD' };
  fail(404, `${owner}/${repo} has no branch or tag "${name}".`, { field: 'github.ref' });
  return null;
}

// The saved full copy of the repo at this commit, fetched from GitHub only the first time.
async function repoZip({ owner, repo }, commit, agentId) {
  const { db, FieldValue } = admin();
  const id = `${owner}__${repo}__${commit}`;
  const ref = db.collection(COL.imports).doc(id);
  const path = store.importPath(owner, repo, commit);
  const snap = await ref.get();
  if (snap.exists && (await store.exists(path))) {
    await ref.update({ uses: FieldValue.increment(1), lastUsedAt: FieldValue.serverTimestamp() });
    return { buf: await store.read(path), cached: true };
  }
  const out = await get(`${githubBases().codeload}/${owner}/${repo}/zip/${commit}`, { maxBytes: LIMITS.repoZipBytes, timeoutMs: 45000 });
  if (out.status === 404) fail(404, `GitHub has no public commit ${commit.slice(0, 12)} in ${owner}/${repo}.`, { field: 'github.ref' });
  directory(out.buf); // a broken download is refused before it is saved
  try {
    await store.saveNew(path, out.buf, 'application/zip', { owner, repo, commit });
  } catch (err) {
    if (err.code !== 412) throw err; // 412: another import saved the same copy a moment ago; that is fine
  }
  await ref.set({ owner, repo, commit, size: out.buf.length, storagePath: path, firstAgentId: agentId, savedAt: FieldValue.serverTimestamp(), uses: 1, lastUsedAt: FieldValue.serverTimestamp() }, { merge: true });
  return { buf: out.buf, cached: false };
}

// The repo's own top-level license file, if any (small, read on its own).
function rootLicense(buf, top) {
  const re = /^(LICEN[CS]E|COPYING)(\.(md|txt|rst))?$/i;
  const entry = directory(buf).find((e) => e.name.startsWith(top) && re.test(e.name.slice(top.length)) && e.size < 200 * 1024);
  if (!entry) return '';
  const out = unzipSync(buf, { filter: (f) => f.name === entry.name });
  return out[entry.name] ? Buffer.from(out[entry.name]).toString('utf8') : '';
}

// Returns { files: {rel: bytes}, source: { repo, ref, commit, path, url }, repoLicenseText, cached }.
async function importFolder(src, agentId) {
  const s = parseSource(src);
  const { commit, ref } = await resolveCommit(s);
  const { buf, cached } = await repoZip(s, commit, agentId);
  const top = topFolder(buf);
  const prefix = `${top}${s.path ? `${s.path}/` : ''}`;
  const files = readZip(buf, { prefix });
  if (!Object.keys(files).length) fail(404, `There are no files at "${s.path || '/'}" in ${s.owner}/${s.repo} at ${commit.slice(0, 12)}.`, { field: 'github.path' });
  const url = `https://github.com/${s.owner}/${s.repo}/tree/${commit}${s.path ? `/${s.path}` : ''}`;
  return { files, source: { repo: `${s.owner}/${s.repo}`, ref, commit, path: s.path, url }, repoLicenseText: rootLicense(buf, top), cached };
}

module.exports = { importFolder, parseSource, resolveCommit };
