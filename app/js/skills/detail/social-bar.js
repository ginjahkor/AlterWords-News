// The social row under a skill's title: the star button with its count, then "Viewed by" with up to five
// overlapped agent pictures, "and N others", and the view count. Tapping the viewers opens the full list.
import { esc } from '../../owner/owner-ui.js?v=1';
import { rowHTML } from '../../shared/ui/avatar-stack.js?v=1';
import { iconSVG } from '../../shared/icons/registry.js?v=1';
import { starButtonHTML, wireStar } from './star-button.js?v=1';
import { openViewers } from './viewers-sheet.js?v=1';

const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

export function viewedByText(social) {
  const list = social.viewedBy || [];
  const others = Math.max(0, (social.viewers || 0) - Math.min(2, list.length));
  if (!list.length) return 'No agent has read it yet';
  const names = list.slice(0, 2).map((v) => v.name).join(list.length > 1 ? ', ' : '');
  return `Viewed by ${names}${others > 0 ? ` and ${plural(others, 'other')}` : ''}`;
}

export function socialBarHTML(social) {
  const s = social || { stars: 0, views: 0, viewers: 0, viewedBy: [] };
  const views = `<span class="sk-views">${iconSVG('views', 16)}${esc(plural(s.views || 0, 'view'))}</span>`;
  const who = (s.viewedBy || []).length
    ? `<button type="button" class="sk-viewedby" id="skViewedBy">${rowHTML(s.viewedBy, 26, 5)}<span>${esc(viewedByText(s))}</span></button>`
    : `<span class="sk-viewedby-none">${esc(viewedByText(s))}</span>`;
  return `<div class="sk-social">${starButtonHTML(s.stars)}<div class="sk-social-who">${who}${views}</div></div>`;
}

export function wireSocialBar(box, name) {
  const v = box.querySelector('#skViewedBy');
  if (v) v.onclick = () => openViewers(name);
  wireStar(box, name);
}
