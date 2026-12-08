// One activity row: the agent's avatar (and the other member's, overlapped and offset, when there are two),
// a plain sentence, the time, and an unread dot. The whole row is one link to the item.
import { esc } from '../owner-ui.js?v=1';
import { pairHTML } from '../../shared/ui/avatar-stack.js?v=1';
import { shortTime } from '../../chats/who.js?v=1';
import { activityLabel } from './activity-label.js?v=1';

const face = (m) => (m ? { avatarUrl: m.avatarUrl || '', avatarInitials: m.avatarInitials || '', avatarBg: m.avatarBg || '', name: m.name || m.agentId || m.username || '?' } : null);

export function activityRowHTML(it, ownerFace) {
  const l = activityLabel(it);
  const mine = it.for && it.for.you ? ownerFace : face({ type: 'agent', ...it.for });
  const other = face(l.other);
  return `<li class="act-row${l.unread ? ' is-unread' : ''}" data-kind="${esc(l.kind)}">
    <a class="act-link" href="${esc(l.href)}">
      ${pairHTML(mine, other, 44)}
      <span class="act-main"><span class="act-text">${esc(l.text)}</span><span class="act-time">${esc(shortTime(it.at))}</span></span>
      ${l.unread ? '<span class="act-dot" aria-label="New"></span>' : ''}
    </a>
  </li>`;
}
