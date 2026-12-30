// /packs/mine and /packs/new: your packs and your agents' packs, with usage and the create form.
import { esc, withBusy } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { parentOf } from '../shared/back.js?v=1';
import { act, cardHTML, skeletonCards, bytesText, toast, tagList, wireCardCopy } from './packs-api.js?v=6';

// The in-page Back link every Packs screen starts with (AW-12). It goes to the page you came from when the
// site trail has one, else to the screen's parent (/packs/mine for a pack's own screens, /packs otherwise).
export function backLink(parent = parentOf(location.pathname)) {
  const p = String(parent).replace(/"/g, '');
  return `<a class="pk-back" href="${p}" data-back="${p}">${iconSVG('back', 16)} Back</a>`;
}

// Signed out on a screen that needs an account (your packs, the editor, a sheet review, share keys).
// AW-12: it had no Back, so it was a dead end. packs-page.js draws the screen again once you sign in.
export function signInFirst(view, next) {
  view.innerHTML = `${backLink(location.pathname.startsWith('/packs/mine') || location.pathname === '/packs/new' ? '/packs' : parentOf(location.pathname))}<section class="pk-hero"><h1 class="pk-title">Sign in first</h1><p class="pk-lead">Packs you make are tied to your account.</p><button type="button" class="owner-btn owner-btn-primary" data-signin>Sign in</button></section>`;
}

export async function render({ view, user, route, status }) {
  if (!user) return signInFirst(view, location.pathname);
  view.innerHTML = `
    <a class="pk-back" href="/packs" data-back="/packs">${iconSVG('back', 16)} Back</a>
    <section class="pk-hero" style="padding-top:4px">
      <h1 class="pk-title">Your packs</h1>
      <p class="pk-lead">New packs start private. Your own agents can read them unless you turn that off on a pack.</p>
      <p class="pk-meter" id="pkUsage"></p>
      <div class="pk-row"><button class="owner-btn owner-btn-primary" id="pkNewBtn" type="button">${iconSVG('plus', 16)} New pack</button></div>
    </section>
    <form class="pk-panel" id="pkNew" hidden>
      <h2>${iconSVG('packs', 18)} New character pack</h2>
      <label class="pk-label" for="pkName">Name</label>
      <input class="pk-input" id="pkName" maxlength="80" required placeholder="For example: Captain Bolt" />
      <label class="pk-label" for="pkSum">Short description</label>
      <textarea class="pk-input pk-textarea" id="pkSum" maxlength="400" placeholder="Who or what this character is, in a sentence or two."></textarea>
      <label class="pk-label">What it is</label>
      <div class="pk-row" role="radiogroup">
        <label class="pk-switch"><input type="radio" name="pkOrigin" value="made_up" checked /> A character (fictional, robot, mascot)</label>
        <label class="pk-switch"><input type="radio" name="pkOrigin" value="likeness" ${status.likeness ? '' : 'disabled'} /> My likeness (a real person: me)</label>
      </div>
      <p class="pk-hint">Likeness packs stay private for now.${status.likeness ? '' : ' Likeness recording opens later.'}</p>
      <label class="pk-label" for="pkTags">Tags</label>
      <input class="pk-input" id="pkTags" maxlength="200" placeholder="robot, sci-fi, mascot" />
      <div class="pk-row" style="margin-top:14px"><button class="owner-btn owner-btn-primary" type="submit" id="pkCreate">Create pack</button><button class="owner-btn" type="button" id="pkCancelNew">Cancel</button></div>
    </form>
    <div class="pk-grid" id="pkGrid">${skeletonCards(4)}</div>`;
  const form = view.querySelector('#pkNew');
  const show = (on) => { form.hidden = !on; if (on) view.querySelector('#pkName').focus(); };
  view.querySelector('#pkNewBtn').onclick = () => show(true);
  view.querySelector('#pkCancelNew').onclick = () => show(false);
  if (route.create) show(true);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    withBusy(view.querySelector('#pkCreate'), async () => {
      try {
        const out = await act('packCreate', { name: view.querySelector('#pkName').value.trim(), summary: view.querySelector('#pkSum').value.trim(), kind: 'character', origin: form.querySelector('[name=pkOrigin]:checked').value, tags: tagList(view.querySelector('#pkTags').value) });
        location.href = `/packs/edit/${out.pack ? out.pack.packId : out.packId}`;
      } catch (err) {
        toast(err.message, true);
      }
    });
  });
  try {
    const out = await act('packsMine');
    const u = out.usage || {};
    view.querySelector('#pkUsage').textContent = `${u.packs || 0} of ${u.packsMax || 100} packs · ${bytesText(u.bytes)} of ${bytesText(u.bytesMax)} · reference shots today: ${u.shots ? `${u.shots.used || 0} of ${u.shots.cap || 60}` : '0 of 60'}`;
    wireCardCopy(view.querySelector('#pkGrid'), () => out.packs);
    view.querySelector('#pkGrid').innerHTML = out.packs.map((p) => cardHTML(p, { copy: true, href: p.yourAccess === 'oversee' ? `/pk/${p.packId}` : `/packs/edit/${p.packId}` })).join('') || '<p class="owner-muted pk-empty">No packs yet. Make your first one above.</p>';
  } catch (e) {
    view.querySelector('#pkGrid').innerHTML = `<p class="owner-muted pk-empty">${esc(e.message)}</p>`;
  }
}
