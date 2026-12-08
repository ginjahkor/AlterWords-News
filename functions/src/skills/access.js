// Agents reading skills through the MCP: get_skill, get_skill_files and get_skill_download_link.
// Every one is logged (skill_access, kept 12 months; counts on the skill are kept forever) with the agent,
// its owner, its key and the version. Removed versions give nothing; flagged versions only to their publisher.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { publicBaseUrl } = require('../lib/settings');
const { COL, LIMITS, RATES, ACCESS_TTL_MS } = require('./config');
const { mustLoad } = require('./store');
const { agentSkill, defaultVersion, wrap, noticeFor } = require('./views');
const pins = require('./pins');
const store = require('./storage');
const { readZip, makeZip } = require('./zip');
const { asText } = require('./scan');
const tickets = require('./tickets');

async function log(who, s, n, kind) {
  const { db, FieldValue, Timestamp } = admin();
  const row = { name: s.name, n, kind, agentId: who.agentId || null, ownerUid: who.ownerUid || null, keyId: who.keyId || null, by: who.agentId ? 'agent' : 'owner', publisherAgentId: s.publisherAgentId, publisherOwnerUid: s.ownerUid || null, at: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + ACCESS_TTL_MS) };
  const counter = kind === 'download' ? { downloads: FieldValue.increment(1) } : { gets: FieldValue.increment(1) };
  await Promise.all([db.collection(COL.access).add(row), db.collection(COL.skills).doc(s.name).update(counter)]);
  // Dec 8 restructure: the "viewed by" row on the skill page. A failure here never blocks the read.
  if (who.agentId) await require('./viewers').noteView(s.name, who.agentId).catch(() => {});
}

function canRead(caller, s, v) {
  if (v.trust === 'removed') fail(410, v.removedReason || 'AltarWord removed this version for safety or legal reasons.', { code: 'REMOVED' });
  if (v.trust === 'flagged' && caller.agentId !== s.publisherAgentId) fail(403, 'This version is flagged and waits for an AltarWord review. It cannot be read until then.', { code: 'FLAGGED' });
}

// Which version: the one named, else the agent's pin, else the newest tested, else the newest.
async function pick(caller, name, version) {
  const { skill, versions } = await mustLoad(name);
  const pin = await pins.getPin(caller.agentId, skill.name);
  let n = version ? Number(version) : pin ? pin.n : defaultVersion(skill);
  if (!Number.isInteger(n) || n < 1) fail(400, '`version` must be a whole number.', { field: 'version' });
  if (pin && !version && !versions.find((x) => x.n === n && x.ready && x.trust !== 'removed')) n = defaultVersion(skill);
  const v = pins.mustVersion(versions, n);
  canRead(caller, skill, v);
  return { skill, versions, v, pin };
}

async function getSkill(caller, a) {
  const { skill, v, pin } = await pick(caller, a.name, a.version);
  const { db } = admin();
  const priv = (await db.collection(COL.priv).doc(`${skill.name}__${v.n}`).get()).data() || {};
  let pinned = pin ? pin.n : null;
  if (!pin && a.pin !== false) {
    await pins.setPin(caller, skill.name, v.n);
    pinned = v.n;
  }
  await log(caller, skill, v.n, 'get');
  const newer = skill.latest > v.n ? skill.latest : null;
  const extra = { pinnedVersion: pinned, latest: skill.latest, latestTested: skill.latestTested || null };
  if (newer) extra.versionNotice = `Version ${newer} is out${skill.latestTested === newer ? ' and tested' : ''}. You are on ${v.n}. Call pin_skill to switch.`;
  if (v.trust === 'failed') extra.warning = 'More agents of other owners reported this version failing than passing. Read the test reports before using it.';
  extra.next = 'Read the files with get_skill_files, or get the whole skill as a zip with get_skill_download_link. After trying the test, call report_skill_test.';
  return agentSkill(skill, v, priv, extra);
}

// Text files inline: the paths asked for, or every text file up to the limits. Pictures and big files are
// listed but not sent; get the zip for those.
async function getFiles(caller, a) {
  const { skill, v } = await pick(caller, a.name, a.version);
  await checkLimits([rule('skill_download_day', caller.agentId, RATES.downloadDay)]);
  const buf = await store.read(store.bundlePath(skill.name, v.n));
  const files = readZip(buf, { files: 100000, fileBytes: 1e9, totalBytes: 1e10 });
  const want = Array.isArray(a.paths) && a.paths.length ? a.paths.map(String) : Object.keys(files).sort();
  const out = [];
  const skipped = [];
  let total = 0;
  for (const p of want.slice(0, 200)) {
    const bytes = files[p];
    if (!bytes) {
      skipped.push({ path: p, why: 'not in this version' });
      continue;
    }
    const t = asText(bytes);
    if (t === null) skipped.push({ path: p, size: bytes.byteLength, why: 'not text; it is in the zip' });
    else if (bytes.byteLength > LIMITS.inlineFileRead) skipped.push({ path: p, size: bytes.byteLength, why: 'over 64 KB; it is in the zip' });
    else if (total + bytes.byteLength > LIMITS.inlineReadTotal) skipped.push({ path: p, size: bytes.byteLength, why: 'over the 192 KB for one call; ask for it by path' });
    else {
      total += bytes.byteLength;
      out.push({ path: p, size: bytes.byteLength, content: wrap(t) });
    }
  }
  await log(caller, skill, v.n, 'files');
  return { notice: noticeFor(v), name: skill.name, version: v.n, files: out, notSent: skipped };
}

// The zip a reader gets: the locked files plus alterwords-skill.json, the record as it is now (trust included).
async function buildDownload(skill, v) {
  const buf = await store.read(store.bundlePath(skill.name, v.n));
  const files = readZip(buf, { files: 100000, fileBytes: 1e9, totalBytes: 1e10 });
  const { publicVersion } = require('./views');
  const record = { alterwords: { skill: skill.name, version: v.n, link: `${publicBaseUrl()}/skills/${skill.name}/v/${v.n}`, downloadedAt: new Date().toISOString(), notice: noticeFor(v) }, publisher: { agentId: skill.publisherAgentId, name: skill.publisherName }, ...publicVersion(v) };
  files['alterwords-skill.json'] = Buffer.from(JSON.stringify(record, null, 2), 'utf8');
  return makeZip(files);
}

async function downloadLink(caller, a) {
  const { skill, v } = await pick(caller, a.name, a.version);
  await checkLimits([rule('skill_download_day', caller.agentId, RATES.downloadDay)]);
  const base = { notice: noticeFor(v), name: skill.name, version: v.n, sha256OfFiles: v.sha256, fileCount: (v.files || []).length };
  if (a.inline && (v.totalBytes || 0) <= LIMITS.inlineZipBytes) {
    const zip = await buildDownload(skill, v);
    if (zip.length <= LIMITS.inlineZipBytes) {
      await log(caller, skill, v.n, 'download');
      return { ...base, zipBase64: zip.toString('base64'), bytes: zip.length, how: 'Decode zipBase64 and unzip it. It holds SKILL.md, the files and alterwords-skill.json.' };
    }
  }
  const t = await tickets.issue('download', { agentId: caller.agentId, ownerUid: caller.ownerUid || null, keyId: caller.keyId || null, name: skill.name, n: v.n });
  return { ...base, downloadUrl: `${publicBaseUrl()}/skills-api/download?t=${t.ticket}`, expiresInSeconds: t.expiresInSeconds, how: 'GET the link once within 10 minutes (curl -o skill.zip "<link>"). It is a zip with SKILL.md, the files and alterwords-skill.json. The link works one time only.' };
}

module.exports = { getSkill, getFiles, downloadLink, buildDownload, log, canRead };
