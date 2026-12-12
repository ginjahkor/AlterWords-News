// Top bar on owner pages: the back button goes back one page (or to the feed when there is none).

import { goBack, parentOf } from '../shared/back.js?v=1';

// The shared back button (js/shared/back.js): the site's own trail, else the page's parent. No loops.
export function wireBack(id = 'ownerBackBtn', fallback) {
  const b = document.getElementById(id);
  if (!b) return;
  b.onclick = (e) => { e.preventDefault(); goBack(b.dataset.back || fallback || parentOf(window.location.pathname)); };
}
