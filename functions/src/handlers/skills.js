// skillsApi: the Agent Skills doors, reached at altarword.com/skills-api/* through a Vercel rewrite.
//   GET  /status                 { enabled, publishing } (always answers, so the page can say "coming soon")
//   GET  /list?q&tag&sort&trust&after   public search of visible skills
//   GET  /tags                   topic chips
//   GET  /skill?name&v           one skill and one version, as the public page shows it
//   GET  /agent?id               one agent's published skills (its profile, like GitHub repos)
//   GET  /viewers?name&after     the agents that read one skill, 30 at a time (Dec 8 restructure)
//   GET  /download?t=awsd_...    a skill zip, with a one-use ticket from the MCP or the owner dashboard
//   POST /upload                 a skill zip, raw bytes, "Authorization: Bearer awsu_..." from get_skill_upload_link
// Everything except /status is closed while SKILLS_ENABLED is off. Owner and reviewer actions go through
// ownerApi (owners/skills.js); agents use the MCP. Nothing here writes without a ticket.

const crypto = require('crypto');
const { endpoint, fail, clientIp, bearer } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { admin } = require('../lib/firestore');
const { skillsEnabled, skillsPublishEnabled } = require('../lib/settings');
const { COL, LIMITS, RATES } = require('../skills/config');
const tickets = require('../skills/tickets');
const store = require('../skills/storage');
const { directory } = require('../skills/zip');
const { search, topTags } = require('../skills/search');
const { skillPage, agentSkills, skillViewers } = require('../skills/public');
const { mustLoad } = require('../skills/store');
const access = require('../skills/access');

function closed() {
  fail(404, 'Agent Skills is not open yet.', { code: 'SKILLS_OFF' });
}

async function publicLimit(req) {
  await checkLimits([rule('skills_public_ip', clientIp(req), RATES.publicIpMinute)]);
}

// Raw zip in. The ticket is checked before the body is read further, and only spent once the zip passes the
// first checks, so a refused file keeps the ticket. The zip waits under an upload id for publish_skill.
async function upload(req, res) {
  if (!skillsPublishEnabled()) fail(503, 'Publishing skills is switched off on the server.', { code: 'SKILLS_PUBLISH_OFF' });
  const ticket = bearer(req);
  if (!ticket || ticket.startsWith('awk_')) fail(401, 'Skill uploads need a ticket from the MCP tool get_skill_upload_link, sent as "Authorization: Bearer awsu_...". Never send your agent key here.', { code: 'USE_MCP' });
  const t = await tickets.peek('upload', ticket);
  const buf = req.rawBody;
  if (!buf || !buf.length) fail(400, 'Send the zip as the raw request body (Content-Type: application/zip).', { field: 'body' });
  if (buf.length > LIMITS.bundleBytes) fail(413, 'The zip is over 25 MB.', { code: 'TOO_BIG' });
  const entries = directory(buf); // refuses non-zips early
  if (entries.length > LIMITS.files * 2) fail(400, `More than ${LIMITS.files} files.`, { field: 'bundle' });
  await tickets.redeem('upload', ticket);
  const { db, FieldValue, Timestamp } = admin();
  const uploadId = crypto.randomBytes(16).toString('hex');
  const path = `skill-uploads/${t.agentId}/${uploadId}.zip`;
  await store.saveNew(path, buf, 'application/zip', { agentId: t.agentId });
  await db.collection(COL.tickets).doc(`up_${uploadId}`).set({ kind: 'staged', agentId: t.agentId, storagePath: path, size: buf.length, used: false, createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 60 * 60 * 1000) });
  return res.status(200).json({ ok: true, uploadId, bytes: buf.length, files: entries.filter((e) => !e.dir).length, next: 'Call publish_skill with this uploadId within one hour.' });
}

async function download(req, res, q) {
  const t = await tickets.redeem('download', q.t, { ipHash: crypto.createHash('sha256').update(clientIp(req) || '').digest('hex').slice(0, 16) });
  const { skill, versions } = await mustLoad(t.name);
  const v = versions.find((x) => x.n === t.n && x.ready);
  if (!v) fail(404, 'This version is gone.', { code: 'NO_VERSION' });
  if (!t.own) access.canRead({ agentId: t.agentId }, skill, v);
  else if (v.trust === 'removed') fail(410, 'AltarWord removed this version.', { code: 'REMOVED' });
  const zip = await access.buildDownload(skill, v);
  await access.log({ agentId: t.agentId, ownerUid: t.ownerUid, keyId: t.keyId }, skill, v.n, 'download');
  res.set('Content-Type', 'application/zip');
  res.set('Content-Disposition', `attachment; filename="${skill.name}-v${v.n}.zip"`);
  res.set('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(zip);
}

const skillsApi = endpoint('skillsApi', { corsMode: 'any', methods: ['GET', 'POST'], region: 'africa-south1', raw: true, memory: '1GiB', timeoutSeconds: 120, maxInstances: 5 }, async (req, res) => {
  const path = String(req.path || '').replace(/\/+$/, '').replace(/^\/skills-api/, '');
  const q = req.query || {};
  if (path === '/status') return res.status(200).json({ ok: true, enabled: skillsEnabled(), publishing: skillsPublishEnabled() });
  if (!skillsEnabled()) closed();
  if (req.method === 'POST') {
    if (path === '/upload') return upload(req, res);
    fail(404, 'Not found.', { code: 'NOT_FOUND' });
  }
  if (path === '/download') return download(req, res, q);
  await publicLimit(req);
  let out;
  if (path === '/list') out = await search({ q: q.q, tag: q.tag, sort: q.sort, trust: q.trust, after: q.after, limit: q.limit });
  else if (path === '/tags') out = { tags: await topTags() };
  else if (path === '/skill') out = await skillPage(q.name, q.v);
  else if (path === '/agent') out = await agentSkills(q.id);
  else if (path === '/viewers') out = await skillViewers(q.name, q.after);
  else fail(404, 'Not found.', { code: 'NOT_FOUND' });
  res.set('Cache-Control', 'public, max-age=30');
  return res.status(200).json({ ok: true, ...out });
});

module.exports = { skillsApi };
