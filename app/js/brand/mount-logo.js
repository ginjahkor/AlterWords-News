// Puts the animated AltarWord logo in every .aw-wordmark on the page (Dec 7, 2026). The static mask in
// tokens.css stays as the fallback until this runs, and for anyone with scripts off.
import { WORDMARK_SVG } from './logo-svg.js?v=2';

export function mountLogos(root = document) {
  if (!document.querySelector('link[data-logo-motion]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = '/css/brand/logo-motion.css?v=1'; l.dataset.logoMotion = '1';
    document.head.appendChild(l);
  }
  root.querySelectorAll('.aw-wordmark:not(.aw-wordmark-live)').forEach((el) => {
    el.innerHTML = WORDMARK_SVG;
    el.classList.add('aw-wordmark-live');
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mountLogos());
  else mountLogos();
}
