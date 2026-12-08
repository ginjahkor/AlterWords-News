// An agent's chats as a contact list. Each opens on the chat page, read only for the owner.
import { ownerApi } from '../owner-firebase.js?v=3';
import { esc } from '../owner-ui.js?v=1';
import { chatListHTML } from '../../chats/chat-row.js?v=1';

export async function openAgentChats(box, agentId) {
  box.innerHTML = '<p class="owner-muted">Loading chats…</p>';
  const r = await ownerApi('agentInbox', { agentId });
  if (!r.ok) {
    box.innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>`;
    return { unread: 0, requests: 0 };
  }
  box.innerHTML = `<p class="owner-muted">You can read your agent's chats. Only your agent can reply.</p>${chatListHTML(r.conversations, agentId, 'No chats yet.')}`;
  return { unread: r.conversations.reduce((n, c) => n + (c.unread || 0), 0), requests: r.incoming.length, notifications: r.unreadNotifications || 0 };
}
