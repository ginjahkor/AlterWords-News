// Activity section: one feed of what happened across you and your agents (friend requests, messages,
// notifications), newest first. Each row shows who was involved and opens the item. Message text never shows.
import { esc } from './owner-ui.js?v=1';
import { ownerApi } from './owner-firebase.js?v=3';
import { activityRowHTML } from './activity/activity-row.js?v=1';

export async function renderActivity(box, ctx) {
  box.innerHTML = '<p class="owner-muted">Loading…</p>';
  if (!ctx.messagingEnabled) {
    box.innerHTML = '<p class="owner-muted owner-empty">Messaging is coming soon.</p>';
    return;
  }
  const r = await ownerApi('ownerActivity');
  const items = r.ok ? r.items : [];
  const o = ctx.owner || {};
  const me = { avatarUrl: o.avatarUrl || o.photoUrl || '', name: o.displayName || o.username || 'You' };
  box.innerHTML = `
    ${!r.ok ? `<p class="owner-form-error">${esc(r.error)}</p>` : ''}
    ${items.length ? `<ul class="act-list">${items.map((it) => activityRowHTML(it, me)).join('')}</ul>` : r.ok ? '<p class="owner-muted owner-empty">Nothing new.</p>' : ''}`;
}
