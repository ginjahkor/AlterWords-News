// Builds the prompt for one reference-shot panel. Pure (no Firebase), so the one-command real test in
// tools/packs-refshots-real-test.mjs uses exactly the same words as the Cloud Function. The user or agent only
// picks a pack and a template: everything else comes from here and from the pack's own identity.
//
// Shape: one fixed identity block, the character's own details, the reference roles, then the panel, camera,
// light and background lines, then the consistency rules.
'use strict';

const VIEW = {
  front: 'facing the camera straight on',
  back: 'seen from directly behind, back to the camera',
  left: 'in true side profile, facing left',
  right: 'in true side profile, facing right',
  three_quarter_left: 'in a three-quarter view turned to the left',
  three_quarter_right: 'in a three-quarter view turned to the right',
};
const GAZE = {
  front: 'looking straight into the lens',
  back: 'looking away from the camera',
  left: 'looking ahead in the direction they face',
  right: 'looking ahead in the direction they face',
  three_quarter_left: 'looking slightly past the lens',
  three_quarter_right: 'looking slightly past the lens',
};
const CAMERA = {
  full_body: '50mm lens at chest height, centred, the whole body from the top of the head to the feet in frame with clear space above the head and below the feet',
  waist_up: '50mm lens, centred, framed from the waist up',
  headshot: '85mm portrait lens at eye level, head and shoulders, centred',
  closeup: '100mm lens at eye level, a tight close-up of the face from the chin to the top of the hair, the face filling most of the frame, every feature sharp',
  detail: '100mm macro lens, a close-up detail shot',
};
const BG_NAME = { '#8a8a8a': 'mid-grey (#8a8a8a)', '#dcdcdc': 'light grey (#dcdcdc)' };

function cut(s, n) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
}

function traitsText(identity) {
  const t = identity && identity.traits && typeof identity.traits === 'object' ? identity.traits : {};
  return Object.entries(t).filter(([, v]) => v).map(([k, v]) => `${cut(k, 40)}: ${cut(v, 200)}`).join('; ').slice(0, 1200);
}

// The prop for the prop template: the note, else a trait called prop / props / signature prop.
function propText(identity, note) {
  if (note) return cut(note, 200);
  const t = (identity && identity.traits) || {};
  const k = Object.keys(t).find((x) => /^(signature[ _-]?)?props?$/i.test(x));
  return k ? cut(t[k], 200) : 'their signature prop (an object they would carry, consistent with the description)';
}

function subjectWord(pack) {
  const traits = JSON.stringify((pack.identity && pack.identity.traits) || {}).toLowerCase();
  const d = `${pack.identity && pack.identity.description} ${traits} ${pack.kind || ''}`.toLowerCase();
  if (/\brobot|android|mech|cyborg/.test(d)) return 'character';
  if (/\bcreature|animal|monster|dragon|mascot/.test(d)) return 'character';
  return 'character';
}

// opts: { refCount, hasAnchor, note, background, crop }
function panelPrompt(pack, template, panel, opts = {}) {
  const id = pack.identity || {};
  const who = subjectWord(pack);
  const bg = (template.layout && template.layout.background) || '#8a8a8a';
  const refCount = Math.max(1, opts.refCount || 1);
  const prop = propText(id, opts.note);
  const fill = (s) => String(s || '').replace(/\{prop\}/g, prop);
  const roles = [];
  roles.push(refCount === 1 || !opts.hasAnchor
    ? `The attached picture${refCount - (opts.hasAnchor ? 1 : 0) > 1 ? 's show' : ' shows'} this exact ${who}: the source of truth for the face, hair, body, outfit and colours.`
    : `The first ${refCount - 1} attached picture${refCount - 1 > 1 ? 's show' : ' shows'} this exact ${who}: the source of truth for the body, outfit and colours.`);
  if (opts.hasAnchor) roles.push('The last attached picture is the approved face close-up from this same sheet: copy that face exactly, it is the only place the face is read from.');

  let shot;
  if (panel.framing === 'detail') shot = `A detail close-up of ${fill(panel.subject) || 'the outfit'}, ${VIEW[panel.view]}.`;
  else {
    const pose = panel.pose ? fill(panel.pose) : panel.framing === 'full_body' ? 'standing in a neutral relaxed pose, arms slightly away from the body, feet shoulder-width apart' : 'shoulders relaxed';
    shot = `The ${who} ${VIEW[panel.view]}, ${pose}, ${GAZE[panel.view]}.`;
    if (panel.subject) shot += ` Show ${fill(panel.subject)}.`;
  }
  if (panel.expression) shot += ` Expression: ${panel.expression}.`;
  else if (panel.framing !== 'detail') shot += ' Neutral expression, mouth closed.';

  const light = panel.lighting ? `LIGHT: ${panel.lighting}. The background stays plain.` : 'LIGHT: soft, even studio light from the front and both sides, no hard shadows, no colour cast.';
  const lines = [
    'Reference sheet panel for AI video production. Photoreal unless the source pictures are clearly illustrated, 3D-rendered or stylised: then keep exactly that style.',
    `IDENTITY LOCK: the same ${who} as the reference pictures. Keep the face shape, skin tone, hair, eye colour, age, build, proportions and every colour exactly. Do not beautify, slim, age, restyle or change ethnicity. Do not redesign anything.`,
    `CHARACTER: ${cut(pack.name, 80) || 'Unnamed'}.${id.description ? ` ${cut(id.description, 1500)}` : ''}`,
    traitsText(id) ? `TRAITS: ${traitsText(id)}.` : '',
    id.style ? `STYLE: ${cut(id.style, 300)}.` : '',
    `REFERENCES: ${roles.join(' ')}`,
    `PANEL: ${panel.label}. ${shot}`,
    `CAMERA: ${CAMERA[panel.framing]}.`,
    light,
    `BACKGROUND: plain seamless ${BG_NAME[bg] || bg} studio backdrop, nothing else in the frame. No props unless named above, no floor clutter, no text, no labels, no arrows, no logo, no watermark, no border.`,
    'CONSISTENCY: the same outfit, accessories, hairstyle and colours as the references, in every panel. One subject only, one view only, no split screen and no collage. Do not invent details the references do not show: if a part is hidden in the references, keep it simple and plausible, never decorative.',
    id.avoid ? `AVOID: ${cut(id.avoid, 300)}.` : '',
    opts.note && !/\{prop\}/.test(`${panel.pose || ''}${panel.subject || ''}`) ? `NOTE FROM THE OWNER: ${cut(opts.note, 300)}` : '',
    panel.line ? cut(panel.line, 300) : '',
  ];
  return lines.filter(Boolean).join('\n');
}

// ---------- one image per sheet (Dec 24) ----------
// A reference sheet is made in ONE model call that returns the whole composed sheet: every panel, in the
// template's layout and order, on one shared background. The prompt spells out the grid, each panel's view and
// framing, and the identity rules; the owner's optional notes go on top.

const ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const ratio = (a) => { const [w, h] = String(a).split(':').map(Number); return w > 0 && h > 0 ? w / h : 1; };
// The aspect the whole sheet needs: columns x panel width against rows x panel height, snapped to the nearest
// aspect the image models accept.
function sheetAspect(template, rows) {
  const pa = ratio((template.layout && template.layout.panelAspect) || '2:3');
  const cols = Math.max(...rows.map((r) => r.length));
  const want = (cols * pa) / rows.length;
  return ASPECTS.reduce((best, a) => (Math.abs(Math.log(ratio(a) / want)) < Math.abs(Math.log(ratio(best) / want)) ? a : best), '1:1');
}

const FRAME = {
  full_body: 'FULL BODY: the entire figure from the top of the head down to the shoes, legs and feet clearly visible and standing on the floor line, with a little backdrop above the head and below the feet',
  waist_up: 'framed from the waist up',
  headshot: 'headshot, head and shoulders',
  closeup: 'tight face close-up from the chin to the top of the hair, the face filling the panel, every feature sharp',
  detail: 'detail close-up',
};
// In one picture, 'facing left' is read loosely; name the edge of the picture the nose points to.
const SHEET_VIEW = {
  ...VIEW,
  left: 'in true 90-degree side profile, standing, turned to face the LEFT edge of the picture: the nose, chest, knees and toes ALL point to the LEFT edge, only one eye visible',
  right: 'in true 90-degree side profile, standing, turned to face the RIGHT edge of the picture: the nose, chest, knees and toes ALL point to the RIGHT edge, only one eye visible',
  three_quarter_left: 'in a three-quarter view, the face, chest and feet all turned toward the LEFT edge of the picture',
  three_quarter_right: 'in a three-quarter view, the face, chest and feet all turned toward the RIGHT edge of the picture',
};
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

function panelText(panel, who, prop) {
  const fill = (s) => String(s || '').replace(/\{prop\}/g, prop);
  if (panel.framing === 'detail') return `detail close-up of ${fill(panel.subject) || 'the outfit'}, ${SHEET_VIEW[panel.view]}`;
  let s;
  if (panel.crop === 'no_head') s = `the ${who}'s body ${SHEET_VIEW[panel.view]}, framed from just below the chin down to the feet: the top edge of this panel cuts across the neck, so the head and face are NOT in this panel`;
  else s = `the ${who} ${SHEET_VIEW[panel.view]}, ${FRAME[panel.framing] || panel.framing}`;
  if (panel.pose) s += `, ${fill(panel.pose)}`;
  else if (panel.framing === 'full_body') s += ', standing in a neutral relaxed pose, arms slightly away from the body';
  if (panel.subject) s += `, showing ${fill(panel.subject)}`;
  if (panel.expression) s += `, ${panel.expression}`;
  else if (panel.crop !== 'no_head' && ['closeup', 'headshot'].includes(panel.framing)) s += ', neutral expression, mouth closed';
  if (panel.lighting) s += `, lit with ${panel.lighting}`;
  return s;
}

function rowWords(n, total) {
  if (total === 1) return 'The single row';
  if (n === 0) return 'Top row';
  if (n === total - 1) return 'Bottom row';
  return `Row ${n + 1}`;
}

// opts: { rows: [[panelId...]...] in display order, refRoles: ['face'|'body'|'any', ...], note, aspect }
function sheetPrompt(pack, template, opts = {}) {
  const id = pack.identity || {};
  const who = subjectWord(pack);
  const bg = (template.layout && template.layout.background) || '#8a8a8a';
  const prop = propText(id, opts.note && /\{prop\}/.test(JSON.stringify(template.panels)) ? opts.note : '');
  const byId = new Map(template.panels.map((q) => [q.id, q]));
  const rows = opts.rows && opts.rows.length ? opts.rows : [template.panels.map((q) => q.id)];
  const total = rows.reduce((n, r) => n + r.length, 0);
  const cols = Math.max(...rows.map((r) => r.length));
  const shape = rows.length === 1 ? `${total} panels side by side in one row` : rows.every((r) => r.length === cols) ? `a grid of ${rows.length} rows with ${cols} panels in each row (${total} panels)` : `${rows.length} rows: ${rows.map((r) => r.length).join(' panels, then ')} panels, each row centred (${total} panels)`;
  let k = 0;
  const layout = rows.map((r, i) => {
    const sec = r.map((pid) => byId.get(pid).section).find(Boolean);
    const cells = r.map((pid, j) => { k += 1; return `panel ${k} (${r.length > 1 ? `${ORD[j] || `#${j + 1}`} from the left` : 'centred'}): ${panelText(byId.get(pid), who, prop)}`; });
    return `${rowWords(i, rows.length)}${sec ? ` (${sec})` : ''}, left to right: ${cells.join('; ')}.`;
  });

  const roles = opts.refRoles && opts.refRoles.length ? opts.refRoles : ['any'];
  let refs;
  if (roles.length === 1) refs = `The attached picture shows this exact ${who}. It is the only source of truth for the face, hair, skin, body, outfit and colours. Where it does not show a part (for example the back, the legs or the shoes), invent that part simply and plausibly in the same style, and keep it identical in every panel.`;
  else {
    const name = (r) => (r === 'face' ? 'the face reference: the source of truth for the face, hair, skin tone, eyes and age' : r === 'body' ? 'the full-body reference: the source of truth for the body, build, outfit, footwear, accessories and colours' : 'another reference of the same subject (use it for angles and details the first two do not show; where it disagrees, the face and full-body references win)');
    refs = `There are ${roles.length} attached pictures of the same ${who}. ${roles.map((r, i) => `Picture ${i + 1} is ${name(r)}.`).join(' ')} Combine them into one consistent ${who}; never mix in anyone else.`;
  }
  const swatches = (template.layout.extras || []).includes('colour_swatches');
  const lines = [
    `Make ONE single image: a finished character reference sheet for AI video production, composed as ${shape}. The whole sheet is this one picture; do not return separate images.`,
    `LAYOUT: equal-sized ${(template.layout && template.layout.panelAspect) || '2:3'} portrait panels in a clean, evenly spaced grid with thin, even gutters of the same backdrop between them. Every panel is aligned to the grid; full-body figures in the same row are the same height with their feet on the same line.`,
    ...layout,
    `IDENTITY LOCK: it is the same ${who} in every panel, matching the reference pictures exactly: face shape, skin tone, hair, eye colour, age, build, proportions and every colour. Do not beautify, slim, age, restyle, change ethnicity or redesign anything.`,
    `CHARACTER: ${cut(pack.name, 80) || 'Unnamed'}.${id.description ? ` ${cut(id.description, 1200)}` : ''}`,
    traitsText(id) ? `TRAITS: ${traitsText(id)}.` : '',
    id.style ? `STYLE: ${cut(id.style, 300)}.` : 'STYLE: photoreal studio reference unless the reference pictures are clearly illustrated, 3D-rendered or stylised: then keep exactly that style in every panel.',
    `REFERENCES: ${refs}`,
    template.panels.some((q) => q.framing === 'full_body') ? `FULL-BODY PANELS: always show the whole ${who} down to the feet, never cut off at the waist, hips or knees. If the reference pictures stop above the legs, add plain lower clothing and footwear that suit the outfit and the character (for example plain trousers and simple shoes in a matching colour), the same in every full-body panel.` : '',
    `CONSISTENCY: the same outfit, accessories, hairstyle, colours and lighting in every panel; close-up and head-and-shoulders panels show the same outer layer at the neckline as the full-body panels (for example the jacket collar over the top), never a different top. Left and right views are true mirror opposites. Soft, even studio light from the front and sides, no hard shadows, no colour cast.${template.panels.some((q) => q.lighting) ? ' Only the panels that name their own light change the light.' : ''}`,
    `BACKGROUND: one plain seamless ${BG_NAME[bg] || bg} studio backdrop across the whole sheet, the same in every panel, running edge to edge with no outer border. Nothing else in frame: no props, bags, straps or accessories that are not in the reference pictures, no floor clutter.`,
    `NO TEXT: no words, labels, captions, numbers, arrows, logos, watermarks or frames anywhere on the sheet.${swatches ? ' The only extra element is a row of five flat colour swatches of the outfit and skin colours along the bottom edge.' : ''}`,
    id.avoid ? `AVOID: ${cut(id.avoid, 300)}.` : '',
    opts.note ? `OWNER'S NOTES (follow them, as long as they keep the same ${who} and the layout above): ${cut(opts.note, 500)}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

// The question the check model answers about one finished panel. It must reply with JSON only.
function checkPrompt(panel, hasCrop) {
  return [
    'You check one panel of a character reference sheet against the reference pictures that come first. The panel to check is the LAST picture.',
    `The panel should be: ${panel.label} (${panel.view.replace(/_/g, ' ')}, ${panel.framing.replace('_', ' ')}).`,
    'Score each from 0 to 10: same_identity (same person or character as the references), same_outfit, framing (matches the panel description, whole body in frame for full body), clean_background (plain grey, nothing else, no text).',
    hasCrop ? 'Also give chin_y: the height of the bottom of the chin as a fraction of the image height, from 0 (top) to 1 (bottom).' : '',
    'Reply with JSON only, like {"same_identity":8,"same_outfit":9,"framing":9,"clean_background":10,"chin_y":0.17,"problem":""}. In problem, name the worst issue in under 15 words, or leave it empty.',
  ].filter(Boolean).join('\n');
}

// Overall score: the lowest of the four, because one bad axis ruins a reference.
function scoreOf(r) {
  if (!r || typeof r !== 'object') return null;
  const keys = ['same_identity', 'same_outfit', 'framing', 'clean_background'];
  const v = keys.map((k) => (r[k] === null || r[k] === undefined || r[k] === '' ? NaN : Number(r[k]))).filter((n) => Number.isFinite(n));
  return v.length === keys.length ? Math.max(0, Math.min(10, Math.min(...v))) : null;
}

module.exports = { panelPrompt, sheetPrompt, sheetAspect, checkPrompt, scoreOf, propText, VIEW, CAMERA, ASPECTS };
