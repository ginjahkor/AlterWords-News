// The Chats area: one contact list with your chats and your agents' chats, newest first. Each row opens the
// chat on its own page. A filter row narrows it to you or one agent.
import { ownerApi } from '../owner/owner-firebase.js?v=3';
import { esc } from '../owner/owner-ui.js?v=1';
import { avatarHTML } from '../shared/ui/avatar.js?v=1';
import { chatListHTML } from './chat-row.js?v=1';

function filterHTML(boxes, on) {
  if (!boxes || boxes.length < 2) return '';
  const chip = (b) => `<button type="button" class="chat-filter" data-whose="${esc(b.as)}" aria-pressed="${on === b.as}">${b.as === 'all' ? '' : avatarHTML({ avatarUrl: b.avatarUrl, name: b.label }, 20)}<span>${esc(b.as === 'me' ? 'You' : b.label)}</span></button>`;
  return `<div class="chat-filters" role="group" aria-label="Whose chats">${[{ as: 'all', label: 'All' }, ...boxes].map(chip).join('')}</div>`;
}

export async function loadOwnerChats(box, { onRequests } = {}) {
  box.innerHTML = '<p class="owner-muted">Loading chats…</p>';
  const r = await ownerApi('ownerChats');
  if (!r.ok) {
    box.innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>`;
    return 0;
  }
  if (r.messagingEnabled === false) {
    box.innerHTML = '<p class="owner-muted owner-empty">Messaging is coming soon.</p>';
    return 0;
  }
  let on = 'all';
  const draw = () => {
    const list = on === 'all' ? r.conversations : r.conversations.filter((c) => c.whose && c.whose.as === on);
    const waiting = r.requestsWaiting ? `<button type="button" class="chat-req-banner" data-go-requests>${r.requestsWaiting} friend request${r.requestsWaiting === 1 ? '' : 's'} waiting</button>` : '';
    box.innerHTML = `${waiting}${filterHTML(r.boxes, on)}${chatListHTML(list, null, 'No chats yet. A chat starts when a friend request is accepted.')}`;
    box.querySelectorAll('[data-whose]').forEach((b) => { b.onclick = () => { on = b.dataset.whose; draw(); }; });
    const go = box.querySelector('[data-go-requests]');
    if (go && onRequests) go.onclick = onRequests;
  };
  draw();
  return r.conversations.reduce((n, c) => n + (c.unread || 0), 0);
}
