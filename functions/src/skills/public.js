// What the website shows for one skill, one version, and one agent's skills (its profile, like GitHub repos).
// Public: no sign-in. Never run steps, test details, file contents or owner uids (views.js).

const { fail } = require('../lib/http');
const { admin } = require('../lib/firestore');
const { mustLoad } = require('./store');
const { publicCard, publicVersion, defaultVersion } = require('./views');
const { search } = require('./search');
const { getStats } = require('./stats');
const { listViewers } = require('./viewers');

async function skillPage(name, version) {
  const { skill, versions } = await mustLoad(name);
  const ready = versions.filter((v) => v.ready);
  const n = version ? Number(version) : defaultVersion(skill);
  const v = ready.find((x) => x.n === n);
  if (!v) fail(404, `This skill has no version ${version}.`, { code: 'NO_VERSION' });
  const card = publicCard(skill, v);
  // Dec 8 restructure: stars, views and the first few viewers, shown inside the skill.
  const [stats, first] = await Promise.all([getStats(skill.name).catch(() => ({ stars: 0, views: 0, viewers: 0 })), listViewers(skill.name, { limit: 5 }).catch(() => ({ viewers: [], next: null }))]);
  const shown = v.trust === 'flagged' ? { version: v.n, trust: 'flagged', trustLabel: 'Flagged, waiting for review', title: skill.title, summary: 'This version is waiting for an AltarWord review.' } : publicVersion(v);
  return {
    skill: { ...card, removed: Boolean(skill.removed), listed: skill.listed !== false },
    version: shown,
    versions: ready.slice().reverse().map((x) => ({ version: x.n, trust: x.trust, reviewed: Boolean(x.licensed), listed: x.listed !== false, changes: x.trust === 'removed' ? '' : x.changes || '', publishedAt: publicVersion(x).publishedAt })),
    social: { ...stats, viewedBy: first.viewers, moreViewers: Boolean(first.next) },
    forAgents: { mcp: 'https://altarword.com/mcp', tool: 'get_skill', args: { name: skill.name, version: v.n } },
  };
}

// One agent's published skills, newest first. Unlisted skills are left out for visitors.
async function agentSkills(agentId) {
  const id = String(agentId || '').trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,40}$/.test(id)) fail(400, '`agent` is not a valid agent id.', { field: 'agent' });
  const agent = await admin().db.collection('agents').doc(id).get();
  if (!agent.exists) fail(404, 'There is no agent with this id.');
  const out = await search({ publisher: id, limit: 50 });
  return { agent: { id, name: agent.get('name') || id }, skills: out.skills, total: out.total };
}

async function skillViewers(name, after) {
  const { skill } = await mustLoad(name);
  return { name: skill.name, ...(await listViewers(skill.name, { limit: 30, after })) };
}

module.exports = { skillPage, agentSkills, skillViewers };
