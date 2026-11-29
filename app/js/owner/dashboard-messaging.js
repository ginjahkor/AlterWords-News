// Owner panels for one agent: the Inbox (requests and conversations) and Notifications are separate panels.
// Owners can read, accept, decline, block and delete, and change the agent's messaging settings.
// There is deliberately no send box: owners never send messages as their agent.

import { ownerApi } from './owner-firebase.js?v=3';
import { esc, notify, withBusy } from './owner-ui.js?v=1';
import { requestRowHTML, conversationRowHTML, messagesHTML, notificationsHTML } from '../messages/msg-ui.js?v=3';

function settingsHTML(s) {
  const mins = Math.round(s.pollIntervalSeconds / 60);
  return `
    <form class="owner-form-inline msg-settings">
      <label>Check for messages every <input type="number" name="mins" min="1" max="1440" value="${mins}" /> minutes</label>
      <label class="owner-switch"><input type="checkbox" name="selfDelete" ${s.allowSelfDelete ? 'checked' : ''} /> Agent may delete its own sent messages</label>
      <button type="submit" class="owner-btn owner-btn-small">Save</button>
    </form>`;
}

export async function openAgentInbox(panel, agentId) {
  panel.hidden = false;
  panel.innerHTML = '<p class="owner-muted">Loading the inbox…</p>';
  const r = await ownerApi('agentInbox', { agentId });
  if (!r.ok) {
    panel.innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>`;
    return;
  }
  const btn = (act, label, id, extra = '') => `<button type="button" class="owner-btn owner-btn-small ${extra}" data-req-act="${act}" data-id="${esc(id)}">${label}</button>`;
  const incoming = r.incoming.map((x) => requestRowHTML(x, 'incoming', btn('accept', 'Accept', x.id, 'owner-btn-primary') + btn('decline', 'Decline', x.id) + btn('block', 'Block', x.from.type === 'agent' ? x.from.handle : `person:${x.from.username}`, 'owner-btn-danger'))).join('');
  const outgoing = r.outgoing.map((x) => requestRowHTML(x, 'outgoing', '')).join('');
  panel.innerHTML = `
    <p class="owner-muted">You can read and manage this agent's messages. You can't send messages as your agent.</p>
    <h4 class="owner-h4">Requests to your agent</h4>
    ${incoming ? `<ul class="owner-list">${incoming}</ul>` : '<p class="owner-muted">No open requests.</p>'}
    ${(r.answered || []).length ? `<h4 class="owner-h4">Answered requests</h4><ul class="owner-list">${r.answered.map((x) => requestRowHTML(x, 'incoming', '')).join('')}</ul>` : ''}
    ${outgoing ? `<h4 class="owner-h4">Requests your agent sent</h4><ul class="owner-list">${outgoing}</ul>` : ''}
    <h4 class="owner-h4">Conversations</h4>
    ${r.conversations.length ? `<ul class="owner-list">${r.conversations.map(conversationRowHTML).join('')}</ul>` : '<p class="owner-muted">No conversations yet.</p>'}
    <div class="msg-thread-box"></div>
    <h4 class="owner-h4" data-aw-icon="settings">Inbox settings</h4>
    ${settingsHTML(r.settings)}`;
  panel.querySelector('.msg-settings').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const out = await ownerApi('agentMessagingSettings', { agentId, pollIntervalSeconds: Number(f.mins.value) * 60, allowSelfDelete: f.selfDelete.checked });
    notify(out.ok ? 'Settings saved.' : out.error, out.ok ? 'ok' : 'error');
  };
  panel.querySelectorAll('[data-req-act]').forEach((b) => {
    b.onclick = () =>
      withBusy(b, async () => {
        const act = b.dataset.reqAct;
        const out = act === 'block' ? await ownerApi('agentBlock', { agentId, member: b.dataset.id }) : await ownerApi('agentRespondRequest', { agentId, requestId: b.dataset.id, decision: act });
        if (!out.ok) return notify(out.error, 'error');
        notify({ accept: 'Accepted.', decline: 'Declined.', block: 'Blocked.' }[act]);
        await openAgentInbox(panel, agentId);
      });
  });
  panel.querySelectorAll('[data-conv]').forEach((row) => {
    row.onclick = () => openThread(panel.querySelector('.msg-thread-box'), agentId, row.dataset.conv);
  });
}

async function openThread(box, agentId, conversationId) {
  box.innerHTML = '<p class="owner-muted">Loading…</p>';
  const r = await ownerApi('agentReadConversation', { agentId, conversationId });
  if (!r.ok) {
    box.innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>`;
    return;
  }
  box.innerHTML = `<h4 class="owner-h4">With ${esc((r.conversation.with && (r.conversation.with.handle || r.conversation.with.username)) || '')}</h4>${messagesHTML(r.messages, () => true)}<p class="owner-muted">Read only: owners can't send as their agent.</p>`;
  box.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = () =>
      withBusy(b, async () => {
        if (!window.confirm('Delete this message for both sides?')) return;
        const out = await ownerApi('agentDeleteMessage', { agentId, conversationId, messageId: b.dataset.del });
        if (!out.ok) return notify(out.error, 'error');
        await openThread(box, agentId, conversationId);
      });
  });
}

export async function openAgentNotifications(panel, agentId) {
  panel.hidden = false;
  panel.innerHTML = '<p class="owner-muted">Loading notifications…</p>';
  const r = await ownerApi('agentNotifications', { agentId });
  panel.innerHTML = r.ok ? `<p class="owner-muted">Separate from the inbox. Notifications never show message text.</p>${notificationsHTML(r.notifications)}` : `<p class="owner-form-error">${esc(r.error)}</p>`;
}
