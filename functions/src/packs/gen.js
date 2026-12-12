// Angle sheets: shots made from a pack's own pictures by an image model, reviewed one by one.
//
// Flow: start() reserves the shots against the daily caps and writes one pack_jobs doc per shot. The
// packsWorker trigger makes each shot (OpenRouter openai/gpt-5.4-image-2, then OpenAI gpt-image-2 directly if
// OpenRouter fails) and saves it as a candidate on the sheet. The owner then keeps, regenerates or discards each
// shot. A kept shot becomes an item in the Angles set. A failed or cancelled shot gives its credit back.
//
// Caps (the user's answers, Dec 12): 60 free shots per person per day (an agent's shots count against its owner,
// or against the agent when it has no owner), and an overall daily spend cap (PACKS_GEN_DAILY_USD, $10).
// The emulator and the preview use a stand-in (PACKS_GEN_STANDIN): no model is called and nothing costs money.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const settings = require('../lib/settings');
const { COL, SHOTS, DEFAULT_SHOTS, EXPRESSIONS, SHOT_COST, LIMITS } = require('./config');
const S = require('./store');
const F = require('./files');
const M = require('./manage');
const I = require('./items');
const standin = require('./standin');

const OPENROUTER_MODEL = 'openai/gpt-5.4-image-2';
const OPENAI_MODEL = 'gpt-image-2';

function genOn() {
  M.on();
  if (!settings.packsGenEnabled()) fail(503, 'Making angle shots is switched off right now. You can still upload your own angles.', { code: 'PACKS_GEN_OFF' });
}

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const payer = (who) => (who.type === 'person' ? `u:${who.uid}` : who.ownerUid ? `u:${who.ownerUid}` : `a:${who.agentId}`);
const haveKey = () => !!(process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY);
const useStandIn = () => settings.packsGenStandIn() || (!!process.env.FUNCTIONS_EMULATOR && !haveKey());

// Reserves n shots for a payer, inside both caps, in one transaction. Throws 429 when a cap is reached.
async function reserve(key, n, quality, sheetId) {
  const { db, FieldValue } = admin();
  const day = today();
  const cost = (useStandIn() ? SHOT_COST.standin : SHOT_COST[quality]) * n;
  const userRef = db.collection(COL.credits).doc(`${key}_${day}`);
  const allRef = db.collection(COL.credits).doc(`all_${day}`);
  const cap = settings.packsGenUserDay();
  const usd = settings.packsGenDailyUsd();
  await db.runTransaction(async (tx) => {
    const [u, a] = await Promise.all([tx.get(userRef), tx.get(allRef)]);
    const used = u.exists ? u.get('shots') || 0 : 0;
    const spent = a.exists ? a.get('usd') || 0 : 0;
    if (used + n > cap) fail(429, `That would pass today's ${cap} free angle shots (${used} used, ${n} asked). The count starts again at midnight, Lagos time.`, { code: 'DAILY_SHOTS', used, cap });
    if (spent + cost > usd) fail(429, 'Angle shots have reached the daily limit for the whole site. Try again tomorrow.', { code: 'DAILY_SPEND' });
    tx.set(userRef, { key, day, shots: FieldValue.increment(n), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(allRef, { day, usd: FieldValue.increment(cost), shots: FieldValue.increment(n), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  await db.collection(COL.creditEvents).add({ key, day, n, usd: cost, kind: 'reserve', sheetId, at: FieldValue.serverTimestamp() });
}
async function refund(key, n, quality, sheetId, day, why) {
  if (!n) return;
  const { db, FieldValue } = admin();
  const cost = (useStandIn() ? SHOT_COST.standin : SHOT_COST[quality]) * n;
  await db.collection(COL.credits).doc(`${key}_${day}`).set({ shots: FieldValue.increment(-n) }, { merge: true });
  await db.collection(COL.credits).doc(`all_${day}`).set({ usd: FieldValue.increment(-cost), shots: FieldValue.increment(-n) }, { merge: true });
  await db.collection(COL.creditEvents).add({ key, day, n: -n, usd: -cost, kind: 'refund', why: String(why || '').slice(0, 200), sheetId, at: FieldValue.serverTimestamp() });
}

async function usage(who) {
  const s = await admin().db.collection(COL.credits).doc(`${payer(who)}_${today()}`).get();
  const used = s.exists ? Math.max(0, s.get('shots') || 0) : 0;
  const cap = settings.packsGenUserDay();
  return { day: today(), used, cap, left: Math.max(0, cap - used), on: settings.packsGenEnabled(), standIn: useStandIn(), quality: settings.packsGenQuality() };
}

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

// who must be able to edit the pack. Source pictures: up to 4 images from the pack (default: the cover).
async function start(who, input = {}) {
  genOn();
  const { pack } = await S.mustAccess(input.packId, who, 'edit');
  if (pack.origin === 'likeness') fail(400, 'Angle shots for likeness packs open with the consent recording, which is not built yet.', { code: 'LIKENESS_UNVERIFIED' });
  const items = await S.listItems(pack.id);
  let sources = [];
  if (input.sourceItemIds !== undefined && input.sourceItemIds !== null) {
    const ids = Array.isArray(input.sourceItemIds) ? input.sourceItemIds : [input.sourceItemIds];
    if (!ids.length || ids.length > 4) S.bad('sourceItemIds', 'list 1 to 4 pictures from this pack.');
    for (const id of ids) {
      const it = items.find((i) => i.id === S.validItemId(id, 'sourceItemIds'));
      if (!it || it.family !== 'image') S.bad('sourceItemIds', `${id} is not a picture in this pack.`);
      sources.push(it);
    }
  } else {
    const cover = items.find((i) => i.id === pack.coverItemId && i.family === 'image') || items.find((i) => i.family === 'image');
    if (!cover) fail(400, 'Upload at least one picture of the character first. Angle shots are made from your own pictures.', { code: 'NO_SOURCE' });
    sources = [cover];
  }
  const shots = shotList(input.shots, input.expressions);
  const quality = input.quality === undefined ? settings.packsGenQuality() : ['medium', 'high'].includes(input.quality) ? input.quality : S.bad('quality', "must be 'medium' or 'high'.");
  const sheetCount = (await S.packRef(pack.id).collection('sheets').count().get()).data().count;
  if (sheetCount >= LIMITS.sheetsPerPack) fail(429, `A pack can have up to ${LIMITS.sheetsPerPack} angle sheets.`, { code: 'SHEET_LIMIT' });
  await checkLimits([rule('packs_gen_min', M.whoKey(who), { limit: 10, windowSec: 60 })]);
  const sheetId = S.newSheetId();
  const key = payer(who);
  await reserve(key, shots.length, quality, sheetId);
  const { db, FieldValue } = admin();
  const day = today();
  const shotState = Object.fromEntries(shots.map((s) => [s, { status: 'queued', attempt: 1, error: '' }]));
  await S.sheetRef(pack.id, sheetId).set({ status: 'running', quality, sources: sources.map((s) => s.id), shots: shotState, payer: key, day, standIn: useStandIn(), createdBy: M.whoKey(who), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  const b = db.batch();
  for (const s of shots) b.set(db.collection(COL.jobs).doc(`${sheetId}_${s}_1`), { packId: pack.id, sheetId, shot: s, attempt: 1, status: 'queued', createdAt: FieldValue.serverTimestamp() });
  await b.commit();
  return { sheetId, packId: pack.id, shots, quality, standIn: useStandIn(), note: 'Shots are being made, about 20 to 60 seconds each. Check with get_angle_sheet, then keep, regenerate or discard each one.', usage: await usage(who) };
}

function candLink(pack, sheetId, shot, st, who) {
  if (!st.candidatePath) return null;
  const { token } = F.signLink({ packId: pack.id, itemId: `${sheetId}:${shot}`, version: st.attempt, shareId: who.shareId, minutes: 60 });
  return F.linkUrl(token);
}

async function get(who, { packId, sheetId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const s = await S.sheetRef(pack.id, S.validSheetId(sheetId)).get();
  if (!s.exists) fail(404, 'No angle sheet with that id on this pack.', { code: 'NOT_FOUND' });
  const d = s.data();
  const shots = Object.entries(d.shots || {}).map(([shot, st]) => ({ shot, status: st.status, attempt: st.attempt, error: st.error || '', provider: st.provider || null, itemId: st.itemId || null, previewUrl: st.status === 'ready' ? candLink(pack, s.id, shot, st, who) : null }));
  const order = [...DEFAULT_SHOTS, ...EXPRESSIONS.map((e) => `expr_${e}`)];
  shots.sort((a, b) => order.indexOf(a.shot) - order.indexOf(b.shot));
  return { sheetId: s.id, packId: pack.id, status: d.status, quality: d.quality, standIn: d.standIn === true, sources: d.sources || [], shots };
}

async function listSheets(who, { packId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const snap = await S.packRef(pack.id).collection('sheets').orderBy('createdAt', 'desc').limit(LIMITS.sheetsPerPack).get();
  return { packId: pack.id, sheets: snap.docs.map((d) => ({ sheetId: d.id, status: d.get('status'), quality: d.get('quality'), standIn: d.get('standIn') === true, shots: Object.entries(d.get('shots') || {}).map(([shot, st]) => ({ shot, status: st.status })), createdAt: S.iso(d.get('createdAt')) })) };
}

async function settle(packId, sheetId) {
  const ref = S.sheetRef(packId, sheetId);
  const s = await ref.get();
  if (!s.exists) return;
  const st = Object.values(s.get('shots') || {}).map((x) => x.status);
  const open = st.some((x) => x === 'queued' || x === 'running' || x === 'ready');
  const status = s.get('status') === 'cancelled' ? 'cancelled' : open ? 'running' : 'done';
  if (status !== s.get('status')) await ref.update({ status, updatedAt: new Date() });
}

// decision: keep (save it to Angles), regenerate (make it again, uses one shot), discard (throw it away).
async function decide(who, { packId, sheetId, shot, decision }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const ref = S.sheetRef(pack.id, S.validSheetId(sheetId));
  const s = await ref.get();
  if (!s.exists) fail(404, 'No angle sheet with that id on this pack.', { code: 'NOT_FOUND' });
  const d = s.data();
  const st = (d.shots || {})[shot];
  if (!st) S.bad('shot', `this sheet has no shot called ${String(shot).slice(0, 40)}.`);
  if (!['keep', 'regenerate', 'discard'].includes(decision)) S.bad('decision', "must be 'keep', 'regenerate' or 'discard'.");
  const { db, FieldValue } = admin();
  if (decision === 'keep') {
    if (st.status !== 'ready') fail(409, `This shot is ${st.status}, so there is nothing to keep yet.`, { code: 'NOT_READY' });
    const buf = await F.readFile(st.candidatePath);
    const label = shot.startsWith('expr_') ? `${shot.slice(5)} expression` : shot.replace(/_/g, ' ');
    const out = await I.add(who, pack.id, buf, `${shot}.png`, { set: 'angles', label: `${pack.name}: ${label}`.slice(0, 120), tags: ['angle', shot.replace(/_/g, '-'), ...(d.standIn ? ['stand-in'] : [])], source: d.standIn ? 'standin' : 'generated', shot, sheetId: s.id, parentItemId: (d.sources || [])[0], notes: d.standIn ? 'Stand-in shot made in the test preview (no image model was called).' : `Made by ${st.provider || 'the image model'} from this pack's own picture.` });
    await F.removeFile(st.candidatePath);
    await ref.update({ [`shots.${shot}.status`]: 'kept', [`shots.${shot}.itemId`]: out.item.itemId, [`shots.${shot}.candidatePath`]: null, updatedAt: FieldValue.serverTimestamp() });
    await settle(pack.id, s.id);
    return { shot, status: 'kept', item: out.item };
  }
  if (decision === 'discard') {
    if (!['ready', 'failed'].includes(st.status)) fail(409, `This shot is ${st.status}. Only a finished or failed shot can be discarded.`, { code: 'NOT_READY' });
    if (st.candidatePath) await F.removeFile(st.candidatePath);
    await ref.update({ [`shots.${shot}.status`]: 'discarded', [`shots.${shot}.candidatePath`]: null, updatedAt: FieldValue.serverTimestamp() });
    await settle(pack.id, s.id);
    return { shot, status: 'discarded' };
  }
  // regenerate
  genOn();
  if (!['ready', 'failed', 'discarded'].includes(st.status)) fail(409, `This shot is ${st.status}. Wait for it to finish before making it again.`, { code: 'NOT_READY' });
  if (d.status === 'cancelled') fail(409, 'This sheet was cancelled. Start a new sheet instead.', { code: 'CANCELLED' });
  if ((st.attempt || 1) >= 6) fail(429, 'This shot has been made 6 times. Start a new sheet if you still want a different one.', { code: 'TOO_MANY_TRIES' });
  await reserve(d.payer || payer(who), 1, d.quality, s.id);
  const attempt = (st.attempt || 1) + 1;
  if (st.candidatePath) await F.removeFile(st.candidatePath);
  await ref.update({ status: 'running', [`shots.${shot}`]: { status: 'queued', attempt, error: '' }, day: today(), updatedAt: FieldValue.serverTimestamp() });
  await db.collection(COL.jobs).doc(`${s.id}_${shot}_${attempt}`).set({ packId: pack.id, sheetId: s.id, shot, attempt, status: 'queued', createdAt: FieldValue.serverTimestamp() });
  return { shot, status: 'queued', attempt };
}

// Cancel: shots not yet made are dropped and their credits go back. Finished shots stay for review.
async function cancel(who, { packId, sheetId }) {
  M.on();
  const { pack } = await S.mustAccess(packId, who, 'edit');
  const ref = S.sheetRef(pack.id, S.validSheetId(sheetId));
  const s = await ref.get();
  if (!s.exists) fail(404, 'No angle sheet with that id on this pack.', { code: 'NOT_FOUND' });
  const d = s.data();
  const patch = { status: 'cancelled', updatedAt: new Date() };
  let back = 0;
  for (const [shot, st] of Object.entries(d.shots || {})) {
    if (st.status === 'queued') {
      patch[`shots.${shot}.status`] = 'cancelled';
      back += 1;
    }
  }
  await ref.update(patch);
  await refund(d.payer, back, d.quality, s.id, d.day || today(), 'cancelled');
  return { sheetId: s.id, status: 'cancelled', creditsBack: back };
}

// ---------- the image model ----------
async function callOpenRouter(prompt, refs, quality) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw Object.assign(new Error('no OpenRouter key'), { skip: true });
  const content = [{ type: 'text', text: prompt }, ...refs.map((r) => ({ type: 'image_url', image_url: { url: `data:${r.mime};base64,${r.buf.toString('base64')}` } }))];
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://altarword.com', 'X-Title': 'AltarWord Packs' },
    body: JSON.stringify({ model: OPENROUTER_MODEL, modalities: ['image', 'text'], messages: [{ role: 'user', content }], image_config: { quality, size: '1024x1024' } }),
    signal: AbortSignal.timeout(150000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${String((j.error && j.error.message) || '').slice(0, 200)}`);
  const msg = j.choices && j.choices[0] && j.choices[0].message;
  const url = msg && msg.images && msg.images[0] && msg.images[0].image_url && msg.images[0].image_url.url;
  const m = /^data:image\/[a-z]+;base64,(.+)$/s.exec(String(url || ''));
  if (!m) throw new Error('OpenRouter returned no image');
  return Buffer.from(m[1], 'base64');
}

async function callOpenAI(prompt, refs, quality) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw Object.assign(new Error('no OpenAI key'), { skip: true });
  const form = new FormData();
  form.append('model', OPENAI_MODEL);
  form.append('prompt', prompt);
  form.append('size', '1024x1024');
  form.append('quality', quality);
  form.append('n', '1');
  refs.forEach((r, n) => form.append('image[]', new Blob([r.buf], { type: r.mime }), `ref${n}.${r.mime.split('/')[1]}`));
  const res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(150000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${String((j.error && j.error.message) || '').slice(0, 200)}`);
  const b64 = j.data && j.data[0] && j.data[0].b64_json;
  if (!b64) throw new Error('OpenAI returned no image');
  return Buffer.from(b64, 'base64');
}

async function makeImage(pack, shot, refs, quality, attempt) {
  if (useStandIn()) return { buf: standin.draw(shot, attempt * 7), provider: 'stand-in' };
  const prompt = promptFor(pack, shot);
  const errors = [];
  for (const [name, fn] of [['OpenRouter', callOpenRouter], ['OpenAI', callOpenAI]]) {
    try {
      return { buf: await fn(prompt, refs, quality), provider: name };
    } catch (e) {
      errors.push(e.skip ? `${name}: no key set` : e.message);
    }
  }
  throw new Error(errors.join(' | '));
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
  await sheetRef.update({ [`shots.${job.shot}.status`]: 'running' });
  try {
    const refs = [];
    for (const id of sheet.sources || []) {
      const it = await S.loadItem(pack.id, id);
      if (it) refs.push({ buf: await F.readFile(it.path), mime: it.mime });
    }
    if (!refs.length) throw new Error('the source picture was deleted');
    const { buf, provider } = await makeImage(pack, job.shot, refs, sheet.quality, job.attempt);
    const kind = F.sniff(buf, 'shot.png');
    if (!kind || kind.family !== 'image') throw new Error('the model returned something that is not a picture');
    const path = F.filePath(pack.id, `_sheets/${job.sheetId}`, `${job.shot}-${job.attempt}.${kind.ext}`);
    await F.saveFile(path, buf, kind.mime);
    // The sheet may have been cancelled while the shot was being made: keep the finished shot for review anyway.
    await sheetRef.update({ [`shots.${job.shot}`]: { status: 'ready', attempt: job.attempt, candidatePath: path, provider, error: '' }, updatedAt: FieldValue.serverTimestamp() });
    await jobRef.update({ status: 'done', provider, doneAt: FieldValue.serverTimestamp() });
    return { ok: true, provider };
  } catch (e) {
    const msg = String(e.message || e).slice(0, 300);
    await sheetRef.update({ [`shots.${job.shot}`]: { status: 'failed', attempt: job.attempt, error: /no key set.*no key set/.test(msg) ? 'No image model key is set on the server yet.' : 'The image model could not make this shot. Your credit was given back; try Regenerate.' }, updatedAt: FieldValue.serverTimestamp() });
    await jobRef.update({ status: 'failed', error: msg, doneAt: FieldValue.serverTimestamp() });
    await refund(sheet.payer, 1, sheet.quality, job.sheetId, sheet.day || today(), msg);
    return { ok: false, error: msg };
  } finally {
    await settle(job.packId, job.sheetId).catch(() => {});
  }
}

module.exports = { start, get, listSheets, decide, cancel, usage, runJob, promptFor, shotList, payer, OPENROUTER_MODEL, OPENAI_MODEL };
