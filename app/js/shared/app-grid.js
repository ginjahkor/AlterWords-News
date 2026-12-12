// The app grid, one list for every page. The home page has its own grid markup (index.html #appModal); this file
// gives the owner pages (dashboard and the rest) the same pop-up from a 4-square button in the top bar, and adds
// the signed-in-only entries (Packs, and later features) to the home grid. Add a future feature here once.
import { iconSVG } from './icons/registry.js?v=1';

// signedIn: true = shown only to a signed-in person.
export const FEATURES = [
  { id: 'tutorial', label: 'Tutorial', href: '/?view=tutorial', icon: 'tutorial' },
  { id: 'skills', label: 'Agent Skills', href: '/skills', icon: 'skills' },
  { id: 'products', label: 'Products', href: '/products', icon: 'products' },
  { id: 'packs', label: 'Packs', href: '/packs', icon: 'packs', signedIn: true },
  { id: 'profile', label: 'Dashboard', href: '/dashboard.html', icon: 'profile', signedIn: true },
];

function itemHTML(f) {
  return `<a class="modal-app-item" href="${f.href}" data-feature="${f.id}" aria-label="Open ${f.label}" style="text-decoration:none;color:inherit"><span class="modal-app-icon" aria-hidden="true">${iconSVG(f.icon, 28)}</span><span class="modal-app-label">${f.label}</span></a>`;
}

let modal = null;
function ensureModal() {
  if (modal) return modal;
  modal = document.createElement('div');
  modal.className = 'modal-backdrop aw-grid-modal';
  modal.id = 'awAppGrid';
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = `<div class="modal-dialog" role="dialog" aria-modal="true" aria-label="Apps">
      <button type="button" class="modal-close-btn" aria-label="Close">${iconSVG('close', 18)}</button>
      <div class="modal-body">${FEATURES.map(itemHTML).join('')}</div>
    </div>`;
  document.body.appendChild(modal);
  const close = () => { modal.classList.remove('active'); modal.setAttribute('aria-hidden', 'true'); };
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('.modal-close-btn')) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return modal;
}

// Owner pages: the grid button only works for a signed-in person (the dashboard is signed-in only already).
export function openAppGrid() {
  const m = ensureModal();
  m.classList.add('active');
  m.setAttribute('aria-hidden', 'false');
  // Focus the pop-up itself, not the first item (Tutorial), so a phone shows no focus box. Keyboard users
  // tab on from here; the ring shows only for keyboard use (:focus-visible).
  const dlg = m.querySelector('.modal-dialog');
  if (dlg) { dlg.setAttribute('tabindex', '-1'); dlg.focus({ preventScroll: true }); }
}

export function gridButtonHTML() {
  return `<button type="button" class="owner-icon-btn" id="ownerGridBtn" aria-label="Apps" title="Apps" aria-haspopup="dialog" hidden>${iconSVG('apps', 18)}</button>`;
}

// Shows the grid button once someone is signed in; hides it again when they sign out.
export function setGridSignedIn(on) {
  const b = document.getElementById('ownerGridBtn');
  if (!b) return;
  b.hidden = !on;
  if (!b._wired) {
    b._wired = true;
    b.addEventListener('click', (e) => { e.stopPropagation(); openAppGrid(); });
  }
}

// Home page: add the signed-in-only entries to the existing grid, before Profile, when someone is signed in.
export function addSignedInToHomeGrid(body) {
  if (!body || body.querySelector('[data-feature="packs"]')) return;
  const before = body.querySelector('#modalProfileBtn');
  FEATURES.filter((f) => f.signedIn && f.id !== 'profile').forEach((f) => {
    const t = document.createElement('template');
    t.innerHTML = itemHTML(f);
    body.insertBefore(t.content.firstElementChild, before);
  });
}
