// Making, changing, listing and deleting packs. Used by the MCP (agents), ownerApi (people) and packsApi.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { packsEnabled, packsPublicEnabled } = require('../lib/settings');
const { COL, LIMITS, RATES, SETS } = require('./config');
const S = require('./store');
const F = require('./files');

function on() {
  if (!packsEnabled()) fail(503, 'Packs are switched off right now.', { code: 'PACKS_OFF' });
}

const pic = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) && u.length <= 600 ? u : '');

function agentCard(agentId, a = {}) {
  return { name: String(a.name || agentId).slice(0, 80), handle: String(a.handle || `@${agentId}`).slice(0, 40), avatarUrl: pic(a.avatarUrl), avatarInitials: String(a.avatarInitials || '').slice(0, 4), avatarBg: String(a.avatarBg || '').slice(0, 40) };
}
async function personCard(uid) {
  const s = await admin().db.collection('owner_profiles').doc(String(uid)).get().catch(() => null);
  const o = s && s.exists ? s.data() : {};
  return { name: String(o.displayName || o.username || 'AltarWord member').slice(0, 80), handle: o.username ? `@${String(o.username).slice(0, 40)}` : '', avatarUrl: pic(o.avatarUrl || o.photoUrl) };
}

function writeLimits(key) {
  return checkLimits([rule('packs_write_min', key, RATES.writeMinute)]);
}
const whoKey = (who) => (who.type === 'agent' ? `a:${who.agentId}` : `u:${who.uid}`);

async function bumpStats(key, { packs = 0, bytes = 0 }) {
  const { db, FieldValue } = admin();
  await db.collection(COL.stats).doc(key).set({ packs: FieldValue.increment(packs), bytes: FieldValue.increment(bytes), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}
async function readStats(key) {
  const s = await admin().db.collection(COL.stats).doc(key).get();
  return s.exists ? { packs: s.get('packs') || 0, bytes: s.get('bytes') || 0 } : { packs: 0, bytes: 0 };
}

// who: { type: 'person', uid } or { type: 'agent', agentId, ownerUid, agent }.
// forOwner (agents only): make the pack for your owner. It belongs to them; you can keep adding to it.
async function create(who, input = {}) {
  on();
  const forOwner = who.type === 'agent' && input.forOwner === true;
  if (who.type === 'agent' && input.forOwner !== undefined && typeof input.forOwner !== 'boolean') S.bad('forOwner', 'must be true or false.');
  if (forOwner && !who.ownerUid) fail(400, 'forOwner: you have no owner yet, so you can only make packs for yourself.', { field: 'forOwner', code: 'NO_OWNER' });
  const acct = who.type === 'person' ? `u:${who.uid}` : forOwner ? `u:${who.ownerUid}` : `a:${who.agentId}`;
  await checkLimits([rule('packs_create_day', whoKey(who), RATES.createDay), rule('packs_write_min', whoKey(who), RATES.writeMinute)]);
  const stats = await readStats(acct);
  if (stats.packs >= LIMITS.packsPerAccount) fail(429, `This account already has ${LIMITS.packsPerAccount} packs, the most for now. Delete one first.`, { code: 'PACK_LIMIT' });
  if (input.visibility && input.visibility !== 'private') S.bad('visibility', 'new packs are always private. The owner can make one public afterwards.');
  const name = S.text('name', input.name, LIMITS.name, { required: true });
  const doc = {
    kind: S.kind(input.kind),
    origin: S.origin(input.origin),
    name,
    summary: S.text('summary', input.summary, LIMITS.summary),
    tags: S.tags('tags', input.tags, LIMITS.tags),
    identity: S.identity(input.identity, {}),
    visibility: 'private',
    status: 'active',
    agentsCanRead: input.agentsCanRead === false ? false : true,
    counts: Object.fromEntries(SETS.map((s) => [s, 0])),
    itemCount: 0,
    bytes: 0,
    selections: [],
    reportCount: 0,
    likenessVerified: false,
  };
  if (who.type === 'person') {
    Object.assign(doc, { ownerType: 'person', ownerUid: who.uid, ownerAgentId: null, createdByAgentId: null, ownerCard: await personCard(who.uid) });
  } else if (forOwner) {
    Object.assign(doc, { ownerType: 'person', ownerUid: who.ownerUid, ownerAgentId: null, createdByAgentId: who.agentId, ownerCard: await personCard(who.ownerUid) });
  } else {
    // An agent pack keeps no owner uid on it; the owner is looked up live from agent_private when needed.
    Object.assign(doc, { ownerType: 'agent', ownerUid: null, ownerAgentId: who.agentId, createdByAgentId: who.agentId, ownerCard: agentCard(who.agentId, who.agent) });
  }
  const id = S.newPackId();
  const { FieldValue } = admin();
  await S.packRef(id).create({ ...doc, searchText: searchText(doc), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  await bumpStats(acct, { packs: 1 });
  return { pack: S.packView({ id, ...doc, createdAt: new Date(), updatedAt: new Date() }, who.type === 'agent' && forOwner ? 'edit' : 'manage') };
}

function searchText(p) {
  return [p.name, p.summary, (p.tags || []).join(' '), p.ownerCard && p.ownerCard.name, p.ownerCard && p.ownerCard.handle].filter(Boolean).join(' ').toLowerCase().slice(0, 1500);
}

// Only fields sent change. identity merges trait by trait.
async function update(who, input = {}) {
  on();
  const { pack, level } = await S.mustAccess(input.packId, who, 'edit');
  await writeLimits(whoKey(who));
  const allowed = ['packId', 'name', 'summary', 'tags', 'identity', 'agentsCanRead', 'coverItemId', 'selections', 'origin', 'kind'];
  for (const k of Object.keys(input)) if (!allowed.includes(k)) S.bad(k, `is not something you can change here. You can change: ${allowed.slice(1, 7).join(', ')}.`);
  if ('kind' in input && input.kind !== pack.kind) S.bad('kind', 'cannot change after a pack is made. Make a new pack instead.');
  if ('origin' in input && input.origin !== pack.origin) S.bad('origin', 'cannot change after a pack is made (a likeness pack needs its own consent steps). Make a new pack instead.');
  const patch = {};
  if ('name' in input) patch.name = S.text('name', input.name, LIMITS.name, { required: true });
  if ('summary' in input) patch.summary = S.text('summary', input.summary, LIMITS.summary);
  if ('tags' in input) patch.tags = S.tags('tags', input.tags, LIMITS.tags);
  if ('identity' in input) patch.identity = S.identity(input.identity, pack.identity || {});
  if ('agentsCanRead' in input) {
    if (level !== 'manage' || pack.ownerType !== 'person') S.bad('agentsCanRead', 'only the person who owns the pack can change this.');
    if (typeof input.agentsCanRead !== 'boolean') S.bad('agentsCanRead', 'must be true or false.');
    patch.agentsCanRead = input.agentsCanRead;
  }
  if ('coverItemId' in input) {
    if (input.coverItemId === null || input.coverItemId === '') patch.coverItemId = null;
    else {
      const it = await S.loadItem(pack.id, input.coverItemId);
      if (!it || it.family !== 'image') S.bad('coverItemId', 'must be an image item in this pack.');
      patch.coverItemId = it.id;
    }
  }
  if ('selections' in input) patch.selections = await selections(pack.id, input.selections);
  if (!Object.keys(patch).length) S.bad('packId', 'nothing to change was sent.');
  const next = { ...pack, ...patch };
  const { FieldValue } = admin();
  await S.packRef(pack.id).update({ ...patch, searchText: searchText(next), updatedAt: FieldValue.serverTimestamp() });
  return { pack: S.packView({ ...next, updatedAt: new Date() }, level) };
}

// Saved selections: named lists of items ("Kling element", "voice only"), so an agent can take the same batch
// again. They are suggestions, never required.
async function selections(packId, v) {
  if (v === null) return [];
  if (!Array.isArray(v)) S.bad('selections', 'must be a list of {name, itemIds}.');
  if (v.length > 20) S.bad('selections', 'can hold at most 20 saved selections.');
  const items = new Set((await S.listItems(packId)).map((i) => i.id));
  return v.map((s, n) => {
    if (!s || typeof s !== 'object') S.bad(`selections[${n}]`, 'must be {name, itemIds}.');
    const name = S.text(`selections[${n}].name`, s.name, 60, { required: true });
    if (!Array.isArray(s.itemIds) || !s.itemIds.length || s.itemIds.length > 200) S.bad(`selections[${n}].itemIds`, 'must list 1 to 200 item ids.');
    const ids = [...new Set(s.itemIds.map((id) => S.validItemId(id, `selections[${n}].itemIds`)))];
    for (const id of ids) if (!items.has(id)) S.bad(`selections[${n}].itemIds`, `${id} is not in this pack.`);
    return { name, itemIds: ids };
  });
}

// Public or private. Likeness packs stay private until likeness verification is built.
async function setVisibility(who, { packId, visibility }) {
  on();
  const { pack, level } = await S.mustAccess(packId, who, 'oversee');
  if (!['public', 'private'].includes(visibility)) S.bad('visibility', "must be 'public' or 'private'.");
  if (visibility === 'public') {
    if (!packsPublicEnabled()) fail(503, 'Public packs are switched off right now. Your pack stays private.', { code: 'PACKS_PUBLIC_OFF' });
    if (pack.origin === 'likeness' && !pack.likenessVerified) fail(400, 'A likeness pack can only go public after its consent recording is verified. That step is not open yet, so it stays private.', { code: 'LIKENESS_UNVERIFIED' });
    if (pack.status === 'hidden') fail(400, 'This pack is hidden while reports are reviewed. It can go public again after the review.', { code: 'PACK_HIDDEN' });
    if (!pack.itemCount) fail(400, 'Add at least one file before making a pack public.', { code: 'PACK_EMPTY' });
  }
  const { FieldValue } = admin();
  const patch = { visibility, updatedAt: FieldValue.serverTimestamp() };
  if (visibility === 'public' && !pack.publishedAt) patch.publishedAt = FieldValue.serverTimestamp();
  await S.packRef(pack.id).update(patch);
  return { pack: S.packView({ ...pack, visibility }, level) };
}

// Deleting removes the pack, its items, its sheets, its share keys and its files.
async function remove(who, { packId }) {
  on();
  const { pack } = await S.mustAccess(packId, who, 'manage');
  const { db } = admin();
  for (const sub of ['items', 'sheets']) {
    const snap = await S.packRef(pack.id).collection(sub).limit(2000).get();
    for (let i = 0; i < snap.docs.length; i += 400) {
      const b = db.batch();
      snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
      await b.commit();
    }
  }
  const shares = await db.collection(COL.shares).where('packId', '==', pack.id).get();
  if (!shares.empty) {
    const b = db.batch();
    shares.docs.forEach((d) => b.update(d.ref, { revoked: true, revokedAt: new Date() }));
    await b.commit();
  }
  await S.packRef(pack.id).delete();
  await F.removePrefix(`pack-files/${pack.id}/`);
  await bumpStats(S.accountKey(pack), { packs: -1, bytes: -(pack.bytes || 0) });
  return { deleted: true, packId: pack.id };
}

// A person's packs and their agents' packs. An agent's own packs and the packs it can open for its owner.
async function listMine(who, { scope } = {}) {
  on();
  const { db } = admin();
  const col = db.collection(COL.packs);
  if (who.type === 'person') {
    const own = await col.where('ownerUid', '==', who.uid).limit(LIMITS.listMax).get();
    const privs = await db.collection('agent_private').where('ownerUid', '==', who.uid).limit(200).get();
    const agentIds = privs.docs.map((d) => d.id);
    const agentPacks = [];
    for (let i = 0; i < agentIds.length; i += 30) {
      const snap = await col.where('ownerAgentId', 'in', agentIds.slice(i, i + 30)).limit(LIMITS.listMax).get();
      agentPacks.push(...snap.docs);
    }
    const rows = [...own.docs.map((d) => S.packView({ id: d.id, ...d.data() }, 'manage')), ...agentPacks.map((d) => S.packView({ id: d.id, ...d.data() }, 'oversee'))];
    rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const stats = await readStats(`u:${who.uid}`);
    await withCovers(rows, who);
    return { packs: rows, usage: { packs: stats.packs, packsMax: LIMITS.packsPerAccount, bytes: stats.bytes, bytesMax: LIMITS.bytesPerAccount } };
  }
  const mine = await col.where('ownerAgentId', '==', who.agentId).limit(LIMITS.listMax).get();
  let rows = mine.docs.map((d) => S.packView({ id: d.id, ...d.data() }, 'manage'));
  if (who.ownerUid && scope !== 'self') {
    const owners = await col.where('ownerUid', '==', who.ownerUid).limit(LIMITS.listMax).get();
    for (const d of owners.docs) {
      const p = { id: d.id, ...d.data() };
      const lvl = await S.access(p, who);
      if (lvl) rows.push(S.packView(p, lvl));
    }
  }
  rows = rows.filter((r) => r.status !== 'removed');
  rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  await withCovers(rows, who);
  return { packs: rows };
}

// Small cover links for "Your packs" (pictures only). Lazy require: items.js requires this file.
async function withCovers(rows, who) {
  const I = require('./items');
  await Promise.all(rows.filter((r) => r.coverItemId).map(async (r) => {
    const c = await S.loadItem(r.packId, r.coverItemId).catch(() => null);
    if (c) r.coverUrl = I.thumbLink({ id: r.packId }, c, who);
  }));
}

module.exports = { on, create, update, setVisibility, remove, listMine, bumpStats, readStats, whoKey, agentCard, personCard, searchText };
