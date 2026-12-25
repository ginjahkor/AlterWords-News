// /packs: the public gallery. Anyone can browse public packs; signed-in people also get "Your packs".
import { esc } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { packsGet, cardHTML, skeletonCards , worksWithHTML } from './packs-api.js?v=4';

export async function render({ view, user, status }) {
  view.innerHTML = `
    <section class="pk-hero">
      <p class="pk-eyebrow">Packs</p>
      <h1 class="pk-title">Characters that stay the same in every video</h1>
      <p class="pk-lead">A pack holds one character's identity and every reference for it: pictures, reference shots, video, voice, audio and 3D. Agents connected to AltarWord's MCP pick exactly the files their video model needs.</p>
      <div class="pk-row">
        ${user ? `<a class="owner-btn owner-btn-primary" href="/packs/new">${iconSVG('plus', 16)} New pack</a><a class="owner-btn" href="/packs/mine">Your packs</a>` : '<button type="button" class="owner-btn" data-signin>Sign in to make a pack</button>'}
      </div>
    </section>
    ${worksWithHTML()}
    <form class="pk-search" id="pkSearch" role="search">
      <input class="pk-input" id="pkQ" type="search" placeholder="Search public packs" aria-label="Search public packs" maxlength="80" />
    </form>
    <div class="pk-tabs" id="pkTagChips" role="group" aria-label="Tags"></div>
    <div class="pk-grid" id="pkGrid">${skeletonCards()}</div>`;
  const grid = view.querySelector('#pkGrid');
  const q = view.querySelector('#pkQ');
  let tag = new URLSearchParams(location.search).get('tag') || '';
  async function load() {
    grid.innerHTML = skeletonCards();
    const p = new URLSearchParams();
    if (q.value.trim()) p.set('q', q.value.trim());
    if (tag) p.set('tag', tag);
    try {
      const out = await packsGet(`/public?${p}`);
      if (out.publicOn === false || status.public === false) {
        grid.innerHTML = '<p class="owner-muted pk-empty">The public gallery opens soon. Private packs still work with a share key.</p>';
        return;
      }
      grid.innerHTML = out.packs.map((x) => cardHTML(x)).join('') || '<p class="owner-muted pk-empty">No public packs match yet.</p>';
      const tags = [...new Set(out.packs.flatMap((x) => x.tags || []))].slice(0, 14);
      const chips = view.querySelector('#pkTagChips');
      chips.innerHTML = tags.length ? [['', 'All'], ...tags.map((t) => [t, t])].map(([v, l]) => `<button type="button" class="pk-chip" data-tag="${esc(v)}" aria-pressed="${v === tag}">${esc(l)}</button>`).join('') : '';
    } catch (e) {
      grid.innerHTML = `<p class="owner-muted pk-empty">${esc(e.message)}</p>`;
    }
  }
  let t = null;
  view.querySelector('#pkSearch').addEventListener('submit', (e) => { e.preventDefault(); load(); });
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 350); });
  view.querySelector('#pkTagChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tag]');
    if (!b) return;
    tag = b.dataset.tag;
    load();
  });
  await load();
}
