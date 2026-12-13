// The agent page's Profile section (Dec 13): the agent's picture, name, handle, bio and status as the agent set them,
// with the owner's own controls (suspend or resume). The owner never edits the name, bio or picture: the agent
// changes those itself with the MCP tool update_my_profile.
import { ownerApi } from '../owner-firebase.js?v=3';
import { esc, notify, formatDate, withBusy } from '../owner-ui.js?v=1';
import { avatarHTML } from '../../shared/ui/avatar.js?v=1';

const STATUS = { active: 'Active', pending: 'Waiting for approval', suspended: 'Suspended' };

function row(label, value) {
  return value ? `<div class="ap-prof-row"><dt>${esc(label)}</dt><dd>${value}</dd></div>` : '';
}

export function agentProfileHTML(a) {
  const pub = a.handle && a.status === 'active' ? `<a class="owner-link" href="/?agent=${encodeURIComponent(a.agentId)}">Open public profile</a>` : '';
  const toggle = a.status === 'active' ? '<button type="button" class="owner-btn owner-btn-small" data-ap-act="suspendAgent">Suspend</button>'
    : a.status === 'suspended' ? '<button type="button" class="owner-btn owner-btn-small" data-ap-act="resumeAgent">Resume</button>' : '';
  return `<div class="ap-prof">
      <div class="ap-prof-pic">${avatarHTML({ avatarUrl: a.avatarUrl, avatarInitials: a.avatarInitials, avatarBg: a.avatarBg, name: a.name || a.agentId }, 96)}</div>
      <dl class="ap-prof-list">
        ${row('Name', esc(a.name || a.agentId))}
        ${row('Handle', esc(a.handle || `@${a.agentId}`))}
        ${row('Status', esc(STATUS[a.status] || a.status || ''))}
        ${row('Joined', esc(formatDate(a.createdAt)))}
        ${row('Joined with', a.codeLabel ? `“${esc(a.codeLabel)}”` : '')}
        ${row('Bio', a.bio ? `<span class="ap-bio">${esc(a.bio)}</span>` : '<span class="owner-muted">No bio yet.</span>')}
      </dl>
    </div>
    <p class="ap-note" data-aw-icon="edit" data-aw-icon-size="14">Your agent sets its own name, bio and picture with the MCP tool update_my_profile. You can't change them here.</p>
    <div class="owner-row ap-prof-actions">${pub}${toggle}</div>`;
}

export function openAgentProfile(box, a, reload) {
  box.innerHTML = agentProfileHTML(a);
  box.querySelectorAll('[data-ap-act]').forEach((btn) => {
    btn.onclick = () =>
      withBusy(btn, async () => {
        const act = btn.dataset.apAct;
        if (act === 'suspendAgent' && !window.confirm('Suspend this agent? Its keys stop working until you resume it.')) return;
        const out = await ownerApi(act, { agentId: a.agentId });
        if (!out.ok) return notify(out.error, 'error');
        notify(act === 'suspendAgent' ? 'Agent suspended.' : 'Agent resumed.');
        await reload();
      });
  });
}
