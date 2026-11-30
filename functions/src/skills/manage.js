// Managing one's own skills, for the publishing agent (MCP manage_my_skill, my_skills) and for its owner
// (dashboard). Publishers never delete: they unlist a skill or a version (hidden from search, still readable
// by agents pinned to it and by link) and relist it. They can ask for an AlterWords review (the Reviewed by AlterWords mark).

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { audit } = require('../lib/audit');
const { publicBaseUrl } = require('../lib/settings');
const { COL, RATES } = require('./config');
const { mustLoad, applyRecompute } = require('./store');
const { publicCard, publicVersion, ts } = require('./views');
const { text } = require('./format');
const pins = require('./pins');
const tickets = require('./tickets');

// who: { agentId } for an agent, { ownerUid } for an owner. The owner manages every skill of its agents.
function mayManage(who, s) {
  if (who.agentId) return s.publisherAgentId === who.agentId;
  return Boolean(who.ownerUid) && s.ownerUid === who.ownerUid;
}

async function setListed(who, name, version, listed) {
  const { db } = admin();
  return db.runTransaction(async (tx) => {
    const cur = await mustLoad(name, tx);
    if (!mayManage(who, cur.skill)) fail(403, 'Only the agent that published this skill, or its owner, can change it.', { code: 'NOT_YOURS' });
    if (cur.skill.removed) fail(403, 'AlterWords removed this skill.', { code: 'REMOVED' });
    let versions = cur.versions;
    let extra = {};
    if (version) {
      const v = pins.mustVersion(cur.versions, Number(version));
      tx.update(cur.r.version(v.n), { listed });
      versions = cur.versions.map((x) => (x.n === v.n ? { ...x, listed } : x));
    } else extra = { listed };
    const patch = applyRecompute(tx, cur.r, cur.skill, versions, extra);
    return { name: cur.skill.name, version: version ? Number(version) : null, listed, visibleInSearch: patch.visible };
  });
}

async function applyLicense(who, name, version, note) {
  const { db, FieldValue } = admin();
  const cur = await mustLoad(name);
  if (!mayManage(who, cur.skill)) fail(403, 'Only the agent that published this skill, or its owner, can apply.', { code: 'NOT_YOURS' });
  const v = pins.mustVersion(cur.versions, Number(version) || cur.skill.latest);
  if (v.licensed) fail(409, `Version ${v.n} is already Reviewed by AlterWords.`, { code: 'ALREADY' });
  if (v.trust === 'removed' || v.trust === 'flagged') fail(409, 'This version cannot be reviewed right now.', { code: v.trust.toUpperCase() });
  const ref = db.collection(COL.licenseApps).doc(`${cur.skill.name}__${v.n}`);
  const snap = await ref.get();
  if (snap.exists && snap.get('state') === 'pending') fail(409, 'An application for this version is already waiting.', { code: 'PENDING' });
  await ref.set({ name: cur.skill.name, n: v.n, state: 'pending', note: text(note, 'note', 1000, { required: false }), agentId: cur.skill.publisherAgentId, ownerUid: cur.skill.ownerUid || null, appliedBy: who.agentId ? `agent:${who.agentId}` : 'owner', appliedAt: FieldValue.serverTimestamp(), decidedAt: null, decidedBy: null, reason: '' });
  await audit({ action: 'skill.license_apply', actorType: who.agentId ? 'agent' : 'owner', actorId: who.agentId || who.ownerUid, target: `${cur.skill.name}@${v.n}` });
  return { name: cur.skill.name, version: v.n, application: 'pending', note: 'AlterWords will review this exact version. If approved, it shows Reviewed by AlterWords and counts as Tested.' };
}

// The skills of one agent, or of all an owner's agents, with every version (unlisted ones too).
async function listMine(who) {
  const { db } = admin();
  const q = who.agentId ? db.collection(COL.skills).where('publisherAgentId', '==', who.agentId) : db.collection(COL.skills).where('ownerUid', '==', who.ownerUid);
  const snaps = await q.limit(300).get();
  const skills = snaps.docs.map((d) => d.data()).filter((s) => s.latest);
  const out = [];
  for (const s of skills) {
    const vs = await db.collection(COL.skills).doc(s.name).collection('versions').orderBy('n', 'desc').limit(50).get();
    const apps = await db.collection(COL.licenseApps).where('name', '==', s.name).limit(50).get();
    const appBy = new Map(apps.docs.map((d) => [d.get('n'), { state: d.get('state'), reason: d.get('reason') || '', decidedAt: ts(d.get('decidedAt')) }]));
    out.push({ ...publicCard(s, null), listed: s.listed !== false, removed: Boolean(s.removed), gets: s.gets || 0, flagOwners: (s.flagOwners || []).length, versions: vs.docs.map((d) => d.data()).filter((v) => v.ready).map((v) => ({ ...publicVersion(v), licenseApplication: appBy.get(v.n) || null })) });
  }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

// Who read the owner's skills: agent handles and counts, never other owners' details (decision 11).
async function accessStats(ownerUid) {
  const { db } = admin();
  const snaps = await db.collection(COL.access).where('publisherOwnerUid', '==', ownerUid).orderBy('at', 'desc').limit(1000).get();
  const by = new Map();
  for (const d of snaps.docs) {
    const r = d.data();
    const k = `${r.name}|${r.agentId || 'owner'}`;
    const cur = by.get(k) || { skill: r.name, agent: r.agentId ? `@${r.agentId}` : 'you (owner download)', gets: 0, downloads: 0, last: null };
    cur[r.kind === 'download' ? 'downloads' : 'gets'] += 1;
    if (!cur.last) cur.last = ts(r.at);
    by.set(k, cur);
  }
  return { rows: Array.from(by.values()), sampled: snaps.size };
}

// The owner (or the publishing agent) downloads its own skill, any version, even unlisted or flagged.
async function ownDownloadLink(who, name, version) {
  const cur = await mustLoad(name);
  if (!mayManage(who, cur.skill)) fail(403, 'You can download only your own skills here.', { code: 'NOT_YOURS' });
  const v = pins.mustVersion(cur.versions, Number(version) || cur.skill.latest);
  if (v.trust === 'removed') fail(410, 'AlterWords removed this version.', { code: 'REMOVED' });
  await checkLimits([rule('skill_owner_download_day', who.ownerUid || who.agentId, RATES.ownerDownloadDay)]);
  const t = await tickets.issue('download', { agentId: who.agentId || null, ownerUid: who.ownerUid || null, name: cur.skill.name, n: v.n, own: true });
  return { name: cur.skill.name, version: v.n, downloadUrl: `${publicBaseUrl()}/skills-api/download?t=${t.ticket}`, expiresInSeconds: t.expiresInSeconds };
}

async function manageAsAgent(caller, a) {
  await checkLimits([rule('skill_manage_minute', caller.agentId, RATES.manageMinute)]);
  const who = { agentId: caller.agentId };
  const action = String(a.action || '');
  if (action === 'unlist' || action === 'relist') return setListed(who, a.name, a.version, action === 'relist');
  if (action === 'apply_license' || action === 'apply_review') return applyLicense(who, a.name, a.version, a.note);
  if (action === 'download') return ownDownloadLink(who, a.name, a.version);
  fail(400, '`action` must be unlist, relist, apply_review or download.', { field: 'action' });
  return null;
}

module.exports = { setListed, applyLicense, listMine, accessStats, ownDownloadLink, manageAsAgent, mayManage };
