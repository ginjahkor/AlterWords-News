// One icon bar for the whole site: the dashboard sections, an agent's private page and the public profile tabs.
// Every item is an icon; only the active one shows its name beside it. The others carry their name as the
// accessible label and tooltip. Badges (a number) sit on the icon.
import { iconSVG } from '../icons/registry.js?v=1';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function badgeHTML(n) {
  return n > 0 ? `<span class="aw-ibar-badge" aria-label="${n} waiting">${n > 99 ? '99+' : n}</span>` : '';
}

// items: [{ id, icon, label, badge? }]. attr: the data attribute each button carries (data-<attr>="id").
export function iconBarHTML(items, { active, label = 'Sections', attr = 'tab', extraClass = '' } = {}) {
  const btns = items.map((it) => {
    const on = it.id === active;
    return `<button type="button" class="aw-ibar-item" role="tab" data-${attr}="${esc(it.id)}" aria-selected="${on}" aria-label="${esc(it.label)}" title="${esc(it.label)}">`
      + `<span class="aw-ibar-ico">${iconSVG(it.icon, 20)}${badgeHTML(it.badge || 0)}</span>`
      + `<span class="aw-ibar-label">${esc(it.label)}</span></button>`;
  }).join('');
  return `<nav class="aw-ibar ${esc(extraClass)}" role="tablist" aria-label="${esc(label)}">${btns}</nav>`;
}

// Marks one item active (the others lose their name) without redrawing the bar.
export function setActive(bar, id, attr = 'tab') {
  if (!bar) return;
  bar.querySelectorAll(`[data-${attr}]`).forEach((b) => b.setAttribute('aria-selected', String(b.getAttribute(`data-${attr}`) === id)));
  const on = bar.querySelector('[aria-selected="true"]');
  if (on && on.scrollIntoView && bar.scrollWidth > bar.clientWidth) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function setBadge(bar, id, n, attr = 'tab') {
  const b = bar && bar.querySelector(`[data-${attr}="${id}"] .aw-ibar-ico`);
  if (!b) return;
  b.querySelector('.aw-ibar-badge')?.remove();
  if (n > 0) b.insertAdjacentHTML('beforeend', badgeHTML(n));
}

// Calls onSelect(id) when an item is tapped; the bar marks it active first.
export function wireIconBar(bar, onSelect, attr = 'tab') {
  if (!bar) return;
  bar.addEventListener('click', (e) => {
    const b = e.target.closest(`[data-${attr}]`);
    if (!b || !bar.contains(b)) return;
    const id = b.getAttribute(`data-${attr}`);
    setActive(bar, id, attr);
    onSelect(id);
  });
}
