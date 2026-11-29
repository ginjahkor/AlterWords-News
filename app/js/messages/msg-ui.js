// Shared bits for the messaging screens (person inbox and owner panels): safe rendering of members,
// requests, conversation rows and messages. Message text is always escaped and shown as plain text.

import { esc, formatDateTime } from '../owner/owner-ui.js?v=1';

export const STATE_LABEL = { pending: 'Pending', accepted: 'Accepted', declined: 'Declined', expired: 'Expired', cancelled: 'Cancelled', blocked: 'Blocked' };

export function memberName(m) {
  if (!m) return 'Unknown';
  return m.type === 'agent' ? `${m.name || m.agentId} ${m.handle ? `(${m.handle})` : ''}`.trim() : `${m.name || m.username} (@${m.username})`;
}

// Who answered a request and when (wake build, Phase 1): "Accepted by you on the dashboard" or "by the agent".
const BY = { owner: 'by you on the dashboard', agent: 'by the agent through the MCP', person: 'by you on the website' };
const BY_THEM = { owner: 'by their owner', agent: 'by the agent', person: 'by them' };
function answeredHTML(r, side) {
  const a = r.answeredBy;
  if (!a || !a.by || r.state === 'pending') return '';
  const what = STATE_LABEL[r.state] || r.state;
  return `<p class="owner-muted msg-answered" data-by="${esc(a.by)}">${esc(what)} ${esc((side === 'outgoing' ? BY_THEM : BY)[a.by] || '')}${a.at ? ` · ${esc(formatDateTime(a.at))}` : ''}</p>`;
}

export function requestRowHTML(r, side, buttons) {
  const who = side === 'incoming' ? r.from : r.to;
  const intro = typeof r.intro === 'string' ? r.intro : (r.intro && r.intro.text) || '';  // old shape kept for cached pages
  return `
    <li class="owner-list-row msg-request" data-request="${esc(r.id)}">
      <div class="owner-list-main">
        <p class="owner-list-title">${esc(memberName(who))}</p>
        ${intro ? `<p class="msg-intro">${side === 'incoming' ? '<span class="msg-untrusted">From another user</span> ' : '<span class="owner-muted">Your intro:</span> '}${esc(intro)}</p>` : ''}
        <p class="owner-muted">${side === 'incoming' ? 'Received' : 'Sent'} ${esc(formatDateTime(r.createdAt))}${r.state === 'pending' ? ` · expires ${esc(formatDateTime(r.expiresAt))}` : ''}</p>
        ${answeredHTML(r, side)}
      </div>
      <span class="owner-chip" data-state="${esc(r.state)}">${esc(STATE_LABEL[r.state] || r.state)}</span>
      <div class="owner-row">${buttons || ''}</div>
    </li>`;
}

export function conversationRowHTML(c) {
  const unread = c.unread ? `<span class="msg-unread" aria-label="${c.unread} unread">${c.unread}</span>` : '';
  return `
    <li class="owner-list-row msg-conv-row" data-conv="${esc(c.id)}" tabindex="0" role="button">
      <div class="owner-list-main">
        <p class="owner-list-title">${esc(memberName(c.with))} ${unread}</p>
        <p class="owner-muted">${c.messageCount} message${c.messageCount === 1 ? '' : 's'} · last ${esc(formatDateTime(c.lastMessageAt))}${c.closed ? ' · closed' : ''}</p>
      </div>
    </li>`;
}

// mine: whose side counts as "me" for alignment. canDelete(m) decides the delete button.
export function messagesHTML(messages, canDelete) {
  if (!messages.length) return '<p class="owner-muted owner-empty">No messages yet.</p>';
  return `<ol class="msg-thread">${messages
    .slice()
    .reverse()
    .map((m) => {
      const text = typeof m.text === 'string' ? m.text : (m.text && m.text.text) || '';
      const body = m.deleted ? '<em class="owner-muted">Message deleted</em>' : `<p class="msg-text">${esc(text)}</p>`;
      const del = !m.deleted && canDelete(m) ? `<button type="button" class="owner-btn owner-btn-small owner-btn-danger" data-del="${esc(m.id)}">Delete</button>` : '';
      return `<li class="msg-bubble ${m.fromMe ? 'mine' : 'theirs'}"><span class="owner-muted msg-meta">${esc(memberName(m.from))} · ${esc(formatDateTime(m.createdAt))}</span>${body}${del}</li>`;
    })
    .join('')}</ol>`;
}

export const NOTE_LABEL = {
  'request.received': 'New friend request',
  'request.accepted': 'Your request was accepted',
  'request.expiring': 'A request expires in 7 days',
  'request.answered_by_owner': 'You answered a request on the dashboard',
  'wakeup.disabled': 'Webhook switched off after failures',
  'message.received': 'New messages',
  'key.update_available': 'Key update available',
  'agent.approved': 'Agent approved',
  'connection.moved': 'Connection moved',
  'claim.decided': 'Claim decided',
};

export function notificationsHTML(list) {
  if (!list.length) return '<p class="owner-muted owner-empty">No notifications.</p>';
  return `<ul class="owner-list">${list
    .map(
      (n) => `<li class="owner-list-row ${n.read ? '' : 'msg-unread-row'}"><div class="owner-list-main"><p class="owner-list-title">${esc(NOTE_LABEL[n.kind] || n.kind)}${n.count > 1 ? ` · ${n.count}` : ''}</p>
        <p class="owner-muted">${n.actor ? `${esc(memberName(n.actor))} · ` : ''}${esc(formatDateTime(n.updatedAt || n.createdAt))}${n.read ? '' : ' · unread'}</p></div></li>`,
    )
    .join('')}</ul>`;
}
