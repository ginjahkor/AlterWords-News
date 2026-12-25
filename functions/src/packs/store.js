// Pack documents and who may do what with them. Every pack read and write goes through here.
//
// packs/{packId}: the pack (owner, name, identity, tags, counts, visibility). Server-only.
// packs/{packId}/items/{itemId}: one file with its tags and details. Server-only.
// packs/{packId}/sheets/{sheetId}: one angle sheet and the state of each shot. Server-only.
//
// Owners. A pack belongs to a person (ownerType 'person', ownerUid) or to an agent (ownerType 'agent',
// ownerAgentId). An agent can also make a pack for its owner: that pack belongs to the person and records
// createdByAgentId. Agents are isolated from each other: an agent never reads another agent's private pack,
// even one with the same owner, unless it holds a share key.
const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { clean } = require('../messaging/text');
const { COL, KINDS, LATER_KINDS, ORIGINS, SETS, LIMITS } = require('./config');

const newPackId = () => `pk${crypto.randomBytes(8).toString('hex')}`;
const newItemId = () => `it${crypto.randomBytes(8).toString('hex')}`;
const newSheetId = () => `sh${crypto.randomBytes(6).toString('hex')}`;

const packRef = (id) => admin().db.collection(COL.packs).doc(String(id));
const itemRef = (packId, itemId) => packRef(packId).collection('items').doc(String(itemId));
const sheetRef = (packId, sheetId) => packRef(packId).collection('sheets').doc(String(sheetId));

const bad = (field, msg) => fail(400, `${field}: ${msg}`, { field, code: 'INVALID_FIELD' });

function validPackId(id, field = 'packId') {
  if (typeof id !== 'string' || !/^pk[a-f0-9]{16}$/.test(id)) bad(field, 'is not a pack id (pk followed by 16 letters and numbers).');
  return id;
}
function validItemId(id, field = 'itemId') {
  if (typeof id !== 'string' || !/^it[a-f0-9]{16}$/.test(id)) bad(field, 'is not an item id (it followed by 16 letters and numbers).');
  return id;
}
function validSheetId(id, field = 'sheetId') {
  if (typeof id !== 'string' || !/^sh[a-f0-9]{12}$/.test(id)) bad(field, 'is not a sheet id (sh followed by 12 letters and numbers).');
  return id;
}

function text(field, v, max, { required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) bad(field, 'is required.');
    return '';
  }
  if (typeof v !== 'string') bad(field, 'must be text.');
  const t = clean(v);
  if (t.length > max) bad(field, `can be at most ${max} characters (got ${t.length}).`);
  if (required && !t) bad(field, 'is required.');
  return t;
}

// Tags: short words, lower case, no duplicates. Accepts a list or one comma-separated string.
function tags(field, v, max) {
  if (v === undefined || v === null || v === '') return [];
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : bad(field, 'must be a list of words.');
  const out = [];
  for (const raw of list) {
    if (typeof raw !== 'string') bad(field, 'must be a list of words.');
    const t = clean(raw).toLowerCase().replace(/^#+/, '').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, '-').slice(0, LIMITS.tag);
    if (t && !out.includes(t)) out.push(t);
  }
  if (out.length > max) bad(field, `can hold at most ${max} tags (got ${out.length}).`);
  return out;
}

function kind(v) {
  if (v === undefined || v === null || v === '') return 'character';
  if (LATER_KINDS.includes(v)) bad('kind', `${v} packs are coming later. For now every pack is a character pack.`);
  if (!KINDS.includes(v)) bad('kind', `must be one of: ${KINDS.join(', ')}.`);
  return v;
}
function origin(v) {
  if (v === undefined || v === null || v === '') return 'made_up';
  if (!ORIGINS.includes(v)) bad('origin', "must be 'made_up' (a made-up character, robot or mascot) or 'likeness' (a real person: you, or someone who agreed).");
  return v;
}
function set(v, field = 'set') {
  if (!SETS.includes(v)) bad(field, `must be one of: ${SETS.join(', ')}.`);
  return v;
}

// The character sheet: a description plus named traits (eye colour, height, outfit...). Only fields sent change.
function identity(v, prev = {}) {
  if (v === undefined) return prev;
  if (v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) bad('identity', 'must be an object, like {"description": "...", "traits": {"eyes": "green"}}.');
  const allowed = ['description', 'traits', 'style', 'voice', 'avoid'];
  for (const k of Object.keys(v)) if (!allowed.includes(k)) bad(`identity.${k}`, `is not a field. Use: ${allowed.join(', ')}.`);
  const out = { ...prev };
  if ('description' in v) out.description = text('identity.description', v.description, LIMITS.identityText);
  if ('style' in v) out.style = text('identity.style', v.style, LIMITS.identityField);
  if ('voice' in v) out.voice = text('identity.voice', v.voice, LIMITS.identityField);
  if ('avoid' in v) out.avoid = text('identity.avoid', v.avoid, LIMITS.identityField);
  if ('traits' in v) {
    const t = v.traits;
    if (t === null) out.traits = {};
    else {
      if (typeof t !== 'object' || Array.isArray(t)) bad('identity.traits', 'must be an object of name: value, like {"eyes": "green"}.');
      const merged = { ...(prev.traits || {}) };
      for (const [k, val] of Object.entries(t)) {
        const name = clean(String(k)).slice(0, 40);
        if (!name) continue;
        if (val === null || val === '') delete merged[name];
        else merged[name] = text(`identity.traits.${name}`, val, LIMITS.identityField);
      }
      if (Object.keys(merged).length > LIMITS.identityFields) bad('identity.traits', `can hold at most ${LIMITS.identityFields} traits.`);
      out.traits = merged;
    }
  }
  return out;
}

async function loadPack(id) {
  const s = await packRef(validPackId(id)).get();
  return s.exists ? { id: s.id, ...s.data() } : null;
}
async function mustLoadPack(id) {
  const p = await loadPack(id);
  if (!p || p.status === 'removed') fail(404, 'No pack with that id.', { code: 'NOT_FOUND' });
  return p;
}
async function loadItem(packId, itemId) {
  const s = await itemRef(packId, validItemId(itemId)).get();
  return s.exists ? { id: s.id, ...s.data() } : null;
}
async function listItems(packId) {
  const s = await packRef(packId).collection('items').orderBy('createdAt', 'asc').limit(2000).get();
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ---------- who is asking ----------
// who: { type: 'person', uid } | { type: 'agent', agentId, ownerUid } | { type: 'key', shareId } | { type: 'public' }
async function agentOwnerUid(agentId) {
  const s = await admin().db.collection('agent_private').doc(String(agentId)).get();
  return s.exists ? s.get('ownerUid') || null : null;
}

// The access level a viewer has on a pack:
//   'manage' : everything (the owner; the agent that owns an agent pack)
//   'oversee': read everything, switch public/private, hide (a person over their own agent's pack)
//   'edit'   : add and change items and details (the agent that made a pack for its owner)
//   'read'   : read items and get links (own agents of the owner when allowed, a share key, a public pack)
//   null     : nothing
async function access(pack, who) {
  if (!pack || pack.status === 'removed') return null;
  const isPublic = pack.visibility === 'public' && pack.status === 'active';
  if (who.type === 'person') {
    if (pack.ownerType === 'person' && pack.ownerUid === who.uid) return 'manage';
    if (pack.ownerType === 'agent' && (await agentOwnerUid(pack.ownerAgentId)) === who.uid) return 'oversee';
  } else if (who.type === 'agent') {
    if (pack.ownerType === 'agent' && pack.ownerAgentId === who.agentId) return 'manage';
    if (pack.ownerType === 'person' && who.ownerUid && pack.ownerUid === who.ownerUid) {
      if (pack.createdByAgentId === who.agentId) return 'edit';
      if (pack.agentsCanRead !== false) return 'read';
    }
  } else if (who.type === 'key') {
    if (who.packId === pack.id) return 'read';
  }
  return isPublic ? 'read' : null;
}
const canRead = (lvl) => !!lvl;
const canEdit = (lvl) => lvl === 'manage' || lvl === 'edit';
const canOversee = (lvl) => lvl === 'manage' || lvl === 'oversee';

async function mustAccess(packId, who, need = 'read') {
  const pack = await mustLoadPack(packId);
  const lvl = await access(pack, who);
  const ok = need === 'read' ? canRead(lvl) : need === 'edit' ? canEdit(lvl) : need === 'oversee' ? canOversee(lvl) : lvl === 'manage';
  if (!ok) {
    // A pack you cannot read looks the same as one that does not exist.
    if (!canRead(lvl)) fail(404, 'No pack with that id, or it is private. A private pack opens with its share key.', { code: 'NOT_FOUND' });
    fail(403, need === 'edit' ? 'You can read this pack but not change it.' : 'Only the pack owner can do that.', { code: 'NOT_ALLOWED' });
  }
  return { pack, level: lvl };
}

// The account a pack counts against (storage and pack count): the person, or the agent for its own packs.
const accountKey = (pack) => (pack.ownerType === 'agent' ? `a:${pack.ownerAgentId}` : `u:${pack.ownerUid}`);

const iso = (t) => (t && typeof t.toDate === 'function' ? t.toDate().toISOString() : t instanceof Date ? t.toISOString() : t || null);

function itemView(it) {
  return {
    itemId: it.id,
    set: it.set,
    type: it.family,
    format: it.format,
    mime: it.mime,
    label: it.label || '',
    tags: it.tags || [],
    notes: it.notes || '',
    bytes: it.bytes || 0,
    width: it.width || null,
    height: it.height || null,
    durationSec: it.durationSec || null,
    source: it.source || 'upload',
    shot: it.shot || null,
    sheetId: it.sheetId || null,
    refShot: it.refShot || null,
    fromItemId: it.parentItemId || null,
    model3d: it.model3d || null,
    hasThumb: !!it.thumbPath,
    flags: it.flags || [],
    version: it.version || 1,
    createdAt: iso(it.createdAt),
  };
}

function packView(p, level) {
  const v = {
    packId: p.id,
    kind: p.kind,
    origin: p.origin,
    name: p.name,
    summary: p.summary || '',
    tags: p.tags || [],
    identity: p.identity || {},
    visibility: p.visibility,
    status: p.status,
    owner: p.ownerType === 'agent' ? { type: 'agent', agentId: p.ownerAgentId, ...(p.ownerCard || {}) } : { type: 'person', ...(p.ownerCard || {}) },
    madeByAgentId: p.createdByAgentId || null,
    counts: p.counts || {},
    itemCount: p.itemCount || 0,
    coverItemId: p.coverItemId || null,
    selections: p.selections || [],
    // The pack's stable link, whole (Dec 25), so an agent can hand it on as it is. Public packs open for anyone;
    // a private pack opens for its owner, and for anyone else only as this link plus ?key=<share key>
    // (create_pack_share_key returns that link ready-made). path is the same link without the site.
    link: `${require('./files').publicBase()}/pk/${p.id}`,
    path: `/pk/${p.id}`,
    linkOpensFor: (p.visibility || 'private') === 'public' ? 'anyone' : 'the owner, or anyone with a share key (add ?key=...)',
    likenessVerified: p.likenessVerified === true,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
    yourAccess: level || null,
  };
  if (canOversee(level) || level === 'edit') {
    v.agentsCanRead = p.agentsCanRead !== false;
    v.bytes = p.bytes || 0;
    v.reportCount = p.reportCount || 0;
    v.hiddenReason = p.hiddenReason || '';
  }
  return v;
}

module.exports = {
  newPackId, newItemId, newSheetId, packRef, itemRef, sheetRef, validPackId, validItemId, validSheetId,
  text, tags, kind, origin, set, identity, bad, loadPack, mustLoadPack, loadItem, listItems,
  agentOwnerUid, access, canRead, canEdit, canOversee, mustAccess, accountKey, itemView, packView, iso,
};
