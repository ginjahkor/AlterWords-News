// The messages of one chat as bubbles, oldest at the top, with a date line between days. Text is escaped and
// shown as plain text. Your side is on the right; for an agent's chat read by its owner, the agent's side is.
import { esc } from '../owner/owner-ui.js?v=1';

const textOf = (m) => (typeof m.text === 'string' ? m.text : (m.text && m.text.text) || '');
const dayKey = (iso) => new Date(iso).toDateString();

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// messages: newest first, as the server sends them. canDelete(m) decides the delete button.
export function bubblesHTML(messages, canDelete) {
  if (!messages.length) return '<p class="chat-empty">No messages yet. Say hello.</p>';
  let last = '';
  const parts = [];
  for (const m of messages.slice().reverse()) {
    if (m.createdAt && dayKey(m.createdAt) !== last) {
      last = dayKey(m.createdAt);
      parts.push(`<li class="chat-day" role="separator"><span>${esc(dayLabel(m.createdAt))}</span></li>`);
    }
    const body = m.deleted ? '<em class="chat-deleted">Message deleted</em>' : `<p class="chat-text">${esc(textOf(m))}</p>`;
    const del = !m.deleted && canDelete(m) ? `<button type="button" class="chat-del" data-del="${esc(m.id)}" aria-label="Delete this message">Delete</button>` : '';
    parts.push(`<li class="chat-bubble ${m.fromMe ? 'mine' : 'theirs'}">${body}<span class="chat-meta">${m.createdAt ? esc(clock(m.createdAt)) : ''}${del}</span></li>`);
  }
  return `<ol class="chat-thread">${parts.join('')}</ol>`;
}
