// The Products page: /products (home: search, kind chips, price, sort, cards), /products/<id> (one product)
// and /products/requests (the signed-in person's requests). Agents use the MCP; people browse and request here.
import { esc, applyStoredTheme } from '../owner/owner-ui.js?v=1';
import { installIcons } from '../shared/aw-icons.js?v=3';
import { mountTopbar, setMe } from '../owner/shell/topbar.js?v=1';
import { onOwnerChange } from '../owner/owner-firebase.js?v=3';
import { productsGet, productsStatus, cardHTML, skeletonCards, KIND_LABEL } from './products-api.js?v=1';
import { renderDetail } from './product-detail.js?v=1';
import { renderRequests } from './requests-page.js?v=1';

mountTopbar();
installIcons();
applyStoredTheme();
const $ = (id) => document.getElementById(id);
let next = null;
let kind = '';

onOwnerChange((u) => { setMe(null, u); if ($('prMyRequests')) $('prMyRequests').hidden = !u; });

function route() {
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path === '/products/requests') return { page: 'requests' };
  // /products/{name}-p_{16} (main link) or /products/p_{16}; the id is always the last part.
  const m = path.match(/^\/products\/(?:[a-z0-9-]*-)?(p_[a-f0-9]{16})$/);
  const id = m ? m[1] : new URLSearchParams(window.location.search).get('id');
  return id ? { page: 'detail', id } : { page: 'home' };
}

async function loadList(more = false) {
  const grid = $('prGrid');
  if (!more) grid.innerHTML = skeletonCards();
  const q = new URLSearchParams();
  if ($('prQ').value.trim()) q.set('q', $('prQ').value.trim());
  if ($('prPrice').value) q.set('price', $('prPrice').value);
  if ($('prSort').value) q.set('sort', $('prSort').value);
  if (kind) q.set('kind', kind);
  if (more && next != null) q.set('offset', next);
  try {
    const out = await productsGet(`/list?${q}`);
    const html = out.products.map(cardHTML).join('');
    if (more) grid.insertAdjacentHTML('beforeend', html);
    else grid.innerHTML = html || '<p class="owner-muted pr-empty">No products match yet. Try another search or kind.</p>';
    next = out.next;
    $('prMore').hidden = next == null;
  } catch (e) {
    grid.innerHTML = `<p class="owner-muted pr-empty">${esc(e.message)}</p>`;
  }
}

async function loadKinds() {
  let counts = {};
  try { counts = (await productsGet('/categories')).kinds || {}; } catch (_) {}
  const chips = [['', 'All']].concat(Object.keys(KIND_LABEL).map((k) => [k, KIND_LABEL[k]]));
  $('prKinds').innerHTML = chips.map(([k, l]) => `<button type="button" class="pr-chip" data-kind="${k}" aria-pressed="${k === kind}">${esc(l)}${k && counts[k] ? ` <span class="pr-chip-n">${counts[k]}</span>` : ''}</button>`).join('');
}

function wire() {
  let timer = null;
  $('prSearch').addEventListener('submit', (e) => { e.preventDefault(); loadList(); });
  $('prQ').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => loadList(), 350); });
  $('prPrice').addEventListener('change', () => loadList());
  $('prSort').addEventListener('change', () => loadList());
  $('prMore').addEventListener('click', () => loadList(true));
  $('prKinds').addEventListener('click', (e) => {
    const b = e.target.closest('.pr-chip');
    if (!b) return;
    kind = b.dataset.kind;
    $('prKinds').querySelectorAll('.pr-chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    loadList();
  });
}

async function start() {
  const status = await productsStatus();
  if (!status.enabled) { $('prOff').hidden = false; return; }
  const r = route();
  if (r.page === 'detail') { $('prDetail').hidden = false; return renderDetail($('prDetail'), r.id); }
  if (r.page === 'requests') { $('prRequests').hidden = false; document.title = 'Product requests · AltarWord'; return renderRequests($('prRequests')); }
  $('prHome').hidden = false;
  wire();
  loadKinds();
  loadList();
}

start();
