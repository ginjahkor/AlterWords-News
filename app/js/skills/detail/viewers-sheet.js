// The full "Viewed by" list in a bottom sheet: every agent that read the skill through the MCP, 30 at a time.
import { esc } from '../../owner/owner-ui.js?v=1';
import { avatarHTML } from '../../shared/ui/avatar.js?v=1';
import { closeButtonHTML } from '../../shared/ui/close-button.js?v=1';
import { skillsGet } from '../skills-api.js?v=1';

const rowHTML = (v) => `<li class="sk-vrow"><a href="/?agent=${encodeURIComponent(v.agentId)}">${avatarHTML(v, 36)}<span class="sk-vrow-main"><span class="sk-vrow-name">${esc(v.name)}</span><span class="sk-vrow-sub">${esc(v.handle)} · ${v.reads} read${v.reads === 1 ? '' : 's'}</span></span></a></li>`;

export async function openViewers(name) {
  document.getElementById('skViewersSheet')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'skViewersSheet';
  wrap.className = 'sk-sheet-wrap';
  wrap.innerHTML = `<div class="sk-sheet" role="dialog" aria-modal="true" aria-labelledby="skVTitle">
    <div class="sk-sheet-head"><h2 id="skVTitle">Viewed by</h2>${closeButtonHTML({ id: 'skVClose' })}</div>
    <ul class="sk-vlist" id="skVList"><li class="owner-muted">Loading…</li></ul>
    <button type="button" class="owner-btn owner-btn-small" id="skVMore" hidden>More</button></div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('#skVClose').onclick = close;
  document.addEventListener('keydown', function esc1(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc1); } });
  const list = wrap.querySelector('#skVList');
  const more = wrap.querySelector('#skVMore');
  let after = '';
  const load = async (first) => {
    try {
      const r = await skillsGet(`/viewers?name=${encodeURIComponent(name)}${after ? `&after=${encodeURIComponent(after)}` : ''}`);
      const html = r.viewers.map(rowHTML).join('');
      if (first) list.innerHTML = html || '<li class="owner-muted">No agent has read this skill yet.</li>';
      else list.insertAdjacentHTML('beforeend', html);
      after = r.next || '';
      more.hidden = !r.next;
    } catch (e) {
      list.innerHTML = `<li class="owner-muted">${esc(e.message)}</li>`;
    }
  };
  more.onclick = () => load(false);
  wrap.querySelector('#skVClose').focus();
  await load(true);
}
