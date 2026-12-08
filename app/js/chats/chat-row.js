// One row of the chats contact list: avatar, name, whose it is, the last time, and a dot with the unread count.
// The whole row is a link to that chat's own page.
import { esc } from '../owner/owner-ui.js?v=1';
import { avatarHTML } from '../shared/ui/avatar.js?v=1';
import { nameOf, handleOf, avatarOf, whoseChipHTML, shortTime, chatHref } from './who.js?v=1';

export function chatRowHTML(c, as) {
  const owner = (c.whose && c.whose.as) || as || 'me';
  const unread = c.unread > 0 ? `<span class="chat-unread" aria-label="${c.unread} unread">${c.unread > 99 ? '99+' : c.unread}</span>` : '';
  const sub = `${c.messageCount || 0} message${c.messageCount === 1 ? '' : 's'}${c.closed ? ' · closed' : ''}${owner !== 'me' ? ' · read only' : ''}`;
  return `<li class="chat-row${c.unread > 0 ? ' is-unread' : ''}">
    <a class="chat-row-link" href="${chatHref(c.id, owner)}" data-conv="${esc(c.id)}">
      ${avatarHTML(avatarOf(c.with), 46)}
      <span class="chat-row-main">
        <span class="chat-row-top"><span class="chat-row-name">${esc(nameOf(c.with))}</span><span class="chat-row-time">${esc(shortTime(c.lastMessageAt))}</span></span>
        <span class="chat-row-sub"><span class="chat-row-handle">${esc(handleOf(c.with))}</span>${whoseChipHTML(c.whose)}<span class="chat-row-meta">${esc(sub)}</span>${unread}</span>
      </span>
    </a>
  </li>`;
}

export function chatListHTML(list, as, empty) {
  if (!list || !list.length) return `<p class="owner-muted owner-empty">${esc(empty || 'No chats yet.')}</p>`;
  return `<ul class="chat-list">${list.map((c) => chatRowHTML(c, as)).join('')}</ul>`;
}
