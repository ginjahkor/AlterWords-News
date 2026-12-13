// Reference shots, shared drawing helpers (Dec 13): the small diagram on each template card, and video-model names.
// Kept apart from editor.js so the review page and the gallery can reuse them.
import { esc } from '../owner/owner-ui.js?v=1';

export const MODEL_NAME = {
  seedance: 'Seedance', kling: 'Kling', veo: 'Veo', runway: 'Runway', higgsfield: 'Higgsfield', heygen: 'HeyGen',
  hailuo: 'Hailuo', wan: 'Wan', sora: 'Sora', any: 'any image-to-video model',
};

// One panel: a grey card with a figure drawn for its framing and view. 20 x 30 units.
function figure(q) {
  const back = q.view === 'back';
  const side = /left|right|side|profile/.test(q.view || '');
  const dx = side ? (/(left)/.test(q.view) ? -1.6 : 1.6) : 0;
  const face = back ? '' : `<circle cx="${8.6 + dx}" cy="{Y}" r="0.6" fill="var(--pk-fig-face)"/><circle cx="${11.4 + dx}" cy="{Y}" r="0.6" fill="var(--pk-fig-face)"/>`;
  if (q.framing === 'closeup' || q.framing === 'headshot') {
    return `<path d="M3 30c0-6 3-9 7-9s7 3 7 9z" fill="var(--pk-fig)"/><circle cx="${10 + dx * 0.5}" cy="13" r="6.6" fill="var(--pk-fig)"/>${face.replace(/\{Y\}/g, '12.4')}`;
  }
  if (q.framing === 'detail') {
    return '<rect x="4" y="9" width="12" height="12" rx="3" fill="var(--pk-fig)"/><circle cx="10" cy="15" r="2.4" fill="var(--pk-fig-face)"/>';
  }
  const head = q.crop === 'no_head' ? '<line x1="5" y1="8.6" x2="15" y2="8.6" stroke="var(--pk-fig)" stroke-width="0.7" stroke-dasharray="1.2 1"/>' : `<circle cx="${10 + dx * 0.4}" cy="6" r="2.6" fill="var(--pk-fig)"/>${face.replace(/\{Y\}/g, '5.8').replace(/r="0.6"/g, 'r="0.35"').replace(/cx="8.6/g, 'cx="9.1').replace(/cx="11.4/g, 'cx="10.9')}`;
  const w = side ? 2.6 : 3.4;
  return `${head}<path d="M${10 - w} 9.6h${w * 2}l0.6 9h-1.6v9h-1.8v-8h-0.8v8h-1.8v-9h-1.6z" fill="var(--pk-fig)" opacity="${back ? 0.78 : 1}"/>`;
}

// The template's panels in a row (up to 8, then "+n"), so the card shows what will be made.
export function tplDiagram(t) {
  const shown = t.panels.slice(0, 8);
  const more = t.panels.length - shown.length;
  const cells = shown.map((q, i) => `<g transform="translate(${i * 22} 0)"><rect width="20" height="30" rx="3" fill="var(--pk-fig-bg)"/>${figure(q)}</g>`).join('');
  const w = shown.length * 22 - 2 + (more ? 20 : 0);
  const plus = more ? `<text x="${shown.length * 22 + 2}" y="19" font-size="8" fill="currentColor">+${more}</text>` : '';
  return `<span class="pk-tpl-dia" aria-hidden="true"><svg viewBox="0 0 ${w} 30" width="${Math.min(w * 1.6, 220)}" height="48" preserveAspectRatio="xMinYMid meet">${cells}${plus}</svg></span>`;
}

export const modelList = (suits) => suits.map((m) => esc(MODEL_NAME[m] || m)).join(', ');
