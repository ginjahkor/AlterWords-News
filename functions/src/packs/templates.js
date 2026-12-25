// Reference-shot sheet templates (Dec 12, run 4). A template is data: its panels, framing, order, background,
// aspect and the video models it suits. The built-in templates below are the starting library. More can be
// added, changed or switched off without a code change by writing a document to the pack_sheet_templates
// collection (tools/packs-template-upsert.mjs does it from a JSON file). A document with the id of a built-in
// template replaces it; { enabled: false } switches it off. Every document is checked by validate() first, and
// a bad one is skipped and logged, so a typo cannot break the engine.
//
// Prompt practice folded in (see docs/packs-reference-shots.md for the sources):
// - plain neutral grey seamless background, soft even light, one subject, no text or logo
// - identity is kept apart from outfit: the face panel is made first and becomes the one place a face is read
// - "headless" is a server crop at the chin line, not a prompt, because models ignore "no head"
// - never invent details the source pictures do not show; same outfit and accessories in every panel
// - creatures and robots get a second close-up with the mouth open (expressions template)
'use strict';

const { admin } = require('../lib/firestore');

const COLLECTION = 'pack_sheet_templates';
const VIEWS = ['front', 'back', 'left', 'right', 'three_quarter_left', 'three_quarter_right'];
const FRAMINGS = ['closeup', 'headshot', 'full_body', 'waist_up', 'detail'];
const CROPS = ['no_head'];
const MODELS = ['seedance', 'kling', 'veo', 'runway', 'higgsfield', 'heygen', 'hailuo', 'wan', 'sora', 'any'];
const KINDS = ['character', 'location', 'prop', 'scene'];
const GREY = '#8a8a8a';
const LIGHT_GREY = '#dcdcdc';
const ID_RE = /^[a-z][a-z0-9_]{2,40}$/;
const PANEL_RE = /^[a-z][a-z0-9_]{1,30}$/;

const p = (id, label, view, framing, extra = {}) => ({ id, label, view, framing, ...extra });
const FACE = (id = 'face', extra = {}) => p(id, 'Face close-up', 'front', 'closeup', { anchor: true, tags: ['face'], ...extra });

const EXPR = ['neutral', 'smile', 'laugh', 'angry', 'sad', 'surprised', 'thinking', 'mouth_open'];
const EXPR_LINE = {
  neutral: 'a calm neutral expression, mouth closed',
  smile: 'a warm closed-mouth smile',
  laugh: 'laughing openly',
  angry: 'an angry frown',
  sad: 'a sad expression',
  surprised: 'a surprised expression, eyebrows raised',
  thinking: 'a thoughtful expression, eyes slightly to one side',
  mouth_open: 'mouth wide open as if shouting, so the inside of the mouth and the teeth are shown (pins how the face changes when it opens)',
};
const POSES = {
  walking: 'walking toward the camera mid-stride',
  running: 'running, three-quarter view, natural arm swing',
  sitting: 'sitting on a plain grey block, relaxed',
  arms_crossed: 'standing with arms crossed',
  pointing: 'pointing to the side with one arm outstretched',
  crouching: 'crouching low, looking at the camera',
};

const BUILT_IN = [
  {
    id: 'video_ref_3_face_first',
    name: 'Video reference, 3 panels (face first)',
    summary: 'Face close-up, front body with the head, back. The default sheet for image-to-video models.',
    kind: 'character', version: 1, enabled: true, isDefault: true,
    layout: { grid: '3x1', background: GREY, panelAspect: '2:3', sheetAspect: '2:1' },
    suits: ['seedance', 'kling', 'veo', 'runway', 'higgsfield'],
    panels: [FACE(), p('front', 'Body front', 'front', 'full_body', { tags: ['body', 'outfit'] }), p('back', 'Body back', 'back', 'full_body', { tags: ['body', 'outfit'] })],
    orderOptions: { face_last: ['front', 'back', 'face'] },
  },
  {
    id: 'video_ref_3_headless',
    name: 'Video reference, 3 panels (headless)',
    summary: 'Front body with the head cropped off, back, face close-up. The outfit panel holds no face, so the face comes only from the close-up.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '3x1', background: GREY, panelAspect: '2:3', sheetAspect: '2:1' },
    suits: ['seedance', 'kling', 'higgsfield'],
    panels: [p('front', 'Body front, no head', 'front', 'full_body', { crop: 'no_head', tags: ['body', 'outfit', 'headless'] }), p('back', 'Body back', 'back', 'full_body', { tags: ['body', 'outfit'] }), FACE()],
    orderOptions: { face_first: ['face', 'front', 'back'] },
    notes: 'The headless panel is for the outfit only. It is not a way round a model refusing real faces; likeness packs still go through consent.',
  },
  {
    id: 'turnaround_7',
    name: 'Turnaround, 7 panels',
    summary: 'Front, left, right and back full body, then three headshots (front, left profile, three-quarter right).',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '4+3', background: GREY, panelAspect: '2:3', sheetAspect: '16:9' },
    suits: ['seedance', 'kling', 'higgsfield', 'veo', 'runway'],
    panels: [
      p('head_front', 'Headshot front', 'front', 'headshot', { anchor: true, tags: ['face', 'head'] }),
      p('front', 'Front', 'front', 'full_body', { tags: ['body', 'turnaround'] }),
      p('left', 'Left side', 'left', 'full_body', { tags: ['body', 'turnaround'] }),
      p('right', 'Right side', 'right', 'full_body', { tags: ['body', 'turnaround'] }),
      p('back', 'Back', 'back', 'full_body', { tags: ['body', 'turnaround'] }),
      p('head_left', 'Headshot left profile', 'left', 'headshot', { tags: ['face', 'head'] }),
      p('head_tq_right', 'Headshot three-quarter right', 'three_quarter_right', 'headshot', { tags: ['face', 'head'] }),
    ],
    displayOrder: ['front', 'left', 'right', 'back', 'head_front', 'head_left', 'head_tq_right'],
  },
  {
    id: 'full_character_sheet',
    name: 'Full character sheet',
    summary: 'Turnaround, face details, 8 expressions, 6 poses and outfit close-ups (24 shots), plus a profile and colour swatches the server adds for free.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: 'sections', background: LIGHT_GREY, panelAspect: '2:3', sheetAspect: '3:2', extras: ['profile_text', 'colour_swatches'] },
    suits: ['seedance', 'kling', 'higgsfield', 'any'],
    panels: [
      FACE('face_front', { section: 'Face' }),
      p('face_left', 'Face left profile', 'left', 'closeup', { section: 'Face', tags: ['face'] }),
      p('face_tq', 'Face three-quarter', 'three_quarter_right', 'closeup', { section: 'Face', tags: ['face'] }),
      p('front', 'Front', 'front', 'full_body', { section: 'Turnaround', tags: ['body', 'turnaround'] }),
      p('left', 'Left side', 'left', 'full_body', { section: 'Turnaround', tags: ['body', 'turnaround'] }),
      p('right', 'Right side', 'right', 'full_body', { section: 'Turnaround', tags: ['body', 'turnaround'] }),
      p('back', 'Back', 'back', 'full_body', { section: 'Turnaround', tags: ['body', 'turnaround'] }),
      ...EXPR.map((e) => p(`expr_${e}`, `Expression: ${e.replace('_', ' ')}`, 'front', 'headshot', { section: 'Expressions', expression: EXPR_LINE[e], tags: ['face', 'expression', e.replace('_', '-')] })),
      ...Object.entries(POSES).map(([k, v]) => p(`pose_${k}`, `Pose: ${k.replace('_', ' ')}`, k === 'running' ? 'three_quarter_left' : 'front', 'full_body', { section: 'Poses', pose: v, tags: ['body', 'pose', k.replace('_', '-')] })),
      p('outfit_top', 'Outfit: top', 'front', 'detail', { section: 'Outfit', subject: 'the upper garment, collar, buttons, print and fabric texture', tags: ['outfit', 'detail'] }),
      p('outfit_shoes', 'Outfit: footwear', 'three_quarter_left', 'detail', { section: 'Outfit', subject: 'the footwear, both feet', tags: ['outfit', 'detail'] }),
      p('outfit_accessories', 'Outfit: accessories', 'front', 'detail', { section: 'Outfit', subject: 'the accessories (bag, jewellery, gloves, belt or headwear); if there are none, the hands and sleeves', tags: ['outfit', 'detail'] }),
    ],
  },
  {
    id: 'expressions_8',
    name: 'Expressions, 8',
    summary: 'Eight headshots: neutral, smile, laugh, angry, sad, surprised, thinking and mouth open.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '4x2', background: GREY, panelAspect: '1:1', sheetAspect: '2:1' },
    suits: ['kling', 'seedance', 'heygen', 'higgsfield'],
    panels: EXPR.map((e, i) => p(`expr_${e}`, `Expression: ${e.replace('_', ' ')}`, 'front', 'headshot', { expression: EXPR_LINE[e], anchor: i === 0, tags: ['face', 'expression', e.replace('_', '-')] })),
  },
  {
    id: 'poses_6',
    name: 'Poses, 6',
    summary: 'Six full-body action poses in the same outfit: walking, running, sitting, arms crossed, pointing and crouching.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '3x2', background: GREY, panelAspect: '2:3', sheetAspect: '3:2' },
    suits: ['seedance', 'kling', 'wan', 'any'],
    panels: Object.entries(POSES).map(([k, v]) => p(`pose_${k}`, `Pose: ${k.replace('_', ' ')}`, k === 'running' ? 'three_quarter_left' : 'front', 'full_body', { pose: v, tags: ['body', 'pose', k.replace('_', '-')] })),
  },
  {
    id: 'outfit_details',
    name: 'Outfit details',
    summary: 'Close-ups of the top, the lower half, the footwear and the accessories, so a video keeps the costume exact.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '2x2', background: LIGHT_GREY, panelAspect: '1:1', sheetAspect: '1:1' },
    suits: ['seedance', 'kling', 'any'],
    panels: [
      p('outfit_top', 'Top', 'front', 'detail', { subject: 'the upper garment, collar, buttons, print and fabric texture', tags: ['outfit', 'detail'] }),
      p('outfit_lower', 'Lower half', 'front', 'detail', { subject: 'the trousers, skirt or lower garment, with the waistband', tags: ['outfit', 'detail'] }),
      p('outfit_shoes', 'Footwear', 'three_quarter_left', 'detail', { subject: 'the footwear, both feet', tags: ['outfit', 'detail'] }),
      p('outfit_accessories', 'Accessories', 'front', 'detail', { subject: 'the accessories (bag, jewellery, gloves, belt or headwear); if there are none, the hands and sleeves', tags: ['outfit', 'detail'] }),
    ],
  },
  {
    id: 'hands_details',
    name: 'Hands and details',
    summary: 'Both hands, the hair from behind and any marks, tattoos or panels, the details video models most often get wrong.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '2x2', background: LIGHT_GREY, panelAspect: '1:1', sheetAspect: '1:1' },
    suits: ['seedance', 'kling', 'any'],
    panels: [
      p('hands_front', 'Hands, palms', 'front', 'detail', { subject: 'both hands held up, palms toward the camera, with the sleeves and wrists', tags: ['hands', 'detail'] }),
      p('hands_back', 'Hands, backs', 'front', 'detail', { subject: 'the backs of both hands, with rings, nails and wrists', tags: ['hands', 'detail'] }),
      p('hair_back', 'Hair from behind', 'back', 'headshot', { subject: 'the back of the head and the hair', tags: ['hair', 'detail'] }),
      p('marks', 'Marks and features', 'three_quarter_right', 'detail', { subject: 'the most distinctive mark, tattoo, scar, panel or feature the source pictures show; if there is none, the side of the face and the ear', tags: ['detail', 'marks'] }),
    ],
  },
  {
    id: 'lighting_4',
    name: 'Lighting variants',
    summary: 'The same front full body in daylight, at night, in warm light and in cool light, so colours stay right in any scene.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '4x1', background: GREY, panelAspect: '2:3', sheetAspect: '2:1' },
    suits: ['veo', 'runway', 'seedance', 'any'],
    panels: [
      p('light_day', 'Daylight', 'front', 'full_body', { lighting: 'bright neutral daylight from above, soft shadows', tags: ['lighting', 'day'] }),
      p('light_night', 'Night', 'front', 'full_body', { lighting: 'dim blue night light with a soft rim light, still clearly visible', tags: ['lighting', 'night'] }),
      p('light_warm', 'Warm', 'front', 'full_body', { lighting: 'warm golden tungsten light from the side', tags: ['lighting', 'warm'] }),
      p('light_cool', 'Cool', 'front', 'full_body', { lighting: 'cool white fluorescent light from above', tags: ['lighting', 'cool'] }),
    ],
  },
  {
    id: 'three_quarter_4',
    name: 'Three-quarter views',
    summary: 'Three-quarter left and right, full body and headshot. Helps head turns and walking shots.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '2x2', background: GREY, panelAspect: '2:3', sheetAspect: '4:3' },
    suits: ['veo', 'runway', 'kling', 'seedance'],
    panels: [
      p('head_tq_left', 'Headshot three-quarter left', 'three_quarter_left', 'headshot', { anchor: true, tags: ['face', 'head'] }),
      p('head_tq_right', 'Headshot three-quarter right', 'three_quarter_right', 'headshot', { tags: ['face', 'head'] }),
      p('tq_left', 'Three-quarter left', 'three_quarter_left', 'full_body', { tags: ['body'] }),
      p('tq_right', 'Three-quarter right', 'three_quarter_right', 'full_body', { tags: ['body'] }),
    ],
  },
  {
    id: 'prop_held',
    name: 'Prop held',
    summary: 'The character holding their signature prop, and a close-up of the prop in the hand. Name the prop in the note, or the pack traits are used.',
    kind: 'character', version: 1, enabled: true,
    layout: { grid: '2x1', background: GREY, panelAspect: '2:3', sheetAspect: '4:3' },
    suits: ['seedance', 'kling', 'veo', 'any'],
    panels: [
      p('prop_body', 'Holding the prop', 'front', 'full_body', { pose: 'holding {prop} naturally in one hand, at chest height', tags: ['prop', 'body'] }),
      p('prop_closeup', 'Prop close-up', 'three_quarter_right', 'detail', { subject: '{prop} held in the hand, every marking and material visible', tags: ['prop', 'detail'] }),
    ],
  },
];

function clean(s, max) {
  return typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}

// Checks a template (built-in or from Firestore). Returns { ok, template, errors }.
function validate(raw, idHint) {
  const errors = [];
  const t = raw && typeof raw === 'object' ? raw : {};
  const id = String(t.id || idHint || '');
  if (!ID_RE.test(id)) errors.push('id must be 3 to 41 lower-case letters, digits or _ and start with a letter');
  const name = clean(t.name, 80);
  if (!name) errors.push('name is required');
  const kind = t.kind || 'character';
  if (!KINDS.includes(kind)) errors.push(`kind must be one of ${KINDS.join(', ')}`);
  const layout = t.layout && typeof t.layout === 'object' ? t.layout : {};
  const bg = /^#[0-9a-f]{6}$/i.test(layout.background || '') ? layout.background.toLowerCase() : GREY;
  const aspectOk = (a) => /^\d{1,2}:\d{1,2}$/.test(a || '');
  const panels = Array.isArray(t.panels) ? t.panels : [];
  if (!panels.length || panels.length > 30) errors.push('panels must be a list of 1 to 30');
  const seen = new Set();
  const outPanels = panels.map((q, i) => {
    const o = q && typeof q === 'object' ? q : {};
    const pid = String(o.id || '');
    if (!PANEL_RE.test(pid)) errors.push(`panel ${i + 1}: id must be lower-case letters, digits or _`);
    if (seen.has(pid)) errors.push(`panel ${pid}: id used twice`);
    seen.add(pid);
    if (!VIEWS.includes(o.view)) errors.push(`panel ${pid}: view must be one of ${VIEWS.join(', ')}`);
    if (!FRAMINGS.includes(o.framing)) errors.push(`panel ${pid}: framing must be one of ${FRAMINGS.join(', ')}`);
    if (o.crop && !CROPS.includes(o.crop)) errors.push(`panel ${pid}: crop must be no_head`);
    if (o.crop === 'no_head' && o.framing !== 'full_body') errors.push(`panel ${pid}: no_head needs full_body framing`);
    return {
      id: pid, label: clean(o.label, 60) || pid, view: o.view, framing: o.framing, crop: o.crop || null,
      anchor: o.anchor === true, section: clean(o.section, 40) || null,
      expression: clean(o.expression, 200) || null, pose: clean(o.pose, 200) || null, lighting: clean(o.lighting, 200) || null,
      subject: clean(o.subject, 240) || null, line: clean(o.line, 300) || null,
      tags: (Array.isArray(o.tags) ? o.tags : []).map((x) => clean(String(x), 30).toLowerCase()).filter(Boolean).slice(0, 8),
    };
  });
  if (outPanels.filter((q) => q.anchor).length > 1) errors.push('only one panel can be the anchor');
  const orderOptions = {};
  for (const [k, v] of Object.entries(t.orderOptions || {})) {
    if (!PANEL_RE.test(k) || !Array.isArray(v) || v.length !== outPanels.length || !v.every((x) => seen.has(x))) errors.push(`orderOptions.${k} must list every panel id once`);
    else orderOptions[k] = v.slice();
  }
  const displayOrder = Array.isArray(t.displayOrder) && t.displayOrder.length === outPanels.length && t.displayOrder.every((x) => seen.has(x)) ? t.displayOrder.slice() : outPanels.map((q) => q.id);
  const suits = (Array.isArray(t.suits) ? t.suits : []).map(String).filter((m) => MODELS.includes(m));
  const template = {
    id, name, summary: clean(t.summary, 300), kind, version: Number.isInteger(t.version) && t.version > 0 ? t.version : 1,
    enabled: t.enabled !== false, isDefault: t.isDefault === true, notes: clean(t.notes, 400) || null,
    layout: { grid: clean(layout.grid, 20) || `${outPanels.length}x1`, background: bg, panelAspect: aspectOk(layout.panelAspect) ? layout.panelAspect : '2:3', sheetAspect: aspectOk(layout.sheetAspect) ? layout.sheetAspect : '16:9', extras: (Array.isArray(layout.extras) ? layout.extras : []).filter((x) => ['profile_text', 'colour_swatches'].includes(x)) },
    suits: suits.length ? suits : ['any'], panels: outPanels, orderOptions, displayOrder,
    model: clean(t.model, 80) || null,
    shots: outPanels.length,
  };
  return { ok: errors.length === 0, template, errors };
}

const BUILT = new Map(BUILT_IN.map((t) => {
  const v = validate(t);
  if (!v.ok) throw new Error(`built-in template ${t.id}: ${v.errors.join('; ')}`);
  return [t.id, { ...v.template, source: 'built-in' }];
}));

let cache = null;
let cacheAt = 0;
async function all({ fresh = false, includeDisabled = false } = {}) {
  if (fresh || !cache || Date.now() - cacheAt > 60000) {
    const map = new Map(BUILT);
    try {
      const snap = await admin().db.collection(COLLECTION).limit(200).get();
      for (const d of snap.docs) {
        const v = validate({ ...d.data(), id: d.id }, d.id);
        if (!v.ok) {
          console.warn(`[packs] sheet template ${d.id} skipped: ${v.errors.join('; ')}`);
          if (d.get('enabled') === false && map.has(d.id)) map.set(d.id, { ...map.get(d.id), enabled: false });
          continue;
        }
        map.set(d.id, { ...v.template, source: 'library' });
      }
    } catch (e) {
      console.warn('[packs] could not read sheet templates; using the built-in ones', e.message);
    }
    cache = map;
    cacheAt = Date.now();
  }
  return [...cache.values()].filter((t) => includeDisabled || t.enabled);
}
async function get(id) {
  return (await all()).find((t) => t.id === id) || null;
}
const defaultId = () => (BUILT_IN.find((t) => t.isDefault) || BUILT_IN[0]).id;

// Panels in the order a run makes and shows them, after an order option.
function ordered(t, order) {
  const ids = order && t.orderOptions[order] ? t.orderOptions[order] : t.displayOrder;
  return ids.map((id) => t.panels.find((q) => q.id === id));
}

// What MCP and the pages show for a template.
function publicView(t) {
  return {
    id: t.id, name: t.name, summary: t.summary, kind: t.kind, version: t.version, isDefault: t.isDefault, shots: t.shots,
    suits: t.suits, background: t.layout.background, grid: t.layout.grid, panelAspect: t.layout.panelAspect,
    orderOptions: Object.keys(t.orderOptions), notes: t.notes || undefined,
    panels: t.displayOrder.map((id) => { const q = t.panels.find((x) => x.id === id); return { id: q.id, label: q.label, view: q.view, framing: q.framing, crop: q.crop || undefined, section: q.section || undefined, tags: q.tags }; }),
  };
}

function _resetCache() { cache = null; }

module.exports = { COLLECTION, VIEWS, FRAMINGS, MODELS, GREY, LIGHT_GREY, BUILT_IN, validate, all, get, ordered, publicView, defaultId, _resetCache };
