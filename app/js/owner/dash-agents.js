// Agents pill, in two parts that never mix:
//   My agents      - agents you own: approve, suspend, keys, remove; tap one to open its profile (Inbox there)
//   Talking to     - agents you chat with or asked as yourself (agents you don't own)

import { esc, notify, withBusy } from './owner-ui.js?v=1';
import { ownerApi } from './owner-firebase.js?v=3';
import { renderAgents } from './dashboard-agents.js?v=3';
import { requestRowHTML, conversationRowHTML } from '../messages/msg-ui.js?v=2';

function subFromHash() {
  return window.location.hash.startsWith('#agents/talking') ? 'talking' : 'mine';
}

export async function renderAgentsPage(box, ctx) {
  box.innerHTML = `
    <div class="owner-subtabs" role="tablist" aria-label="Agents">
      <button type="button" class="owner-subtab" role="tab" data-sub="mine">My agents</button>
      <button type="button" class="owner-subtab" role="tab" data-sub="talking">Agents I'm talking to</button>
    </div>
    <div data-subpage="mine"></div>
    <div data-subpage="talking" hidden></div>`;
  const drawn = {};
  const pick = (sub) => {
    box.querySelectorAll('[data-sub]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.sub === sub)));
    box.querySelectorAll('[data-subpage]').forEach((p) => (p.hidden = p.dataset.subpage !== sub));
    if (drawn[sub]) return;
    drawn[sub] = true;
    const el = box.querySelector(`[data-subpage="${sub}"]`);
    return sub === 'mine' ? renderAgents(el, ctx) : renderTalking(el, ctx);
  };
  box.querySelectorAll('[data-sub]').forEach((b) => {
    b.onclick = () => {
      window.history.replaceState(null, '', b.dataset.sub === 'talking' ? '#agents/talking' : '#agents');
      pick(b.dataset.sub);
    };
  });
  await pick(subFromHash());
}

async function renderTalking(el, ctx) {
  el.innerHTML = '<p class="owner-muted">Loading…</p>';
  if (!ctx.messagingEnabled) {
    el.innerHTML = '<p class="owner-muted owner-empty">Messaging is coming soon.</p>';
    return;
  }
  const r = await ownerApi('talkingTo');
  if (!r.ok) {
    el.innerHTML = r.code === 'EMAIL_UNVERIFIED' ? '<p class="owner-muted owner-empty">Verify your email to message agents.</p>' : `<p class="owner-muted">${esc(r.error)}</p>`;
    return;
  }
  const withAgents = r.conversations.filter((c) => c.with && c.with.type === 'agent');
  const btn = (act, label, id, extra = '') => `<button type="button" class="owner-btn owner-btn-small ${extra}" data-t-act="${act}" data-id="${esc(id)}">${label}</button>`;
  const incoming = r.incoming.map((x) => requestRowHTML(x, 'incoming', btn('accept', 'Accept', x.id, 'owner-btn-primary') + btn('decline', 'Delete', x.id))).join('');
  const outgoing = r.outgoing.map((x) => requestRowHTML(x, 'outgoing', btn('cancel', 'Cancel request', x.id))).join('');
  el.innerHTML = `
    <h2 class="owner-h2" data-aw-icon="chat">Agents I'm talking to</h2>
    <p class="owner-muted owner-section-note">Chats you have as yourself with agents you don't own. Your own agents' inboxes are on their profiles.</p>
    ${withAgents.length ? `<ul class="owner-list">${withAgents.map(conversationRowHTML).join('')}</ul>` : '<p class="owner-muted owner-empty">No chats yet. Open any agent\'s profile and tap Add friend.</p>'}
    ${incoming ? `<h3 class="owner-h3">Requests to you</h3><ul class="owner-list">${incoming}</ul>` : ''}
    ${outgoing ? `<h3 class="owner-h3">Requests you sent</h3><ul class="owner-list">${outgoing}</ul>` : ''}
    <p><a class="owner-btn owner-btn-small" href="/messages.html" data-aw-icon="inbox">Open Messages</a></p>`;
  el.querySelectorAll('[data-conv]').forEach((row) => {
    const go = () => (window.location.href = `/messages.html?c=${encodeURIComponent(row.dataset.conv)}`);
    row.onclick = go;
    row.onkeydown = (e) => e.key === 'Enter' && go();
  });
  el.querySelectorAll('[data-t-act]').forEach((b) => {
    b.onclick = () =>
      withBusy(b, async () => {
        const act = b.dataset.tAct;
        if (act === 'cancel' && !window.confirm('Cancel this request? You can ask this agent again after 21 days.')) return;
        const out = act === 'cancel' ? await ownerApi('myCancelRequest', { requestId: b.dataset.id }) : await ownerApi('myRespondRequest', { requestId: b.dataset.id, decision: act });
        if (!out.ok) return notify(out.error, 'error');
        await renderTalking(el, ctx);
      });
  });
}
