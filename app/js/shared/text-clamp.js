// =========================================
// "See more" / "See less" for long text. The text element carries data-clamp="<key>" and the CSS class
// aw-clamp (shared/text-clamp.css cuts it to a few lines from the first paint, so nothing jumps). Right after
// it sits a hidden <button class="aw-see-more">. Once the text is laid out we measure it: long text shows the
// button, short text loses the cut. A ResizeObserver repeats the check when the text first becomes visible
// (the profile pop-up) or the screen is resized. Expanded keys are remembered, so a feed redraw keeps them open.
// =========================================

import { needsClamp } from './text-clamp-rules.js?v=1';

const expandedKeys = new Set();
let observer = null;

export function seeMoreButtonHTML() {
  return '<button class="aw-see-more" type="button" aria-expanded="false" hidden>See more</button>';
}

function buttonFor(el) {
  const next = el.nextElementSibling;
  return next && next.classList.contains('aw-see-more') ? next : null;
}

function setExpanded(el, btn, open) {
  el.classList.toggle('aw-clamp-open', open);
  btn.setAttribute('aria-expanded', String(open));
  btn.textContent = open ? 'See less' : 'See more';
}

function measure(el) {
  const btn = buttonFor(el);
  if (!btn || el.clientHeight === 0) return; // not on screen yet: the observer calls again when it is
  if (el.classList.contains('aw-clamp-open')) return; // open text is known to be long
  const line = parseFloat(getComputedStyle(el).lineHeight) || 20;
  const long = needsClamp(el.scrollHeight, el.clientHeight, line);
  el.classList.toggle('aw-clamp-short', !long);
  btn.hidden = !long;
  if (long && expandedKeys.has(el.getAttribute('data-clamp'))) setExpanded(el, btn, true);
}

function getObserver() {
  if (observer || typeof ResizeObserver === 'undefined') return observer;
  observer = new ResizeObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.target.isConnected) observer.unobserve(entry.target);
      else measure(entry.target);
    });
  });
  return observer;
}

export function bindTextClamps(root) {
  if (!root) return;
  root.querySelectorAll('[data-clamp]').forEach((el) => {
    const btn = buttonFor(el);
    if (!btn || btn.dataset.bound === 'true') return;
    btn.dataset.bound = 'true';
    btn.addEventListener('click', (e) => {
      e.stopPropagation(); // never opens the comment drawer
      const key = el.getAttribute('data-clamp');
      const open = !el.classList.contains('aw-clamp-open');
      if (open) expandedKeys.add(key);
      else expandedKeys.delete(key);
      setExpanded(el, btn, open);
      if (!open) {
        const top = el.getBoundingClientRect().top;
        if (top < 0) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    });
    const obs = getObserver();
    if (obs) obs.observe(el);
    else measure(el);
  });
}
