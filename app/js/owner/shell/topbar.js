// The owner pages' top bar, one layout everywhere (as on Agent Skills): back and the logo on the left; Home and
import { goBack, parentOf } from '../../shared/back.js?v=1';
// the person's own profile picture on the right. The profile button opens the dashboard's Profile section.
import { iconSVG } from '../../shared/icons/registry.js?v=1';
import { avatarHTML } from '../../shared/ui/avatar.js?v=1';
import { gridButtonHTML, setGridSignedIn } from '../../shared/app-grid.js?v=1';

export function topbarHTML() {
  return `<div class="owner-topbar-left">
      <button type="button" class="owner-icon-btn" id="ownerBackBtn" aria-label="Back">${iconSVG('back', 18)}</button>
      <a class="owner-brand" href="/" aria-label="AltarWord home"><span class="aw-wordmark" aria-hidden="true"></span></a>
    </div>
    <nav class="owner-topbar-actions" aria-label="Main">
      <a class="owner-icon-btn" href="/" aria-label="Home" title="Home">${iconSVG('home', 18)}</a>
      ${gridButtonHTML()}
      <a class="owner-me-btn" id="ownerMeBtn" href="/dashboard.html#profile" aria-label="Your profile" title="Your profile">${iconSVG('profile', 18)}</a>
    </nav>`;
}

// Puts the person's picture (or initials) on the profile button once the dashboard knows who they are.
export function setMe(owner, user) {
  setGridSignedIn(!!(owner || user));
  const b = document.getElementById('ownerMeBtn');
  if (!b) return;
  if (!owner && !user) {
    b.innerHTML = iconSVG('profile', 18);
    return;
  }
  const draw = (o) => {
    b.innerHTML = avatarHTML({ avatarUrl: o.avatarUrl || o.photoUrl || (user && user.photoURL) || '', name: o.displayName || o.username || (user && user.displayName) || (user && user.email) || '?' }, 32);
  };
  if (owner) {
    draw(owner);
    try { sessionStorage.setItem('aw-me', JSON.stringify({ uid: user && user.uid, avatarUrl: owner.avatarUrl || owner.photoUrl || '', displayName: owner.displayName || '', username: owner.username || '' })); } catch (_) {}
    return;
  }
  // Pages other than the dashboard only know the signed-in user: use the saved profile, else ask once.
  let cached = null;
  try { cached = JSON.parse(sessionStorage.getItem('aw-me') || 'null'); } catch (_) {}
  if (cached && cached.uid === user.uid) return draw(cached);
  draw({});
  import('../owner-firebase.js?v=3').then(({ ownerApi }) => ownerApi('me')).then((r) => {
    if (r && r.ok && r.owner) setMe(r.owner, user);
  }).catch(() => {});
}

// Fills every <header class="owner-topbar" data-topbar> on the page, then wires the back button.
export function mountTopbar() {
  document.querySelectorAll('header.owner-topbar[data-topbar]').forEach((h) => { h.innerHTML = topbarHTML(); });
  const back = document.getElementById('ownerBackBtn');
  if (back) back.onclick = (e) => { e.preventDefault(); goBack(back.dataset.back || parentOf(window.location.pathname)); };
}
