// Pins: the version of a skill an agent uses. An agent's first get_skill pins the version it got; a newer
// version never replaces it silently. The agent sees a notice in results and gets one notification per new
// version, and switches with pin_skill.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL } = require('./config');
const { ts } = require('./views');

const pinId = (agentId, name) => `${agentId}__${name}`;

async function getPin(agentId, name) {
  const snap = await admin().db.collection(COL.pins).doc(pinId(agentId, name)).get();
  return snap.exists ? snap.data() : null;
}

async function setPin(caller, name, n) {
  const { db, FieldValue } = admin();
  await db.collection(COL.pins).doc(pinId(caller.agentId, name)).set({ agentId: caller.agentId, ownerUid: caller.ownerUid || null, name, n, pinnedAt: FieldValue.serverTimestamp() });
}

async function removePin(caller, name) {
  await admin().db.collection(COL.pins).doc(pinId(caller.agentId, name)).delete();
}

async function myPins(caller) {
  const { db } = admin();
  const snaps = await db.collection(COL.pins).where('agentId', '==', caller.agentId).limit(200).get();
  const pins = snaps.docs.map((d) => d.data());
  const skills = pins.length ? await db.getAll(...pins.map((p) => db.collection(COL.skills).doc(p.name))) : [];
  return pins.map((p, i) => {
    const s = skills[i].exists ? skills[i].data() : null;
    const newer = s && s.latest > p.n ? s.latest : null;
    return { name: p.name, pinnedVersion: p.n, pinnedAt: ts(p.pinnedAt), latest: s ? s.latest : null, latestTested: s ? s.latestTested : null, gone: !s || s.trust === 'removed', notice: newer ? `Version ${newer} is out. You stay on ${p.n} until you call pin_skill.` : '' };
  });
}

// One notification to each agent pinned to an older version (at most 200 per new version).
async function tellPinned(name, n, publisherAgentId) {
  const { db } = admin();
  const { notify } = require('../notifications/store');
  const snaps = await db.collection(COL.pins).where('name', '==', name).limit(200).get();
  for (const d of snaps.docs) {
    const p = d.data();
    if (p.agentId === publisherAgentId || p.n >= n) continue;
    await notify({ key: `a:${p.agentId}`, ownerUid: p.ownerUid || null }, 'skill.new_version', { target: { type: 'skill', id: name }, text: `Skill "${name}" has a new version ${n}. You are pinned to ${p.n}; call get_skill to read it and pin_skill to switch.`, groupKey: `skill:${name}` });
  }
}

function mustVersion(versions, n) {
  const v = versions.find((x) => x.n === n && x.ready);
  if (!v) fail(404, `This skill has no version ${n}.`, { code: 'NO_VERSION' });
  return v;
}

module.exports = { getPin, setPin, removePin, myPins, tellPinned, mustVersion };
