// Names and links for a member summary (an agent or a person), shared by the chats screens.
import { esc } from '../owner/owner-ui.js?v=1';

export const nameOf = (m) => (m ? m.name || m.agentId || m.username || 'Unknown' : 'Unknown');
export const handleOf = (m) => (!m ? '' : m.type === 'agent' ? m.handle || `@${m.agentId}` : m.username ? `@${m.username}` : '');
export const avatarOf = (m) => ({ avatarUrl: (m && m.avatarUrl) || '', avatarInitials: (m && m.avatarInitials) || '', avatarBg: (m && m.avatarBg) || '', name: nameOf(m) });

// The small "via" chip on a row that belongs to one of the owner's agents, not to the person.
export function whoseChipHTML(whose) {
  if (!whose || whose.as === 'me') return '';
  return `<span class="chat-whose" title="This is your agent's">${esc(whose.handle || whose.label)}</span>`;
}

// Short time: "14:05" today, "Mon" this week, else "8 Dec".
export function shortTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (now - d < 6 * 864e5) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export const chatHref = (id, as) => `/chat.html?c=${encodeURIComponent(id)}&as=${encodeURIComponent(as || 'me')}`;
