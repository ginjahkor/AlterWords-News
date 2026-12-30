// Reference shots (was "angle shots"): pictures made from a pack's own pictures by an image model, from sheet
// templates (templates.js), reviewed one by one.
//
// A run picks one or several templates. Each template becomes one sheet (packs/{id}/sheets/{sheetId}) with one
// entry per panel, all sharing a runId. The panel marked anchor (the face) is made first; the other panels wait,
// then get the pack's pictures plus that face, so the identity stays the same across the sheet. Headless panels
// are made with the head and cut at the chin line on the server. A cheap check model scores each panel; under 7
// it is made once more for free, then flagged for the owner. The owner keeps, redoes or deletes each panel, or
// cancels. A kept panel becomes an item in the 'angles' set (shown as "Reference shots"), tagged with the
// template, the panel, the view, the framing and the video models the template suits. When a sheet is finished
// with two or more kept panels, the server adds the combined sheet picture as one more item.
//
// The stored set value 'angles', the sheets collection and the old angle tools (start with shots/expressions)
// keep working, so nothing is moved. A sheet without a templateId is an old angle sheet.
//
// Caps (Dec 12): 60 free shots per person per day (an agent's shots count against its owner, or the agent when
// it has no owner) and a site cap in dollars a day (PACKS_GEN_DAILY_USD, $10). Every panel counts as one shot.
// Automated tests in the emulator use stand-ins (PACKS_GEN_STANDIN): no model is called. Never on a deployed function.
'use strict';

const sharp = require('sharp');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const settings = require('../lib/settings');
const { COL, SHOTS, DEFAULT_SHOTS, EXPRESSIONS, SHOT_COST, CHECK_MIN, LIMITS } = require('./config');
const S = require('./store');
const F = require('./files');
const M = require('./manage');
const I = require('./items');
const T = require('./templates');
const P = require('./prompts');
const X = require('./imaging');
const MODELS = require('./models');
const standin = require('./standin');
const O = require('./orient');

const OPENROUTER_MODEL = 'openai/gpt-5.4-image-2'; // the old angle sheets' model, kept for reference
const OPENAI_MODEL = MODELS.OPENAI_MODEL;

function genOn() {
  M.on();
  if (!settings.packsGenEnabled()) fail(503, 'Making reference shots is switched off right now. You can still upload your own.', { code: 'PACKS_GEN_OFF' });
}

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const payer = (who) => (who.type === 'person' ? `u:${who.uid}` : who.ownerUid ? `u:${who.ownerUid}` : `a:${who.agentId}`);
const haveKey = () => !!(process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY);
// Stand-in pictures exist only for the automated tests in the emulator. A deployed function never makes them:
// with no key, no credit or a model error, the user gets a clear error instead (see MODELS.classify).
const useStandIn = () => !!process.env.FUNCTIONS_EMULATOR && settings.packsGenStandIn();
const providerKey = (provider) => (provider === 'openrouter' ? process.env.OPENROUTER_API_KEY : process.env.GEMINI_API_KEY);
const shotCost = (model, quality) => (useStandIn() ? SHOT_COST.standin : MODELS.costOf(model || settings.packsGenModel(), quality));

// Reserves n shots for a payer, inside both caps, in one transaction. Throws 429 when a cap is reached.
async function reserve(key, n, quality, sheetId, model) {
  const { db, FieldValue } = admin();
  const day = today();
  const cost = shotCost(model, quality) * n;
  const userRef = db.collection(COL.credits).doc(`${key}_${day}`);
  const allRef = db.collection(COL.credits).doc(`all_${day}`);
  const cap = settings.packsGenUserDay();
  const usd = settings.packsGenDailyUsd();
  await db.runTransaction(async (tx) => {
    const [u, a] = await Promise.all([tx.get(userRef), tx.get(allRef)]);
    const used = u.exists ? u.get('shots') || 0 : 0;
    const spent = a.exists ? a.get('usd') || 0 : 0;
    if (used + n > cap) fail(429, `That would pass today's ${cap} free reference shots (${used} used, ${n} asked). The count starts again at midnight, Lagos time.`, { code: 'DAILY_SHOTS', used, cap, asked: n });
    if (spent + cost > usd) fail(429, 'Reference shots have reached the daily limit for the whole site. Try again tomorrow.', { code: 'DAILY_SPEND' });
    tx.set(userRef, { key, day, shots: FieldValue.increment(n), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(allRef, { day, usd: FieldValue.increment(cost), shots: FieldValue.increment(n), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  await db.collection(COL.creditEvents).add({ key, day, n, usd: cost, kind: 'reserve', sheetId, at: FieldValue.serverTimestamp() });
}
async function refund(key, n, quality, sheetId, day, why, model) {
  if (!n) return;
  const { db, FieldValue } = admin();
  const cost = shotCost(model, quality) * n;
  await db.collection(COL.credits).doc(`${key}_${day}`).set({ shots: FieldValue.increment(-n) }, { merge: true });
  await db.collection(COL.credits).doc(`all_${day}`).set({ usd: FieldValue.increment(-cost), shots: FieldValue.increment(-n) }, { merge: true });
  await db.collection(COL.creditEvents).add({ key, day, n: -n, usd: -cost, kind: 'refund', why: String(why || '').slice(0, 200), sheetId, at: FieldValue.serverTimestamp() });
}
// Site spend that is not a user's shot (the free retry and the checks). Never blocks; only counts.
async function siteSpend(usd, sheetId, kind) {
  if (!usd || useStandIn()) return;
  const { db, FieldValue } = admin();
  const day = today();
  await db.collection(COL.credits).doc(`all_${day}`).set({ day, usd: FieldValue.increment(usd), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await db.collection(COL.creditEvents).add({ key: 'site', day, n: 0, usd, kind, sheetId, at: FieldValue.serverTimestamp() });
}
async function siteLeft() {
  const a = await admin().db.collection(COL.credits).doc(`all_${today()}`).get();
  return settings.packsGenDailyUsd() - (a.exists ? a.get('usd') || 0 : 0);
}

async function usage(who) {
  const s = await admin().db.collection(COL.credits).doc(`${payer(who)}_${today()}`).get();
  const used = s.exists ? Math.max(0, s.get('shots') || 0) : 0;
  const cap = settings.packsGenUserDay();
  return { day: today(), used, cap, left: Math.max(0, cap - used), on: settings.packsGenEnabled(), standIn: useStandIn(), quality: settings.packsGenQuality(), model: useStandIn() ? 'stand-in' : settings.packsGenModel(), provider: settings.packsGenProvider(), providers: MODELS.PROVIDERS };
}

// ---------- old angle sheets (aliases) ----------
function shotList(shots, expressions) {
  let list = shots === undefined || shots === null ? DEFAULT_SHOTS.slice() : Array.isArray(shots) ? shots : S.bad('shots', 'must be a list of shot names.');
  list = [...new Set(list.map(String))];
  for (const s of list) if (!SHOTS[s]) S.bad('shots', `${s} is not a shot. Use: ${DEFAULT_SHOTS.join(', ')}.`);
  const ex = expressions === undefined || expressions === null ? [] : Array.isArray(expressions) ? [...new Set(expressions.map(String))] : S.bad('expressions', 'must be a list.');
  for (const e of ex) if (!EXPRESSIONS.includes(e)) S.bad('expressions', `${e} is not an expression. Use: ${EXPRESSIONS.join(', ')}.`);
  const all = [...list, ...ex.map((e) => `expr_${e}`)];
  if (!all.length) S.bad('shots', 'pick at least one shot.');
  if (all.length > LIMITS.shotsPerSheet) S.bad('shots', `a sheet can have at most ${LIMITS.shotsPerSheet} shots.`);
  return all;
}
function promptFor(pack, shot) {
  const id = pack.identity || {};
  const traits = Object.entries(id.traits || {}).map(([k, v]) => `${k}: ${v}`).join('; ');
  const view = shot.startsWith('expr_') ? `Headshot, head and shoulders, facing the camera, with a clearly ${shot.slice(5)} expression.` : SHOTS[shot];
  return [
    'Character reference sheet image for video production.',
    'Keep exactly the same character as in the reference image(s): same face, body shape, proportions, colours, materials, hair and outfit. Do not redesign or restyle the character.',
    pack.name ? `Character: ${pack.name}.` : '',
    id.description ? `Description: ${id.description.slice(0, 1500)}` : '',
    traits ? `Traits: ${traits.slice(0, 1200)}.` : '',
    id.style ? `Style: ${id.style.slice(0, 400)}.` : '',
    id.avoid ? `Avoid: ${id.avoid.slice(0, 400)}.` : '',
    `Shot: ${view}`,
    'Plain light grey studio background, even soft lighting, the whole character in frame, one character only, no text, no labels, no watermark.',
  ].filter(Boolean).join('\n');
}

// ---------- starting a run ----------
// The pictures for one sheet: the ones the caller names (sourceItemId, or sourceItemIds: 1 to LIMITS.sourcesMax, any image in
// the pack, kept sheets included), else the cover. The first is read as the face reference, the second as the full-body one.
// It must be a picture already in the pack; nothing is uploaded here.
const refRolesFor = (n) => (n <= 1 ? ['any'] : ['face', 'body', ...Array(n - 2).fill('extra')]);
async function pickSources(pack, items, sourceItemIds) {
  if (sourceItemIds !== undefined && sourceItemIds !== null && sourceItemIds !== '') {
    const ids = Array.isArray(sourceItemIds) ? sourceItemIds : [sourceItemIds];
    if (ids.length < 1 || ids.length > LIMITS.sourcesMax) S.bad('sourceItemIds', `pick 1 to ${LIMITS.sourcesMax} pictures from this pack (best: a face picture first, then a full-body picture).`);
    if (new Set(ids.map(String)).size !== ids.length) S.bad('sourceItemIds', 'pick each picture only once.');
    return ids.map((raw) => {
      const it = items.find((i) => i.id === S.validItemId(raw, 'sourceItemId'));
      if (!it || it.family !== 'image') S.bad('sourceItemId', `${String(raw).slice(0, 40)} is not a picture in this pack. Get picture ids with get_pack.`);
      return it;
    });
  }
  const uploads = items.filter((i) => i.family === 'image' && i.set === 'images');
  const cover = items.find((i) => i.id === pack.coverItemId && i.family === 'image') || uploads[0] || items.find((i) => i.family === 'image' && i.set !== 'angles');
  if (!cover) fail(400, 'Upload at least one picture of the character first. Reference shots are made from your own pictures.', { code: 'NO_SOURCE' });
  return [cover];
}

async function templateList(ids) {
  const list = ids === undefined || ids === null || (Array.isArray(ids) && !ids.length) ? [T.defaultId()] : Array.isArray(ids) ? ids : [ids];
  const uniq = [...new Set(list.map(String))];
  if (uniq.length !== 1) S.bad('templateId', 'pick exactly one reference-shot template. Each run makes one sheet.');
  const out = [];
  for (const id of uniq) {
    const t = await T.get(id);
    if (!t) S.bad('templateIds', `${id.slice(0, 41)} is not a sheet template. List them with list_sheet_templates.`);
    if (t.kind !== 'character') S.bad('templateIds', `${t.name} is for ${t.kind} packs, which are not open yet.`);
    out.push(t);
  }
  return out;
}

// One image per sheet (Dec 24): the whole sheet is one job, one model call and one shot from the allowance.
// shots has a single entry, 'sheet'; panelOrder keeps the panels' display order for the prompt and the page.
function sheetPlan(t, order) {
  const panels = T.ordered(t, order);
  const rows = X.rowsFor(t.layout.grid, panels.map((q) => q.id), (id) => (t.panels.find((q) => q.id === id) || {}).section);
  return { panels, rows, anchor: null, shots: { sheet: { status: 'queued', attempt: 1, error: '', n: 0 } } };
}

function panelState(t, order) {
  const panels = T.ordered(t, order);
  const anchor = (panels.find((q) => q.anchor) || {}).id || null;
  const shots = {};
  panels.forEach((q, i) => { shots[q.id] = { status: anchor && q.id !== anchor ? 'waiting' : 'queued', attempt: 1, error: '', n: i }; });
  return { panels, anchor, shots };
}

// who must be able to edit the pack. Reference-shot run: input.templateIds (default: the default template),
// input.order (an order option such as face_last), input.note (one short line, e.g. the prop).
// Old angle call: input.shots / input.expressions without templateIds.
async function start(who, input = {}) {
  genOn();
  const { pack } = await S.mustAccess(input.packId, who, 'edit');
  if (pack.origin === 'likeness') fail(400, 'Reference shots for likeness packs open with the consent recording, which is not built yet.', { code: 'LIKENESS_UNVERIFIED' });
  const legacy = (input.shots !== undefined || input.expressions !== undefined) && (input.templateIds === undefined || input.templateIds === null) && (input.templateId === undefined || input.templateId === null);
  const items = await S.listItems(pack.id);
  const sources = await pickSources(pack, items, input.sourceItemId !== undefined ? input.sourceItemId : input.sourceItemIds);
  const quality = input.quality === undefined ? settings.packsGenQuality() : ['medium', 'high'].includes(input.quality) ? input.quality : S.bad('quality', "must be 'medium' or 'high'.");
  const note = S.text('note', input.note, LIMITS.noteMax);
  // Two or more pictures: the first is the face reference, the second the full-body one, the rest more of the same subject.
  const sourceRoles = refRolesFor(sources.length);
  const { db, FieldValue } = admin();
  const day = today();
  const key = payer(who);
  const standIn = useStandIn();
  const baseModel = settings.packsGenModel();
  const provider = input.provider === undefined || input.provider === null || input.provider === '' ? settings.packsGenProvider() : MODELS.PROVIDERS.includes(input.provider) ? input.provider : S.bad('provider', "must be 'gemini' or 'openrouter'.");

  let plans;
  if (legacy) {
    const shots = shotList(input.shots, input.expressions);
    plans = [{ legacy: true, shots: Object.fromEntries(shots.map((s) => [s, { status: 'queued', attempt: 1, error: '' }])), count: shots.length, model: OPENROUTER_MODEL }];
  } else {
    const templates = await templateList(input.templateId !== undefined ? input.templateId : input.templateIds);
    if (input.order !== undefined && input.order !== null && templates.length !== 1) S.bad('order', 'an order option works with one template at a time.');
    plans = templates.map((t) => {
      if (input.order && !t.orderOptions[input.order]) S.bad('order', `${t.name} has no order called ${String(input.order).slice(0, 30)}. It has: ${Object.keys(t.orderOptions).join(', ') || 'none'}.`);
      const st = sheetPlan(t, input.order || null);
      return { t, ...st, count: 1, model: t.model || baseModel };
    });
  }
  const total = plans.reduce((n, x) => n + x.count, 0);
  if (total > LIMITS.shotsPerRun) S.bad('templateIds', `that is ${total} shots; one run can make up to ${LIMITS.shotsPerRun}.`);
  const sheetCount = (await S.packRef(pack.id).collection('sheets').count().get()).data().count;
  if (sheetCount + plans.length > LIMITS.sheetsPerPack) fail(429, `A pack can have up to ${LIMITS.sheetsPerPack} reference sheets. Delete an old one first.`, { code: 'SHEET_LIMIT' });
  await checkLimits([rule('packs_gen_min', M.whoKey(who), { limit: 10, windowSec: 60 })]);
  const runId = S.newSheetId();
  // One reservation for the whole run, so a run is never half-started.
  await reserve(key, total, quality, runId, plans.length === 1 ? plans[0].model : baseModel);

  const out = [];
  const b = db.batch();
  for (const plan of plans) {
    const sheetId = plans.length === 1 && plan.legacy ? runId : S.newSheetId();
    const doc = {
      status: 'running', quality, sources: sources.map((s) => s.id), shots: plan.shots, payer: key, day, standIn, runId,
      model: standIn ? 'stand-in' : plan.model, provider, note: note || '', createdBy: M.whoKey(who), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    };
    if (!plan.legacy) {
      Object.assign(doc, {
        mode: 'one_image', templateId: plan.t.id, templateVersion: plan.t.version, templateName: plan.t.name, template: plan.t, order: input.order || null, anchor: null,
        panelOrder: plan.panels.map((q) => q.id), rows: plan.rows.map((r) => r.join(',')), sourceRoles,
      });
    }
    b.set(S.sheetRef(pack.id, sheetId), doc);
    for (const [shot, st] of Object.entries(plan.shots)) {
      if (st.status === 'queued') b.set(db.collection(COL.jobs).doc(`${sheetId}_${shot}_1`), { packId: pack.id, sheetId, shot, attempt: 1, status: 'queued', createdAt: FieldValue.serverTimestamp() });
    }
    out.push(plan.legacy ? { sheetId, shots: Object.keys(plan.shots) } : { sheetId, templateId: plan.t.id, name: plan.t.name, shots: ['sheet'], panels: plan.panels.map((q) => q.id) });
  }
  await b.commit();
  const res = {
    runId, packId: pack.id, sheets: out, shotsUsed: total, quality, standIn, provider, sources: sources.map((x) => x.id), sourceRoles,
    note: legacy ? 'Shots are being made. Check with get_reference_sheet, then keep, redo or delete each one.' : 'The whole sheet is being made as one picture, usually in 15 to 40 seconds. Check with get_reference_sheet (shot "sheet"), then keep, redo or delete it.',
    usage: await usage(who),
  };
  if (legacy) Object.assign(res, { sheetId: out[0].sheetId, shots: out[0].shots });
  return res;
}

// ---------- reading ----------
function candLink(pack, sheetId, shot, st, who) {
  if (!st.candidatePath) return null;
  const { token } = F.signLink({ packId: pack.id, itemId: `${sheetId}:${shot}`, version: st.attempt, shareId: who.shareId, minutes: 60 });
  return F.linkUrl(token);
}

// A kept shot points at its saved item, so the review page can show it instead of an empty frame.
function keptLink(pack, st, who) {
  try {
    const { token } = F.signLink({ packId: pack.id, itemId: st.itemId, version: st.itemVersion || 1, shareId: who.shareId, minutes: 60 });
    return F.linkUrl(token);
  } catch (e) { return null; }
}

function sheetView(pack, id, d, who) {
  const t = d.template || null;
  const one = d.mode === 'one_image';
  const meta = (shot) => (one && t && shot === 'sheet' ? { label: `${t.name} (whole sheet)`, view: null, framing: null } : t ? t.panels.find((q) => q.id === shot) : null);
  const shots = Object.entries(d.shots || {}).map(([shot, st]) => {
    const q = meta(shot);
    return {
      shot, label: q ? q.label : shot.replace(/^expr_/, '').replace(/_/g, ' '), view: q ? q.view : null, framing: q ? q.framing : null, crop: q && q.crop ? q.crop : undefined,
      anchor: d.anchor === shot || undefined, status: st.status, attempt: st.attempt, error: st.error || '', errorCode: st.errorCode || null, provider: st.provider || null,
      score: Number.isFinite(st.score) ? st.score : null, problem: st.problem || '', flagged: st.flagged === true, retried: st.retried === true,
      orientation: st.orientation ? { checked: st.orientation.checked === true, mirrored: st.orientation.mirrored || [], problems: st.orientation.problems || [], unchecked: st.orientation.unchecked || [] } : undefined,
      itemId: st.itemId || null, previewUrl: st.status === 'ready' ? candLink(pack, id, shot, st, who) : st.status === 'kept' && st.itemId && st.itemVersion ? keptLink(pack, st, who) : null, n: st.n,
    };
  });
  if (d.panelOrder) shots.sort((a, b) => d.panelOrder.indexOf(a.shot) - d.panelOrder.indexOf(b.shot));
  else {
    const order = [...DEFAULT_SHOTS, ...EXPRESSIONS.map((e) => `expr_${e}`)];
    shots.sort((a, b) => order.indexOf(a.shot) - order.indexOf(b.shot));
  }
  shots.forEach((x) => delete x.n);
  return {
    sheetId: id, packId: pack.id, runId: d.runId || id, status: d.status, quality: d.quality, provider: d.provider || 'openrouter', standIn: d.standIn === true, sources: d.sources || [],
    templateId: d.templateId || null, templateName: d.templateName || (d.templateId ? d.templateId : 'Angle sheet (old)'), order: d.order || null,
    suits: t ? t.suits : [], background: t ? t.layout.background : null, sheetItemId: d.sheetItemId || null, note: d.note || '', shots,
    mode: one ? 'one_image' : 'panels', sourceRoles: d.sourceRoles || null, aspect: d.aspect || null,
    createdAt: S.iso(d.createdAt), updatedAt: S.iso(d.updatedAt),
    panels: t && d.panelOrder ? d.panelOrder.map((pid) => { const q = t.panels.find((x) => x.id === pid) || {}; return { id: pid, label: q.label || pid }; }) : [],
    rows: Array.isArray(d.rows) ? d.rows.map((r) => String(r).split(',')) : null,
    error: d.lastError && d.status !== 'running' && Object.values(d.shots || {}).some((x) => x.status === 'failed') ? { code: d.lastError.code || null, message: d.lastError.message || '' } : null,
  };
}

async function get(who, { packId, sheetId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const s = await S.sheetRef(pack.id, S.validSheetId(sheetId)).get();
  if (!s.exists) fail(404, 'No reference sheet with that id on this pack.', { code: 'NOT_FOUND' });
  const d = s.data();
  // Kept shots: link the saved item (its current version), or say it was deleted from the pack.
  for (const st of Object.values(d.shots || {})) {
    if (st.status !== 'kept' || !st.itemId) continue;
    const it = await S.loadItem(pack.id, st.itemId).catch(() => null);
    if (it) st.itemVersion = it.version || 1; else st.itemId = null;
  }
  return sheetView(pack, s.id, d, who);
}

async function listSheets(who, { packId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const snap = await S.packRef(pack.id).collection('sheets').orderBy('createdAt', 'desc').limit(LIMITS.sheetsPerPack).get();
  return {
    packId: pack.id,
    sheets: snap.docs.map((d) => ({
      sheetId: d.id, runId: d.get('runId') || d.id, status: d.get('status'), quality: d.get('quality'), standIn: d.get('standIn') === true,
      templateId: d.get('templateId') || null, templateName: d.get('templateName') || 'Angle sheet (old)', sheetItemId: d.get('sheetItemId') || null, mode: d.get('mode') === 'one_image' ? 'one_image' : 'panels',
      shots: Object.entries(d.get('shots') || {}).map(([shot, st]) => ({ shot, status: st.status, flagged: st.flagged === true })),
      createdAt: S.iso(d.get('createdAt')),
    })),
  };
}

// ---------- finishing a sheet ----------
// Builds the combined sheet picture from the kept panels, once, when nothing in the sheet is still open.
async function buildCombined(pack, sheetId, d) {
  const t = d.template;
  const kept = (d.panelOrder || []).filter((p) => d.shots[p] && d.shots[p].status === 'kept' && d.shots[p].itemId);
  if (!t || kept.length < 2 || d.sheetItemId) return null;
  const panels = [];
  for (const p of kept) {
    const it = await S.loadItem(pack.id, d.shots[p].itemId);
    if (!it) continue;
    panels.push({ id: p, buf: await F.readFile(it.path), section: (t.panels.find((q) => q.id === p) || {}).section });
  }
  if (panels.length < 2) return null;
  let swatches = [];
  if (t.layout.extras.includes('colour_swatches')) {
    const front = panels.find((q) => q.id === 'front') || panels[0];
    swatches = await X.palette(front.buf, t.layout.background).catch(() => []);
  }
  const buf = await X.composeSheet({ panels, grid: t.layout.grid, background: t.layout.background, panelAspect: t.layout.panelAspect, swatches });
  // The server adds it as the pack's owner (the person, or the agent for its own packs).
  const who = pack.ownerType === 'agent' ? { type: 'agent', agentId: pack.ownerAgentId, ownerUid: null } : { type: 'person', uid: String(pack.ownerUid || '') };
  const out = await I.add(who, pack.id, buf, `${t.id}-sheet.png`, {
    set: 'angles', label: `${pack.name}: ${t.name} (whole sheet)`.slice(0, LIMITS.label),
    tags: ['reference-shot', 'sheet', t.id.replace(/_/g, '-'), ...t.suits.map((m) => `for-${m}`), ...(d.standIn ? ['stand-in'] : [])].slice(0, LIMITS.itemTags),
    source: d.standIn ? 'standin' : 'generated', sheetId,
    refShot: { templateId: t.id, panel: 'sheet', view: '', framing: '', suits: t.suits, combined: true },
    notes: `${kept.length} kept panels on one picture${swatches.length ? `, with colour swatches ${swatches.join(' ')}` : ''}. No text is drawn on it; each panel is also its own file.`,
  });
  return out.item.itemId;
}

async function settle(packId, sheetId) {
  const ref = S.sheetRef(packId, sheetId);
  const s = await ref.get();
  if (!s.exists) return;
  const d = s.data();
  const st = Object.values(d.shots || {}).map((x) => x.status);
  const open = st.some((x) => ['waiting', 'queued', 'running', 'ready'].includes(x));
  const status = d.status === 'cancelled' ? 'cancelled' : open ? 'running' : 'done';
  const patch = {};
  if (status !== d.status) patch.status = status;
  if (!open && d.templateId && !d.sheetItemId && d.mode !== 'one_image') {
    const packSnap = await S.packRef(packId).get();
    const id = packSnap.exists ? await buildCombined({ id: packId, ...packSnap.data() }, sheetId, d).catch((e) => { console.warn('[packs] combined sheet failed', e.message); return null; }) : null;
    if (id) patch.sheetItemId = id;
  }
  if (Object.keys(patch).length) await ref.update({ ...patch, updatedAt: new Date() });
}

// The anchor (face) is done or gone: queue the panels that were waiting for it.
async function release(packId, sheetId) {
  const { db, FieldValue } = admin();
  const ref = S.sheetRef(packId, sheetId);
  const queued = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('status') === 'cancelled') return [];
    const list = Object.entries(s.get('shots') || {}).filter(([, st]) => st.status === 'waiting').map(([k, st]) => [k, st.attempt || 1]);
    if (!list.length) return [];
    const patch = { updatedAt: FieldValue.serverTimestamp() };
    for (const [k] of list) patch[`shots.${k}.status`] = 'queued';
    tx.update(ref, patch);
    for (const [k, a] of list) tx.set(db.collection(COL.jobs).doc(`${sheetId}_${k}_${a}`), { packId, sheetId, shot: k, attempt: a, status: 'queued', createdAt: FieldValue.serverTimestamp() });
    return list.map(([k]) => k);
  });
  return queued;
}

function itemFor(pack, d, shot, st) {
  const t = d.template;
  if (!t) {
    const label = shot.startsWith('expr_') ? `${shot.slice(5)} expression` : shot.replace(/_/g, ' ');
    return { label: `${pack.name}: ${label}`, tags: ['angle', 'reference-shot', shot.replace(/_/g, '-'), ...(d.standIn ? ['stand-in'] : [])], refShot: null };
  }
  if (d.mode === 'one_image' && shot === 'sheet') {
    const tags = ['reference-shot', 'sheet', t.id.replace(/_/g, '-'), ...t.suits.map((m) => `for-${m}`), ...(d.standIn ? ['stand-in'] : [])];
    return {
      label: `${pack.name}: ${t.name}`,
      tags: [...new Set(tags)].slice(0, LIMITS.itemTags),
      refShot: { templateId: t.id, panel: 'sheet', view: '', framing: '', suits: t.suits, combined: true, panels: d.panelOrder || [], oneImage: true },
    };
  }
  const q = t.panels.find((x) => x.id === shot) || { id: shot, label: shot, view: '', framing: '', tags: [] };
  const tags = ['reference-shot', t.id.replace(/_/g, '-'), q.view.replace(/_/g, '-'), q.framing.replace(/_/g, '-'), ...q.tags, ...(q.crop ? ['headless'] : []), ...t.suits.map((m) => `for-${m}`), ...(d.standIn ? ['stand-in'] : []), ...(st.flagged ? ['check-flagged'] : [])];
  return {
    label: `${pack.name}: ${q.label}`,
    tags: [...new Set(tags.filter(Boolean))].slice(0, LIMITS.itemTags),
    refShot: { templateId: t.id, panel: q.id, view: q.view, framing: q.framing, suits: t.suits, score: Number.isFinite(st.score) ? st.score : null },
  };
}

// decision: keep (save it to Reference shots), redo (make it again, uses one shot; 'regenerate' is the old
// word), delete (throw it away; 'discard' is the old word).
async function decide(who, { packId, sheetId, shot, decision }) {
  M.on();
  const dec = { regenerate: 'redo', discard: 'delete' }[decision] || decision;
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const ref = S.sheetRef(pack.id, S.validSheetId(sheetId));
  const s = await ref.get();
  if (!s.exists) fail(404, 'No reference sheet with that id on this pack.', { code: 'NOT_FOUND' });
  const d = s.data();
  const st = (d.shots || {})[shot];
  if (!st) S.bad('shot', `this sheet has no shot called ${String(shot).slice(0, 40)}.`);
  if (!['keep', 'redo', 'delete'].includes(dec)) S.bad('decision', "must be 'keep', 'redo' or 'delete'.");
  const { db, FieldValue } = admin();
  if (dec === 'keep') {
    if (st.status !== 'ready') fail(409, `This shot is ${st.status}, so there is nothing to keep yet.`, { code: 'NOT_READY' });
    const buf = await F.readFile(st.candidatePath);
    const meta = itemFor(pack, d, shot, st);
    const one = d.mode === 'one_image' && shot === 'sheet';
    const out = await I.add(who, pack.id, buf, one ? `${d.templateId}-sheet.png` : `${shot}.png`, {
      set: 'angles', label: meta.label.slice(0, LIMITS.label), tags: meta.tags, source: d.standIn ? 'standin' : 'generated', shot, sheetId: s.id, refShot: meta.refShot, parentItemId: (d.sources || [])[0],
      notes: d.standIn ? 'Stand-in shot made in the test preview (no image model was called).' : one
        ? `Made by AI (${st.provider || 'the image model'}) in one picture from this pack's own pictures: ${d.templateName}, panels left to right, top to bottom: ${(d.panelOrder || []).join(', ')}. No text is drawn on it.`
        : `Made by AI (${st.provider || 'the image model'}) from this pack's own pictures${d.templateName ? `, ${d.templateName}` : ''}.${st.flagged ? ` The check flagged it: ${st.problem || 'low score'}.` : ''}`,
    });
    await F.removeFile(st.candidatePath);
    const kp = { [`shots.${shot}.status`]: 'kept', [`shots.${shot}.itemId`]: out.item.itemId, [`shots.${shot}.candidatePath`]: null, updatedAt: FieldValue.serverTimestamp() };
    if (one) kp.sheetItemId = out.item.itemId;
    await ref.update(kp);
    await settle(pack.id, s.id);
    return { shot, status: 'kept', item: out.item };
  }
  if (dec === 'delete') {
    if (!['ready', 'failed', 'waiting', 'queued'].includes(st.status)) fail(409, `This shot is ${st.status}. Only a finished, failed or waiting shot can be deleted.`, { code: 'NOT_READY' });
    if (st.candidatePath) await F.removeFile(st.candidatePath);
    await ref.update({ [`shots.${shot}.status`]: 'discarded', [`shots.${shot}.candidatePath`]: null, updatedAt: FieldValue.serverTimestamp() });
    if (['waiting', 'queued'].includes(st.status)) await refund(d.payer, 1, d.quality, s.id, d.day || today(), 'deleted before it was made', d.model);
    if (d.anchor === shot) await release(pack.id, s.id);
    await settle(pack.id, s.id);
    return { shot, status: 'discarded' };
  }
  // redo
  genOn();
  if (!['ready', 'failed', 'discarded'].includes(st.status)) fail(409, `This shot is ${st.status}. Wait for it to finish before making it again.`, { code: 'NOT_READY' });
  if (d.status === 'cancelled') fail(409, 'This sheet was cancelled. Start a new one instead.', { code: 'CANCELLED' });
  if ((st.attempt || 1) >= 6) fail(429, d.mode === 'one_image' ? 'This sheet has been made 6 times. Start a new one if you still want a different one.' : 'This shot has been made 6 times. Start a new sheet if you still want a different one.', { code: 'TOO_MANY_TRIES' });
  await reserve(d.payer || payer(who), 1, d.quality, s.id, d.model);
  const attempt = (st.attempt || 1) + 1;
  if (st.candidatePath) await F.removeFile(st.candidatePath);
  await ref.update({ status: 'running', [`shots.${shot}`]: { status: 'queued', attempt, error: '', n: st.n === undefined ? null : st.n }, day: today(), updatedAt: FieldValue.serverTimestamp() });
  await db.collection(COL.jobs).doc(`${s.id}_${shot}_${attempt}`).set({ packId: pack.id, sheetId: s.id, shot, attempt, status: 'queued', createdAt: FieldValue.serverTimestamp() });
  return { shot, status: 'queued', attempt };
}

// Keep every finished shot on a sheet at once.
async function keepAll(who, { packId, sheetId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const s = await S.sheetRef(pack.id, S.validSheetId(sheetId)).get();
  if (!s.exists) fail(404, 'No reference sheet with that id on this pack.', { code: 'NOT_FOUND' });
  const ready = Object.entries(s.get('shots') || {}).filter(([, st]) => st.status === 'ready').map(([k]) => k);
  const kept = [];
  for (const shot of ready) kept.push((await decide(who, { packId: pack.id, sheetId: s.id, shot, decision: 'keep' })).item.itemId);
  return { sheetId: s.id, kept: kept.length, itemIds: kept };
}

// Cancel: shots not yet made are dropped and their credits go back. Finished shots stay for review.
async function cancel(who, { packId, sheetId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const ref = S.sheetRef(pack.id, S.validSheetId(sheetId));
  const s = await ref.get();
  if (!s.exists) fail(404, 'No reference sheet with that id on this pack.', { code: 'NOT_FOUND' });
  const d = s.data();
  const patch = { status: 'cancelled', updatedAt: new Date() };
  let back = 0;
  for (const [shot, st] of Object.entries(d.shots || {})) {
    if (st.status === 'queued' || st.status === 'waiting') {
      patch[`shots.${shot}.status`] = 'cancelled';
      back += 1;
    }
  }
  await ref.update(patch);
  await refund(d.payer, back, d.quality, s.id, d.day || today(), 'cancelled', d.model);
  return { sheetId: s.id, status: 'cancelled', creditsBack: back };
}

// ---------- making one shot ----------
async function toPng(buf) {
  return sharp(buf).png().toBuffer();
}

// Makes, checks (and once retries) one panel. Returns { buf, provider, score, problem, flagged, retried }.
async function makePanel(pack, d, shot, refs, hasAnchor, attempt) {
  const t = d.template;
  const panel = t ? t.panels.find((q) => q.id === shot) : null;
  if (useStandIn()) {
    let buf = panel ? standin.drawPanel(panel, attempt * 7) : standin.draw(shot, attempt * 7);
    if (panel && panel.crop === 'no_head') buf = await X.cropNoHead(buf, 0.26);
    return { buf, provider: 'stand-in', score: null, problem: '', flagged: false, retried: false };
  }
  if (!panel) {
    const out = await MODELS.makeImage(promptFor(pack, shot), refs, { model: OPENROUTER_MODEL, fallback: settings.packsGenFallbackModel(), quality: d.quality, aspect: '1:1', provider: d.provider || 'openrouter' });
    return { buf: await toPng(out.buf), provider: out.provider, score: null, problem: '', flagged: false, retried: false };
  }
  const prompt = P.panelPrompt(pack, t, panel, { refCount: refs.length, hasAnchor, note: d.note });
  const opts = { model: d.model, fallback: settings.packsGenFallbackModel(), quality: d.quality, aspect: t.layout.panelAspect, provider: d.provider || 'openrouter' };
  const checkOn = settings.packsCheckEnabled();
  let best = null;
  for (let round = 0; round < 2; round++) {
    if (round === 1) {
      if ((await siteLeft()) < MODELS.costOf(d.model, d.quality)) break; // never pass the site cap for a free retry
      await siteSpend(MODELS.costOf(d.model, d.quality), d.runId, 'auto-retry');
    }
    const out = await MODELS.makeImage(prompt, refs, opts);
    const buf = await toPng(out.buf);
    let verdict = null;
    if (checkOn) {
      verdict = await MODELS.check(settings.packsCheckModel(), P.checkPrompt(panel, panel.crop === 'no_head'), refs.slice(0, 3), buf, { provider: d.provider || 'openrouter', geminiModel: settings.packsCheckGeminiModel() });
      await siteSpend(MODELS.CHECK_COST, d.runId, 'check');
    }
    const score = P.scoreOf(verdict);
    const cand = { buf, provider: out.provider, score, problem: verdict && verdict.problem ? String(verdict.problem).slice(0, 120) : '', chinY: verdict ? Number(verdict.chin_y) : NaN, retried: round === 1 };
    if (!best || (score !== null && (best.score === null || score > best.score))) best = cand;
    if (score === null || score >= CHECK_MIN) break;
  }
  best.flagged = best.score !== null && best.score < CHECK_MIN;
  if (panel.crop === 'no_head') best.buf = await X.cropNoHead(best.buf, best.chinY);
  delete best.chinY;
  return best;
}

// Makes a whole sheet in ONE model call (Dec 24). refs: the pack pictures, in sourceRoles order.
async function makeSheet(pack, d, refs, attempt) {
  const t = d.template;
  const rows = Array.isArray(d.rows) && d.rows.length ? d.rows.map((r) => String(r).split(',')) : [d.panelOrder || t.panels.map((q) => q.id)];
  if (useStandIn()) {
    // Tests only: the stand-in panels drawn onto one picture, so the page and the flow can be checked with no model.
    const panels = [];
    for (const pid of rows.flat()) {
      const q = t.panels.find((x) => x.id === pid);
      let buf = standin.drawPanel(q, attempt * 7);
      if (q.crop === 'no_head') buf = await X.cropNoHead(buf, 0.26);
      panels.push({ id: pid, buf, section: q.section });
    }
    const buf = await X.composeSheet({ panels, grid: t.layout.grid, background: t.layout.background, panelAspect: t.layout.panelAspect, swatches: [] });
    return { buf, provider: 'stand-in', aspect: P.sheetAspect(t, rows), usd: 0, prompt: '' };
  }
  const aspect = P.sheetAspect(t, rows);
  const prompt = P.sheetPrompt(pack, t, { rows, refRoles: d.sourceRoles && d.sourceRoles.length === refs.length ? d.sourceRoles : refRolesFor(refs.length), note: d.note });
  // No hidden fallback: only the service the owner picked is called.
  const out = await MODELS.makeImage(prompt, refs, { model: d.model, fallback: null, quality: d.quality, aspect, provider: d.provider || 'openrouter' });
  let buf = await toPng(out.buf);
  // AW-11: check which way every side and three-quarter panel faces, mirror a panel drawn the wrong way round,
  // and list what a mirror cannot fix. One check call (about $0.002), only when the check is switched on.
  let orientation = { checked: false, mirrored: [], problems: [] };
  if (settings.packsCheckEnabled()) {
    const panelRows = rows.map((r) => r.map((pid) => t.panels.find((x) => x.id === pid)).filter(Boolean)).filter((r) => r.length);
    const check = (pr, rf, b) => MODELS.check(settings.packsCheckModel(), pr, rf, b, { provider: d.provider || 'openrouter', geminiModel: settings.packsCheckGeminiModel(), maxTokens: 2500 });
    const o = await O.orientSheet(buf, panelRows, check);
    buf = o.buf;
    orientation = { checked: o.checked, mirrored: o.mirrored, problems: o.problems, unchecked: o.unchecked, asked: o.asked };
    console.log('[packs] sheet orientation', JSON.stringify({ packId: pack.id, attempt, ...orientation, report: o.report }));
  }
  return { buf, provider: out.provider, aspect, usd: (out.usd || 0) + (orientation.checked ? MODELS.CHECK_COST * (1 + orientation.asked) : 0), prompt, orientation };
}

// Runs one job (called by the packsWorker trigger). Safe to run twice: only a queued job is taken.
async function runJob(jobId) {
  const { db, FieldValue } = admin();
  const jobRef = db.collection(COL.jobs).doc(jobId);
  const job = await db.runTransaction(async (tx) => {
    const j = await tx.get(jobRef);
    if (!j.exists || j.get('status') !== 'queued') return null;
    tx.update(jobRef, { status: 'running', startedAt: FieldValue.serverTimestamp() });
    return j.data();
  });
  if (!job) return { skipped: true };
  const sheetRef = S.sheetRef(job.packId, job.sheetId);
  const [packSnap, sheetSnap] = await Promise.all([S.packRef(job.packId).get(), sheetRef.get()]);
  const st = sheetSnap.exists ? (sheetSnap.get('shots') || {})[job.shot] : null;
  if (!packSnap.exists || !st || st.status !== 'queued' || st.attempt !== job.attempt) {
    await jobRef.update({ status: 'dropped' });
    return { dropped: true };
  }
  const pack = { id: packSnap.id, ...packSnap.data() };
  const sheet = sheetSnap.data();
  const isAnchor = sheet.anchor === job.shot;
  await sheetRef.update({ [`shots.${job.shot}.status`]: 'running' });
  try {
    const refs = [];
    for (const id of sheet.sources || []) {
      const it = await S.loadItem(pack.id, id);
      if (it) refs.push(await X.fitRef(await F.readFile(it.path), it.mime));
    }
    if (!refs.length) throw new Error('the source picture was deleted');
    // Every panel but the anchor also gets the anchor's face, last.
    let hasAnchor = false;
    const a = sheet.anchor && !isAnchor ? (sheet.shots || {})[sheet.anchor] : null;
    if (a) {
      let path = a.candidatePath || null;
      if (!path && a.itemId) { const it = await S.loadItem(pack.id, a.itemId); path = it ? it.path : null; }
      if (path) { refs.push({ buf: await F.readFile(path), mime: 'image/png' }); hasAnchor = true; }
    }
    const one = sheet.mode === 'one_image' && job.shot === 'sheet';
    const made = one ? await makeSheet(pack, sheet, refs, job.attempt) : await makePanel(pack, sheet, job.shot, refs, hasAnchor, job.attempt);
    const kind = F.sniff(made.buf, 'shot.png');
    if (!kind || kind.family !== 'image') throw new Error('the model returned something that is not a picture');
    const path = F.filePath(pack.id, `_sheets/${job.sheetId}`, `${job.shot}-${job.attempt}.${kind.ext}`);
    await F.saveFile(path, made.buf, kind.mime);
    // The sheet may have been cancelled while the shot was being made: keep the finished shot for review anyway.
    await sheetRef.update({
      [`shots.${job.shot}`]: one
        ? { status: 'ready', attempt: job.attempt, candidatePath: path, provider: made.provider, error: '', score: null, problem: (made.orientation && made.orientation.problems || []).join('; ').slice(0, 600), flagged: !!(made.orientation && made.orientation.problems && made.orientation.problems.length), retried: false, n: 0, usd: Number.isFinite(made.usd) ? made.usd : null, orientation: made.orientation || null }
        : { status: 'ready', attempt: job.attempt, candidatePath: path, provider: made.provider, error: '', score: made.score, problem: made.problem, flagged: made.flagged, retried: made.retried, n: st.n === undefined ? null : st.n },
      ...(one ? { aspect: made.aspect, lastError: null } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await jobRef.update({ status: 'done', provider: made.provider, score: made.score === undefined ? null : made.score, usd: Number.isFinite(made.usd) ? made.usd : null, doneAt: FieldValue.serverTimestamp() });
    return { ok: true, provider: made.provider, score: made.score };
  } catch (e) {
    const msg = String(e.message || e).slice(0, 300);
    const c = e.code ? { code: e.code, message: e.userMessage } : /source picture was deleted/.test(msg)
      ? { code: 'SOURCE_GONE', message: 'The picture this was made from was deleted from the pack.' }
      : /not a picture/.test(msg) ? { code: 'EMPTY', message: 'The image model answered with something that is not a picture. Try again.' } : MODELS.classify(e, sheet.provider);
    const back = ' Nothing was saved and this shot was not counted.';
    // Server log for every failure (Cloud Logging), with the raw provider answer but never a key.
    console.error('[packs] shot failed', JSON.stringify({ code: c.code, packId: job.packId, sheetId: job.sheetId, shot: job.shot, attempt: job.attempt, provider: sheet.provider, model: sheet.model, raw: msg }));
    const patch = { [`shots.${job.shot}`]: { status: 'failed', attempt: job.attempt, error: c.message + back, errorCode: c.code, n: st.n === undefined ? null : st.n }, lastError: { code: c.code, message: c.message, at: new Date() }, updatedAt: FieldValue.serverTimestamp() };
    // The other panels copy the face: when the face fails, they cannot be made, so they fail too and are given back.
    let waiting = [];
    if (isAnchor) {
      waiting = Object.entries(sheet.shots || {}).filter(([k, x]) => k !== job.shot && x.status === 'waiting').map(([k]) => k);
      for (const k of waiting) patch[`shots.${k}`] = { ...(sheet.shots[k] || {}), status: 'failed', error: `Not made, because the face shot failed: ${c.message}`, errorCode: c.code };
    }
    await sheetRef.update(patch);
    await jobRef.update({ status: 'failed', error: msg, code: c.code, doneAt: FieldValue.serverTimestamp() });
    await refund(sheet.payer, 1 + waiting.length, sheet.quality, job.sheetId, sheet.day || today(), `${c.code}: ${msg}`, sheet.model);
    await admin().db.collection(COL.creditEvents).add({ key: 'log', kind: 'gen_error', code: c.code, raw: msg, packId: job.packId, sheetId: job.sheetId, shot: job.shot, provider: sheet.provider || '', model: sheet.model || '', at: FieldValue.serverTimestamp() }).catch(() => {});
    return { ok: false, error: msg };
  } finally {
    if (isAnchor) await release(job.packId, job.sheetId).catch((e) => console.warn('[packs] release failed', e.message));
    await settle(job.packId, job.sheetId).catch(() => {});
  }
}

async function templates() {
  M.on();
  const list = await T.all();
  return { templates: list.map(T.publicView), defaultTemplateId: T.defaultId(), note: 'Each run makes one template as ONE picture (the whole sheet) and counts as one of your 60 free shots a day.' };
}

module.exports = { makeSheet, sheetPlan, start, get, listSheets, decide, keepAll, cancel, usage, runJob, templates, promptFor, shotList, payer, release, settle, OPENROUTER_MODEL, OPENAI_MODEL };
