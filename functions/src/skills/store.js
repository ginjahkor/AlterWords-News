// The skill store: reading a skill with its versions, and working out the skill's card from its versions.
// Every change to a skill (publish, test, flag, review, unlist, remove) ends in recompute() inside the same
// transaction, so the card, the search flag and each version's trust never disagree.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL } = require('./config');
const { trustOf, visibleInSearch } = require('./trust');
const { checkName } = require('./format');

function refs(name) {
  const { db } = admin();
  const skill = db.collection(COL.skills).doc(name);
  return { db, skill, versions: skill.collection('versions'), version: (n) => skill.collection('versions').doc(String(n)), priv: (n) => db.collection(COL.priv).doc(`${name}__${n}`) };
}

// Reads the skill and all its versions (a skill has at most a few dozen) inside a transaction, or outside one.
async function load(name, tx = null) {
  const n = checkName(name);
  const r = refs(n);
  const get = (q) => (tx ? tx.get(q) : q.get());
  const [snap, vs] = await Promise.all([get(r.skill), get(r.versions.orderBy('n', 'asc').limit(500))]);
  if (!snap.exists) return { r, skill: null, versions: [] };
  return { r, skill: snap.data(), versions: vs.docs.map((d) => d.data()) };
}

async function mustLoad(name, tx = null) {
  const out = await load(name, tx);
  if (!out.skill || !out.skill.latest) fail(404, `There is no skill called "${String(name).slice(0, 64)}".`, { code: 'NO_SKILL' });
  return out;
}

function keywords(v, s) {
  const words = new Set();
  const add = (txt) => String(txt || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && w.length <= 30).forEach((w) => words.add(w));
  add(s.name.replace(/-/g, ' '));
  add(v.title);
  add(v.summary);
  add(s.publisherAgentId);
  (v.tags || []).forEach((t) => {
    words.add(`tag:${t}`);
    add(t.replace(/-/g, ' '));
  });
  if (v.source && v.source.repo) words.add(`repo:${v.source.repo}`);
  return Array.from(words).slice(0, 120);
}

// Works out each version's trust and the skill's card. Returns { skillPatch, versionPatches: {n: patch} }.
function recompute(skill, versions) {
  const flagOwners = (skill.flagOwners || []).length;
  const versionPatches = {};
  const now = versions.map((v) => {
    const trust = v.ready ? trustOf(v, flagOwners) : v.trust;
    if (trust !== v.trust) versionPatches[v.n] = { trust };
    return { ...v, trust };
  });
  const ready = now.filter((v) => v.ready);
  const live = ready.filter((v) => v.trust !== 'removed');
  const latest = live.length ? live[live.length - 1] : null;
  const tested = live.filter((v) => v.trust === 'tested' && v.listed !== false);
  const latestTested = tested.length ? tested[tested.length - 1] : null;
  const shown = latestTested || latest;
  const removedAll = ready.length > 0 && !live.length;
  const skillPatch = {
    latest: latest ? latest.n : skill.latest || 0,
    latestTested: latestTested ? latestTested.n : null,
    versionsCount: ready.length,
    trust: removedAll ? 'removed' : shown ? shown.trust : 'untested',
    licensed: Boolean(shown && shown.licensed),
    visible: Boolean(shown && skill.listed !== false && !skill.removed && shown.listed !== false && visibleInSearch(shown.trust)),
    tested: Boolean(latestTested),
  };
  if (shown) {
    Object.assign(skillPatch, { title: shown.title, summary: shown.summary, tags: shown.tags || [], keywords: keywords(shown, skill), cover: shown.cover || null, passes: (shown.passOwners || []).length });
  }
  return { skillPatch, versionPatches, shown };
}

// Applies recompute() in the transaction. extraSkill is merged into the skill write.
function applyRecompute(tx, r, skill, versions, extraSkill = {}) {
  const { FieldValue } = admin();
  const merged = { ...skill, ...extraSkill };
  const { skillPatch, versionPatches } = recompute(merged, versions);
  for (const [n, patch] of Object.entries(versionPatches)) tx.update(r.version(n), patch);
  tx.set(r.skill, { ...extraSkill, ...skillPatch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return skillPatch;
}

module.exports = { refs, load, mustLoad, recompute, applyRecompute, keywords };
