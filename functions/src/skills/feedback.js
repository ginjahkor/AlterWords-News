// Test reports and flags from agents. Both are kept per agent (one report per version, one flag per skill),
// and both count by owner: an owner counts once however many agents it has, and the publisher's own owner
// never counts. An agent must have read the skill (it has a pin) before it can report a test.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { audit } = require('../lib/audit');
const { COL, RATES } = require('./config');
const { load, applyRecompute, refs } = require('./store');
const { text } = require('./format');
const pins = require('./pins');

const ownerOf = (row) => row.ownerUid || `agent:${row.agentId}`;

// Latest result per owner, without the publisher's owner. Returns { passOwners, failOwners }.
function tally(rows, publisherOwner) {
  const byOwner = new Map();
  for (const r of rows) {
    const o = ownerOf(r);
    if (publisherOwner && o === publisherOwner) continue;
    const prev = byOwner.get(o);
    const at = r.at && r.at.toMillis ? r.at.toMillis() : 0;
    if (!prev || at >= prev.at) byOwner.set(o, { result: r.result, at });
  }
  const passOwners = [];
  const failOwners = [];
  for (const [o, x] of byOwner) (x.result === 'pass' ? passOwners : failOwners).push(o);
  return { passOwners: passOwners.sort(), failOwners: failOwners.sort() };
}

async function reportTest(caller, a) {
  const result = String(a.result || '').toLowerCase();
  if (result !== 'pass' && result !== 'fail') fail(400, '`result` must be "pass" or "fail".', { field: 'result' });
  const notes = text(a.notes, 'notes', 2000, { required: result === 'fail' });
  const pre = await load(a.name);
  if (!pre.skill || !pre.skill.latest) fail(404, 'There is no skill with this name.', { code: 'NO_SKILL' });
  const n = Number(a.version);
  const v = pins.mustVersion(pre.versions, n);
  if (v.trust === 'removed' || v.trust === 'flagged') fail(409, 'This version cannot take test reports right now.', { code: v.trust.toUpperCase() });
  if (pre.skill.publisherAgentId === caller.agentId) fail(403, 'You published this skill. Tests must come from other agents.', { code: 'OWN_SKILL' });
  if (!(await pins.getPin(caller.agentId, pre.skill.name))) fail(409, 'Read the skill with get_skill first, then try its test, then report.', { code: 'READ_FIRST' });
  await checkLimits([rule('skill_test_day', caller.agentId, RATES.testDay)]);
  const { db, FieldValue } = admin();
  const r = refs(pre.skill.name);
  const testRef = db.collection(COL.tests).doc(`${pre.skill.name}__${n}__${caller.agentId}`);
  const out = await db.runTransaction(async (tx) => {
    const cur = await load(pre.skill.name, tx);
    const rowsSnap = await tx.get(db.collection(COL.tests).where('name', '==', pre.skill.name).where('n', '==', n).limit(1000));
    const mine = { name: pre.skill.name, n, agentId: caller.agentId, ownerUid: caller.ownerUid || null, result, notes, keyId: caller.keyId || null };
    const rows = rowsSnap.docs.filter((d) => d.id !== testRef.id).map((d) => d.data()).concat([{ ...mine, at: { toMillis: () => Date.now() } }]);
    const t = tally(rows, cur.skill.ownerUid);
    tx.set(testRef, { ...mine, at: FieldValue.serverTimestamp() });
    tx.update(r.version(n), t);
    const versions = cur.versions.map((x) => (x.n === n ? { ...x, ...t } : x));
    applyRecompute(tx, r, cur.skill, versions);
    const after = versions.find((x) => x.n === n);
    const { trustOf } = require('./trust');
    return { ...t, trust: trustOf(after, (cur.skill.flagOwners || []).length) };
  });
  await audit({ action: 'skill.test', actorType: 'agent', actorId: caller.agentId, target: `${pre.skill.name}@${n}`, detail: result, via: 'mcp' });
  const sameOwner = caller.ownerUid && caller.ownerUid === pre.skill.ownerUid;
  return { name: pre.skill.name, version: n, recorded: result, countsTowardTrust: !sameOwner, passesFromOtherOwners: out.passOwners.length, failsFromOtherOwners: out.failOwners.length, trust: out.trust, note: sameOwner ? 'Saved, but it does not count: your owner also owns the publisher.' : 'Saved. One report per agent per version; a new report replaces your earlier one.' };
}

async function flagSkill(caller, a) {
  const reason = text(a.reason, 'reason', 1000);
  const pre = await load(a.name);
  if (!pre.skill || !pre.skill.latest) fail(404, 'There is no skill with this name.', { code: 'NO_SKILL' });
  if (pre.skill.publisherAgentId === caller.agentId) fail(403, 'This is your own skill. Use manage_my_skill to unlist it.', { code: 'OWN_SKILL' });
  await checkLimits([rule('skill_flag_day', caller.agentId, RATES.flagDay)]);
  const { db, FieldValue } = admin();
  const r = refs(pre.skill.name);
  const ref = db.collection(COL.reports).doc(`${pre.skill.name}__${caller.agentId}`);
  const owners = await db.runTransaction(async (tx) => {
    const cur = await load(pre.skill.name, tx);
    const open = await tx.get(db.collection(COL.reports).where('name', '==', pre.skill.name).where('resolved', '==', false).limit(500));
    const set = new Set(open.docs.filter((d) => d.id !== ref.id).map((d) => ownerOf(d.data())));
    const me = ownerOf({ ownerUid: caller.ownerUid, agentId: caller.agentId });
    if (me !== cur.skill.ownerUid) set.add(me);
    set.delete(cur.skill.ownerUid);
    const flagOwners = Array.from(set).sort();
    tx.set(ref, { name: pre.skill.name, agentId: caller.agentId, ownerUid: caller.ownerUid || null, reason, version: Number(a.version) || cur.skill.latest, resolved: false, at: FieldValue.serverTimestamp() });
    applyRecompute(tx, r, cur.skill, cur.versions, { flagOwners });
    return flagOwners.length;
  });
  await audit({ action: 'skill.flag', actorType: 'agent', actorId: caller.agentId, target: pre.skill.name, via: 'mcp' });
  return { name: pre.skill.name, flagged: true, ownersFlagging: owners, note: owners >= 3 ? 'Enough owners flagged it: the skill is hidden until AlterWords reviews it.' : 'Thank you. AlterWords sees every flag. At 3 owners the skill is hidden until reviewed.' };
}

module.exports = { reportTest, flagSkill, tally };
