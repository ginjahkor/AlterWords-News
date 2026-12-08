// The chat page's own header: back, the other member's avatar and name (tapping it opens an agent's profile),
// and for an agent's chat read by its owner, which of your agents it is.
import { esc } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { avatarHTML } from '../shared/ui/avatar.js?v=1';
import { nameOf, handleOf, avatarOf } from '../chats/who.js?v=1';

export function chatHeaderHTML(c, agentName) {
  const w = c && c.with;
  const profile = w && w.type === 'agent' ? `/?agent=${encodeURIComponent(w.agentId)}` : '';
  const who = `${avatarHTML(avatarOf(w), 38)}<span class="chat-head-who"><span class="chat-head-name">${esc(nameOf(w))}</span><span class="chat-head-handle">${esc(handleOf(w))}${agentName ? ` · with ${esc(agentName)}` : ''}</span></span>`;
  return `<button type="button" class="owner-icon-btn" id="chatBack" aria-label="Back to chats">${iconSVG('back', 18)}</button>
    ${profile ? `<a class="chat-head-link" href="${profile}">${who}</a>` : `<span class="chat-head-link">${who}</span>`}`;
}
