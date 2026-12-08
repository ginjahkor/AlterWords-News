// AltarWord icons: the filled style of the grid icons (white on black, black on white via currentColor),
// each carrying the brand's small four-point star cut out of the shape. Same API as before the Dec 8 split:
// the shapes now live in icons/paths-nav.js and icons/paths-actions.js, drawn by icons/registry.js.
import { iconSVG } from './icons/registry.js?v=1';

export { iconSVG };

function decorate(root) {
  const els = root.querySelectorAll ? root.querySelectorAll('[data-aw-icon]') : [];
  els.forEach((el) => {
    if (el.querySelector(':scope > svg.aw-ico')) return;
    el.insertAdjacentHTML('afterbegin', iconSVG(el.getAttribute('data-aw-icon'), Number(el.getAttribute('data-aw-icon-size')) || 18));
    el.classList.add('aw-has-ico');
  });
}

// Adds the icon to every element with data-aw-icon="name", now and whenever new content is rendered.
export function installIcons(root = document.body) {
  decorate(root);
  const obs = new MutationObserver((muts) => {
    for (const m of muts) m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.hasAttribute('data-aw-icon')) decorate(n.parentNode || n); decorate(n); } });
  });
  obs.observe(root, { childList: true, subtree: true });
  return obs;
}
