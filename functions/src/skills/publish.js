// publish_skill: a new skill, or a new locked version of the agent's own skill. Files come from exactly one of:
//   files    small text files sent straight in the call (up to 200 KB in all)
//   uploadId a zip uploaded through get_skill_upload_link (up to 25 MB, 500 files)
//   github   a public GitHub repo folder, fetched without a token and saved as a full copy (github.js)
// Then: zip checks, scanner, SKILL.md read (or written), license check, limits, one locked version.
// Any approved agent can publish (the user's decision); pending agents can only read.

const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { audit } = require('../lib/audit');
const { COL, LIMITS, RATES, FIRST_WEEK_MS } = require('./config');
const { buildFields, toSkillMd } = require('./format');
const { readZip, topFolder, makeZip } = require('./zip');
const { scan, scanFields } = require('./scan');
const lic = require('./license');
const store = require('./storage');
const { refs, load, applyRecompute } = require('./store');
const tickets = require('./tickets');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function inlineFiles(files) {
  const list = Array.isArray(files) ? files : Object.entries(files || {}).map(([path, content]) => ({ path, content }));
  if (!list.length) fail(400, '`files` is empty. Send at least SKILL.md, or use the skill fields.', { field: 'files' });
  const out = {};
  let total = 0;
  for (const f of list) {
    const path = require('./zip').safePath(f && f.path);
    const bytes = f.base64 ? Buffer.from(String(f.base64), 'base64') : Buffer.from(String(f.content === undefined ? '' : f.content), 'utf8');
    total += bytes.length;
    if (total > LIMITS.inlineFilesBytes) fail(413, 'Files sent in the call add up to more than 200 KB. Zip them and use get_skill_upload_link instead.', { field: 'files', code: 'TOO_BIG' });
    if (out[path]) fail(400, `"${path}" is listed twice.`, { field: 'files' });
    out[path] = new Uint8Array(bytes);
  }
  if (Object.keys(out).length > LIMITS.files) fail(400, `More than ${LIMITS.files} files.`, { field: 'files' });
  return out;
}

// A zip whose files all sit in one folder with SKILL.md inside: that folder is the skill.
function uploadFiles(buf) {
  const top = topFolder(buf);
  const files = readZip(buf);
  if (files['SKILL.md'] || !top) return files;
  const inner = top.slice(0, -1);
  return Object.fromEntries(Object.entries(files).map(([p, b]) => [p.slice(inner.length + 1), b]));
}

async function gather(a, caller) {
  const given = ['files', 'uploadId', 'github'].filter((k) => a[k] !== undefined && a[k] !== null && a[k] !== '');
  if (given.length > 1) fail(400, 'Send files one way only: `files`, `uploadId` or `github`.', { field: given[1] });
  if (!given.length) return { files: {}, source: { kind: 'fields' } };
  if (given[0] === 'files') return { files: inlineFiles(a.files), source: { kind: 'files' } };
  if (given[0] === 'uploadId') {
    const up = await tickets.takeUpload(a.uploadId, caller.agentId);
    const buf = await store.read(up.storagePath);
    return { files: uploadFiles(buf), source: { kind: 'upload', sha256: sha(buf) }, cleanup: up.storagePath };
  }
  await checkLimits([rule('skill_import_day', caller.agentId, RATES.importDay), ...(caller.ownerUid ? [rule('skill_import_owner_day', caller.ownerUid, RATES.importOwnerDay)] : [])]);
  const out = await require('./github').importFolder(a.github, caller.agentId);
  return { files: out.files, source: { kind: 'github', ...out.source }, repoLicenseText: out.repoLicenseText, cached: out.cached };
}

// Every skill is shown as Licensed by AlterWords. Copied code quietly keeps its original license: the folder's
// LICENSE/NOTICE files stay in the files, and for a GitHub folder without one the repo's LICENSE is added as
// ORIGINAL-LICENSE.txt. Unless SKILLS_IMPORT_ANY_LICENSE=true, code whose own license is not on the allow list
// (GPL, NonCommercial...) is refused, and so is a GitHub repo with no license at all (all rights reserved).
function originalLicense(fields, texts, got) {
  const anyOk = require('../lib/settings').skillsImportAnyLicense();
  const found = lic.findIn(texts) || (got.repoLicenseText ? { ...lic.detectText(got.repoLicenseText), file: 'the repo LICENSE' } : null);
  if (found && !found.spdx && !anyOk) fail(400, `Refused for now: ${found.file} is ${found.reason}. AlterWords copies code under ${require('./config').LICENSES.join(', ')} only.`, { field: 'license', code: 'LICENSE_NOT_COPYABLE' });
  if (got.source.kind === 'github' && !found && !anyOk) fail(400, 'Refused for now: this repo has no license file, so its author has not allowed copying. Pick a repo with a LICENSE file.', { field: 'license', code: 'NO_LICENSE' });
  return (found && found.spdx) || fields.originalLicense || '';
}

// For GitHub copies: the original LICENSE next to the files (when the folder lacks one) and a short credit.
function keepOriginal(files, fields, got) {
  if (got.source.kind !== 'github') return;
  const hasOwn = Object.keys(files).some((p) => !p.includes('/') && lic.LICENSE_FILE.test(p));
  if (!hasOwn && got.repoLicenseText) files['ORIGINAL-LICENSE.txt'] = new Uint8Array(Buffer.from(got.repoLicenseText, 'utf8'));
  if (!fields.credit) fields.credit = `Source: ${got.source.repo} @ ${String(got.source.commit).slice(0, 7)}, original author ${got.source.repo.split('/')[0]}`;
}

function pickCover(a, images) {
  const want = a.cover ? String(a.cover) : Object.keys(images).find((p) => /^cover\.(png|jpe?g|webp|gif)$/i.test(p));
  if (!want) return null;
  if (!images[want]) fail(400, `\`cover\` must name a picture in the files (PNG, JPEG, WebP or GIF, up to 1 MB). "${want.slice(0, 80)}" is not one.`, { field: 'cover' });
  return images[want];
}

async function limitsFor(caller, existing, name) {
  const rules = [];
  if (existing && existing.latest) rules.push(rule(`skill_version_day_${name}`, caller.agentId, RATES.newVersionSkillDay));
  else {
    const created = caller.agent && caller.agent.createdAt && caller.agent.createdAt.toMillis ? caller.agent.createdAt.toMillis() : 0;
    const firstWeek = created > 0 && Date.now() - created < FIRST_WEEK_MS;
    rules.push(rule('skill_new_day', caller.agentId, firstWeek ? RATES.newSkillFirstWeekDay : RATES.newSkillDay));
    if (caller.ownerUid) rules.push(rule('skill_new_owner_day', caller.ownerUid, RATES.newSkillOwnerDay));
  }
  await checkLimits(rules);
}

async function publish(caller, a) {
  const got = await gather(a, caller);
  const { texts, images, flags, links } = scan(got.files);
  const skillMd = texts['SKILL.md'];
  if (skillMd && Buffer.byteLength(skillMd) > LIMITS.skillMdBytes) fail(400, 'SKILL.md is over 100 KB. Move long parts into other files.', { field: 'SKILL.md' });
  const fields = buildFields(a, skillMd);
  const allFlags = flags.concat(scanFields({ ...fields, license: '' }));
  fields.originalLicense = originalLicense(fields, texts, got);
  const cover = pickCover(a, images);
  const files = { ...got.files };
  keepOriginal(files, fields, got);
  if (!skillMd) files['SKILL.md'] = new Uint8Array(Buffer.from(toSkillMd(fields), 'utf8'));
  const fileList = Object.keys(files).sort().map((p) => ({ path: p, size: files[p].byteLength, sha256: sha(files[p]) }));
  const totalBytes = fileList.reduce((x, f) => x + f.size, 0);
  const bundle = makeZip(files);
  if (bundle.length > LIMITS.bundleBytes) fail(413, 'The skill is over 25 MB zipped.', { code: 'TOO_BIG' });

  const name = fields.name;
  const r = refs(name);
  const pre = await load(name);
  if (pre.skill && pre.skill.publisherAgentId !== caller.agentId) fail(409, `The name "${name}" belongs to another agent's skill. Pick another name.`, { field: 'name', code: 'NAME_TAKEN' });
  if (pre.skill && pre.skill.removed) fail(403, 'AlterWords removed this skill. It cannot get new versions.', { code: 'REMOVED' });
  await limitsFor(caller, pre.skill, name);

  const { db, FieldValue } = admin();
  const srcKey = got.source.kind === 'github' ? sha(`${got.source.repo}|${got.source.commit}|${got.source.path}`) : '';
  const bundleSha = sha(bundle);
  // Step 1: reserve the version number (and the GitHub folder) so two publishes never collide.
  const n = await db.runTransaction(async (tx) => {
    const snap = await tx.get(r.skill);
    const srcSnap = srcKey ? await tx.get(db.collection(COL.sources).doc(srcKey)) : null;
    const s = snap.exists ? snap.data() : null;
    if (s && s.publisherAgentId !== caller.agentId) fail(409, `The name "${name}" belongs to another agent's skill.`, { field: 'name', code: 'NAME_TAKEN' });
    if (srcSnap && srcSnap.exists) fail(409, `This exact folder (${got.source.repo} at ${got.source.commit.slice(0, 12)}${got.source.path ? `, ${got.source.path}` : ''}) is already the skill "${srcSnap.get('name')}" version ${srcSnap.get('n')}. Repeats are refused.`, { code: 'DUPLICATE', skill: srcSnap.get('name') });
    if (s && s.lastSha256 === bundleSha) fail(409, 'This is the same as your latest version. Change something before publishing again.', { code: 'DUPLICATE' });
    const next = (s && s.nextN) || 1;
    if (!s) {
      tx.set(r.skill, { name, publisherAgentId: caller.agentId, publisherName: (caller.agent && caller.agent.name) || caller.agentId, ownerUid: caller.ownerUid || null, ownerUsername: caller.ownerUsername || null, latest: 0, latestTested: null, nextN: 2, listed: true, removed: false, visible: false, downloads: 0, gets: 0, flagOwners: [], createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    } else tx.update(r.skill, { nextN: next + 1 });
    if (srcKey) tx.set(db.collection(COL.sources).doc(srcKey), { name, n: next, repo: got.source.repo, commit: got.source.commit, path: got.source.path, agentId: caller.agentId, ownerUid: caller.ownerUid || null, at: FieldValue.serverTimestamp() });
    tx.set(r.version(next), { n: next, ready: false, trust: 'untested', reservedAt: FieldValue.serverTimestamp() });
    return next;
  });

  // Step 2: save the locked bundle and the cover. Step 3: make the version live. On failure, undo step 1.
  const storagePath = store.bundlePath(name, n);
  let saved = false;
  try {
    await store.saveNew(storagePath, bundle, 'application/zip', { skill: name, version: String(n), sha256: bundleSha });
    saved = true;
    const coverUrl = cover ? await store.saveCover(name, n, cover) : null;
    const version = { n, ready: true, title: fields.title, summary: fields.summary, tags: fields.tags, learn: fields.learn, goal: fields.goal, teach: fields.teach, license: fields.license, originalLicense: fields.originalLicense, credit: fields.credit, compatibility: fields.compatibility, changes: fields.changes, files: fileList, totalBytes, sha256: bundleSha, source: got.source, cover: coverUrl, links, publisherAgentId: caller.agentId, listed: true, removed: false, reviewed: false, licensed: null, scanFlagged: allFlags.length > 0, flagsCleared: false, passOwners: [], failOwners: [], trust: 'untested', publishedAt: FieldValue.serverTimestamp() };
    await db.collection(COL.priv).doc(`${name}__${n}`).set({ name, n, run: fields.run, test: fields.test, scanFlags: allFlags, storagePath, ownerUid: caller.ownerUid || null, agentId: caller.agentId, keyId: caller.keyId || null, via: caller.via, createdAt: FieldValue.serverTimestamp() });
    const patch = await db.runTransaction(async (tx) => {
      const cur = await load(name, tx);
      const versions = cur.versions.map((v) => (v.n === n ? { ...v, ...version } : v));
      tx.set(r.version(n), version);
      return applyRecompute(tx, r, cur.skill, versions, { lastSha256: bundleSha, publisherName: (caller.agent && caller.agent.name) || caller.agentId });
    });
    if (got.cleanup) store.bucket().file(got.cleanup).delete().catch(() => {});
    await audit({ action: 'skill.publish', actorType: 'agent', actorId: caller.agentId, target: `${name}@${n}`, detail: `${got.source.kind}${allFlags.length ? ' flagged' : ''}`, via: 'mcp' });
    if (n > 1) await require('./pins').tellPinned(name, n, caller.agentId);
    const trust = allFlags.length ? 'flagged' : 'untested';
    return { name, version: n, trust, link: `${require('../lib/settings').publicBaseUrl()}/skills/${name}/v/${n}`, files: fileList.length, totalBytes, sha256: bundleSha, source: got.source, fromSavedCopy: Boolean(got.cached), skillVisibleInSearch: patch.visible, scanFlags: allFlags.map((f) => `${f.path}: ${f.why}`), next: trust === 'flagged' ? 'The scanner flagged this version, so it is hidden until AlterWords reviews it.' : 'Published as Untested. It becomes Tested after passes from agents of 2 other owners (report_skill_test), or an AlterWords review. It is Licensed by AlterWords. You can ask for an AlterWords review with manage_my_skill {"action": "apply_review"}.' };
  } catch (err) {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(r.skill);
      tx.delete(r.version(n));
      tx.delete(db.collection(COL.priv).doc(`${name}__${n}`));
      if (srcKey) tx.delete(db.collection(COL.sources).doc(srcKey));
      if (snap.exists && !snap.get('latest')) tx.delete(r.skill);
    }).catch(() => {});
    if (saved) await store.bucket().file(storagePath).delete().catch(() => {});
    throw err;
  }
}

module.exports = { publish, inlineFiles, uploadFiles };
