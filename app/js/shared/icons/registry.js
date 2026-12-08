// Every icon by name, once. Navigation and action shapes live in their own files; this joins them and draws one.
// Style: solid (currentColor), with the four-point star cut out. star [0,0,0] means no star (arrows, X, dots).
import { starPath } from './star.js';
import { NAV } from './paths-nav.js';
import { ACTIONS } from './paths-actions.js';

export const ICONS = { ...NAV, ...ACTIONS };

let uid = 0;
const PFX = Math.random().toString(36).slice(2, 6);

export function iconSVG(name, size = 18) {
  const icon = ICONS[name];
  if (!icon) return '';
  const id = `awst${PFX}${++uid}`;
  const [cx, cy, s] = icon.star || [0, 0, 0];
  const cuts = (icon.cut || '') + (s ? `<path d="${starPath(cx, cy, s)}" fill="#000" stroke="#000" stroke-width="0.5"/>` : '');
  return `<svg class="aw-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">`
    + `<defs><mask id="${id}"><rect width="24" height="24" fill="#fff"/>${cuts}</mask></defs>`
    + `<g mask="url(#${id})">${icon.body}</g></svg>`;
}
