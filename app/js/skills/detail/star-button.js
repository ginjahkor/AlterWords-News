// The star button on a skill: shows the count; a signed-in person taps to star or unstar (one star each).
// Signed out, the tap opens sign-in. The server keeps the count (skill_stats), this only shows it.
import { iconSVG } from '../../shared/icons/registry.js?v=1';
import { ownerHint, currentOwner, ownerApi } from '../../owner/owner-firebase.js?v=3';
import { openSignIn } from '../../owner/sign-in-modal.js?v=2';
import { notify } from '../../owner/owner-ui.js?v=1';

export function starButtonHTML(stars) {
  return `<button type="button" class="sk-star" id="skStar" aria-pressed="false" aria-label="Star this skill">${iconSVG('star', 18)}<span class="sk-star-label">Star</span><span class="sk-star-count" id="skStarCount">${Number(stars) || 0}</span></button>`;
}

export async function wireStar(box, name) {
  const b = box.querySelector('#skStar');
  if (!b) return;
  const set = (on, n) => {
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('.sk-star-label').textContent = on ? 'Starred' : 'Star';
    if (n != null) box.querySelector('#skStarCount').textContent = String(n);
  };
  if (ownerHint() && (await currentOwner())) {
    const r = await ownerApi('skillStarred', { name });
    if (r.ok) set(r.starred);
    ownerApi('skillView', { name });
  }
  b.onclick = async () => {
    if (!(await currentOwner())) return openSignIn({ message: 'Sign in to star skills.' });
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.disabled = true;
    const r = await ownerApi(on ? 'skillStar' : 'skillUnstar', { name });
    b.disabled = false;
    if (!r.ok) return notify(r.error, 'error');
    set(r.starred, r.stars);
  };
}
