// Packs router. Every screen lives in its own file; this one only picks the screen from the address.
import { applyStoredTheme } from '../owner/owner-ui.js?v=1';
import { installIcons } from '../shared/aw-icons.js?v=3';
import { mountTopbar, setMe } from '../owner/shell/topbar.js?v=1';
import { onOwnerChange } from '../owner/owner-firebase.js?v=3';
import { packsStatus, skeletonCards } from './packs-api.js?v=6';
import { wireBack, parentOf } from '../shared/back.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { openSignIn } from '../owner/sign-in-modal.js?v=2';

document.addEventListener('click', (e) => { if (e.target.closest('[data-signin]')) openSignIn({ message: 'Sign in to make and manage packs.' }); });

mountTopbar();
installIcons();
applyStoredTheme();

const ID = 'pk[a-f0-9]{16}';
export function route(path = window.location.pathname) {
  const p = path.replace(/\/+$/, '') || '/packs';
  let m;
  if (p === '/packs') return { page: 'gallery' };
  if (p === '/packs/mine' || p === '/packs/new') return { page: 'mine', create: p === '/packs/new' };
  if ((m = p.match(new RegExp(`^/(?:pk|packs/p)/(?:[a-z0-9-]*-)?(${ID})$`)))) return { page: 'pack', id: m[1] };
  if ((m = p.match(new RegExp(`^/packs/edit/(${ID})$`)))) return { page: 'edit', id: m[1] };
  if ((m = p.match(new RegExp(`^/packs/review/(${ID})/(sh[a-f0-9]{12})$`)))) return { page: 'review', id: m[1], sheetId: m[2] };
  if ((m = p.match(new RegExp(`^/packs/keys/(${ID})$`)))) return { page: 'keys', id: m[1] };
  return { page: 'gallery' };
}

let user = null;
let started = false;
const view = document.getElementById('pkView');

// A skeleton shaped like the screen, drawn at once (Dec 12), so nothing is blank while sign-in and the Packs
// status load. Both load at the same time.
function skeleton(page) {
  const line = (w) => `<div class="pk-line" style="width:${w}"></div>`;
  const head = `<section class="pk-hero pk-skel" aria-hidden="true"><div class="pk-avatar pk-avatar-lg"></div>${line('40%')}${line('70%')}</section>`;
  if (page === 'gallery' || page === 'mine') return `${head}<div class="pk-grid">${skeletonCards(6)}</div>`;
  const bar = `<div class="aw-ibar pk-skel" aria-hidden="true">${'<span class="aw-ibar-item"><span class="aw-ibar-ico pk-line" style="width:20px;height:20px"></span></span>'.repeat(5)}</div>`;
  const tiles = `<div class="pk-items pk-skel" aria-hidden="true">${'<div class="pk-item"><div class="pk-thumb"></div></div>'.repeat(6)}</div>`;
  return `${head}${page === 'review' ? '' : bar}${tiles}`;
}

const r = route();
view.innerHTML = `<div class="pk-loading" aria-busy="true" aria-label="Loading">${skeleton(r.page)}</div>`;
const statusP = packsStatus();
// AW-12: signing in on a "Sign in first" screen (or signing out on an owner screen) draws the screen again,
// so the page never stays on a screen that no longer fits. The first answer only settles userP.
let drawn = false;
const userP = new Promise((res) => onOwnerChange((u) => {
  const changed = drawn && !!u !== !!user;
  user = u; setMe(null, u); res(u);
  if (changed) start().catch(showError);
}));

async function start() {
  const [status] = await Promise.all([statusP, userP]);
  if (!status.enabled) {
    view.innerHTML = '';
    document.getElementById('pkOff').hidden = false;
    wireBack(document.getElementById('pkOff'));
    return;
  }
  const ctx = { view, user, status, route: r };
  const mods = {
    gallery: () => import('./gallery.js?v=3'),
    mine: () => import('./mine.js?v=4'),
    pack: () => import('./pack-view.js?v=8'),
    edit: () => import('./editor.js?v=13'),
    review: () => import('./review.js?v=8'),
    keys: () => import('./share-keys.js?v=4'),
  };
  const mod = await mods[r.page]();
  await mod.render(ctx);
  wireBack(view);
  drawn = true;
}

// A screen that failed to load keeps a way out (AW-12).
function showError(e) {
  view.innerHTML = `<a class="pk-back" href="${parentOf(location.pathname)}" data-back="${parentOf(location.pathname)}">${iconSVG('back', 16)} Back</a><p class="owner-muted pk-empty">${String(e.message || e).replace(/</g, '&lt;')}</p>`;
  wireBack(view);
}

if (!started) {
  started = true;
  start().catch(showError);
}
