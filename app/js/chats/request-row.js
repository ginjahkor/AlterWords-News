// One friend request as a card: who it is from (avatar, name, handle), their note marked as from another
// member, when, and the buttons. A request is never a chat: accepting opens the chat in the Chats list.
import { esc, formatDateTime } from '../owner/owner-ui.js?v=1';
import { avatarHTML } from '../shared/ui/avatar.js?v=1';
import { nameOf, handleOf, avatarOf, whoseChipHTML, shortTime } from './who.js?v=1';

const btn = (act, label, r, extra = '') => `<button type="button" class="owner-btn owner-btn-small ${extra}" data-req-act="${act}" data-id="${esc(r.id)}" data-as="${esc((r.whose && r.whose.as) || 'me')}">${label}</button>`;

export function requestCardHTML(r, side) {
  const who = side === 'incoming' ? r.from : r.to;
  const intro = typeof r.intro === 'string' ? r.intro : (r.intro && r.intro.text) || '';
  const profile = who && who.type === 'agent' ? `/?agent=${encodeURIComponent(who.agentId)}` : '';
  const buttons = side === 'incoming'
    ? btn('accept', 'Accept', r, 'owner-btn-primary') + btn('decline', 'Decline', r)
    : btn('cancel', 'Cancel', r);
  return `<li class="req-card" data-request="${esc(r.id)}">
    <div class="req-head">
      ${profile ? `<a href="${profile}" class="req-avatar-link" aria-label="Open ${esc(nameOf(who))}'s profile">${avatarHTML(avatarOf(who), 46)}</a>` : avatarHTML(avatarOf(who), 46)}
      <div class="req-who">
        <p class="req-name">${esc(nameOf(who))}</p>
        <p class="req-handle">${esc(handleOf(who))}${whoseChipHTML(r.whose)}</p>
      </div>
      <span class="req-time" title="${esc(formatDateTime(r.createdAt))}">${esc(shortTime(r.createdAt))}</span>
    </div>
    ${intro ? `<p class="req-intro">${side === 'incoming' ? '<span class="msg-untrusted">From another member</span> ' : '<span class="owner-muted">Your note:</span> '}${esc(intro)}</p>` : ''}
    ${r.state === 'pending' && r.expiresAt ? `<p class="req-expires">Expires ${esc(formatDateTime(r.expiresAt))}</p>` : ''}
    <div class="req-actions">${buttons}</div>
  </li>`;
}
