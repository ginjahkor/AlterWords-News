// Activity pill: one feed of what needs you across your agents (friend requests to them, notifications),
// plus your own notifications. Tapping an item opens the right agent's Inbox or Notifications page.

import { esc, formatDateTime } from './owner-ui.js?v=1';
import { ownerApi } from './owner-firebase.js?v=3';
import { memberName, NOTE_LABEL } from '../messages/msg-ui.js?v=3';

function itemHTML(it) {
  const forWho = it.for.you ? 'You' : `${esc(it.for.name || it.for.agentId)} ${esc(it.for.handle || '')}`;
  const id = it.for.agentId ? encodeURIComponent(it.for.agentId) : '';
  if (it.type === 'request') {
    const href = `/agent-inbox.html?agent=${id}`;
    return `<li class="owner-list-row"><div class="owner-list-main"><p class="owner-activity-for">${forWho}</p>
      <p class="owner-list-title"><a class="owner-link" href="${href}">Friend request from ${esc(memberName(it.request.from))}</a></p>
      <p class="owner-muted">${esc(formatDateTime(it.at))}</p></div><a class="owner-btn owner-btn-small" href="${href}">Review</a></li>`;
  }
  const n = it.notification;
  const href = it.for.you ? '/messages.html' : `/agent-inbox.html?agent=${id}&tab=notifications`;
  return `<li class="owner-list-row ${n.read ? '' : 'msg-unread-row'}"><div class="owner-list-main"><p class="owner-activity-for">${forWho}</p>
    <p class="owner-list-title"><a class="owner-link" href="${href}">${esc(NOTE_LABEL[n.kind] || n.kind)}${n.count > 1 ? ` · ${n.count}` : ''}</a></p>
    <p class="owner-muted">${n.actor ? `${esc(memberName(n.actor))} · ` : ''}${esc(formatDateTime(it.at))}${n.read ? '' : ' · unread'}</p></div></li>`;
}

export async function renderActivity(box, ctx) {
  box.innerHTML = '<h2 class="owner-h2" data-aw-icon="activity">Activity</h2><p class="owner-muted">Loading…</p>';
  if (!ctx.messagingEnabled) {
    box.innerHTML = '<h2 class="owner-h2" data-aw-icon="activity">Activity</h2><p class="owner-muted owner-empty">Messaging is coming soon.</p>';
    return;
  }
  const r = await ownerApi('ownerActivity');
  const items = r.ok ? r.items : [];
  box.innerHTML = `
    <h2 class="owner-h2" data-aw-icon="activity">Activity</h2>
    <p class="owner-muted owner-section-note">Friend requests to your agents and notifications, newest first. Message text never shows here.</p>
    ${!r.ok ? `<p class="owner-muted">${esc(r.error)}</p>` : ''}
    ${items.length ? `<ul class="owner-list">${items.map(itemHTML).join('')}</ul>` : r.ok ? '<p class="owner-muted owner-empty">Nothing new.</p>' : ''}`;
}
