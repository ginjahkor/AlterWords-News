// Packs router. Every screen lives in its own file; this one only picks the screen from the address.
import { applyStoredTheme } from '../owner/owner-ui.js?v=1';
import { installIcons } from '../shared/aw-icons.js?v=3';
import { mountTopbar, setMe } from '../owner/shell/topbar.js?v=1';
import { onOwnerChange } from '../owner/owner-firebase.js?v=3';
import { packsStatus } from './packs-api.js?v=1';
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

async function start() {
  const status = await packsStatus();
  if (!status.enabled) {
    document.getElementById('pkOff').hidden = false;
    return;
  }
  const r = route();
  const ctx = { view, user, status, route: r };
  const mods = {
    gallery: () => import('./gallery.js?v=1'),
    mine: () => import('./mine.js?v=1'),
    pack: () => import('./pack-view.js?v=1'),
    edit: () => import('./editor.js?v=1'),
    review: () => import('./review.js?v=1'),
    keys: () => import('./share-keys.js?v=1'),
  };
  const mod = await mods[r.page]();
  await mod.render(ctx);
}

// Signed-in screens wait for the sign-in state once; public screens render right away and do not re-render.
onOwnerChange((u) => {
  user = u;
  setMe(null, u);
  if (!started) {
    started = true;
    start().catch((e) => { view.innerHTML = `<p class="owner-muted pk-empty">${String(e.message || e).replace(/</g, '&lt;')}</p>`; });
  }
});
