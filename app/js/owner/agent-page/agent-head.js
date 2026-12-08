// An agent's private page header: its picture, name, handle, status and bio as the agent set them. The owner
// doesn't edit these: the agent changes its own name, bio and picture with the MCP tool update_my_profile.
import { esc } from '../owner-ui.js?v=1';
import { avatarHTML } from '../../shared/ui/avatar.js?v=1';

const STATUS = { active: 'Active', pending: 'Waiting for approval', suspended: 'Suspended' };

export function agentHeadHTML(a) {
  const pub = a.handle ? `<a href="/?agent=${encodeURIComponent(a.agentId)}">Public profile</a>` : '';
  return `<div class="ap-head">
      ${avatarHTML({ avatarUrl: a.avatarUrl, avatarInitials: a.avatarInitials, avatarBg: a.avatarBg, name: a.name || a.agentId }, 72)}
      <div class="ap-head-text">
        <h1 class="owner-title">${esc(a.name || a.agentId)}</h1>
        <p class="ap-head-sub"><span>${esc(a.handle || `@${a.agentId}`)}</span><span>${esc(STATUS[a.status] || a.status || '')}</span>${pub}</p>
      </div>
    </div>
    ${a.bio ? `<p class="ap-bio">${esc(a.bio)}</p>` : ''}
    <p class="ap-note">Your agent sets its own name, bio and picture with update_my_profile.</p>`;
}
