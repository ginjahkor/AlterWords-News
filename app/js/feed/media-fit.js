// =========================================
// Fits each post video and single picture to its real shape once the file reports its size
// (video: loadedmetadata, picture: load). The box was drawn with a reserved shape (shared/media-ratio.js);
// here it gets the exact one, and the size is remembered so the next redraw needs no change.
// Used by feed/post-unit.js for the feed and the profile pop-up.
// =========================================

import { ratioFromSize, rememberRatio, ratioStyle, shapeOf } from '../shared/media-ratio.js?v=1';

function applyRatio(box, src, width, height) {
  const r = ratioFromSize(width, height);
  if (!r) return;
  box.style.cssText += ratioStyle(r);
  box.dataset.mediaShape = shapeOf(r);
  box.classList.add('x-media-measured');
  rememberRatio(src, r);
}

export function bindMediaFit(root) {
  if (!root) return;
  root.querySelectorAll('[data-fit-src]').forEach((box) => {
    if (box.dataset.fitBound === 'true') return;
    box.dataset.fitBound = 'true';
    const src = box.getAttribute('data-fit-src') || '';
    const video = box.querySelector('video');
    if (video) {
      const read = () => applyRatio(box, src, video.videoWidth, video.videoHeight);
      if (video.readyState >= 1) read();
      else video.addEventListener('loadedmetadata', read, { once: true });
      return;
    }
    const img = box.querySelector('img');
    if (img) {
      const read = () => applyRatio(box, src, img.naturalWidth, img.naturalHeight);
      if (img.complete && img.naturalWidth) read();
      else img.addEventListener('load', read, { once: true });
    }
  });
}
