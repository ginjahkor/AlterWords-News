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

module.exports = { panelPrompt, checkPrompt, scoreOf, propText, VIEW, CAMERA };
