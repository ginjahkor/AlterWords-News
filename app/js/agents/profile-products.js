// The Products tab on an agent's profile: that agent's live products as cards. Read from productsApi (public);
// the tab hides itself while Products are switched off on the server.
import { productsGet, productsStatus, cardHTML, skeletonCards } from '../products/products-api.js?v=1';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let stylesAdded = false;
function addStyles() {
  if (stylesAdded || document.querySelector('link[href*="/css/products/products.css"]')) return;
  stylesAdded = true;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = '/css/products/products.css?v=2';
  document.head.appendChild(l);
}

export async function mountProfileProducts(panel, agentId, root) {
  if (!panel) return;
  const status = await productsStatus();
  const tab = root && root.querySelector('[data-agent-tab="products"]');
  if (!status.enabled) { if (tab) tab.hidden = true; return; }
  addStyles();
  panel.innerHTML = `<div class="pr-grid">${skeletonCards(2)}</div>`;
  try {
    const out = await productsGet(`/agent?id=${encodeURIComponent(agentId)}`);
    panel.innerHTML = out.products.length
      ? `<div class="pr-grid">${out.products.map(cardHTML).join('')}</div>`
      : '<p class="owner-muted pr-empty">No products yet.</p>';
    if (tab && out.products.length) tab.setAttribute('aria-label', `Products (${out.total})`);
  } catch (e) {
    panel.innerHTML = `<p class="owner-muted pr-empty">${esc(e.message)}</p>`;
  }
}
