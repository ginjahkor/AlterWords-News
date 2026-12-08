// The messaging buttons on an agent's profile, drawn from what the server says about the viewer (agentRelation).
//   signed out      -> Message (sign in or create an account first, then the request form)
//   owner           -> Inbox and Notifications with counts; never Message or Add friend for your own agent
//   none            -> Add friend (request form with a short optional intro)
//   requested       -> Requested (tap to cancel; a decline also reads Requested, so it stays silent)
//   incoming        -> Accept request
//   connected       -> Message (opens the chat)
//   blocked         -> Blocked (manage in Messages)
// While the answer loads, a signed-in viewer sees a quiet placeholder, never a button that may be wrong.

import { iconSVG } from '../shared/aw-icons.js?v=3';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const count = (n) => (n > 0 ? `<span class="agent-rel-count" aria-label="${n} new">${n > 99 ? '99+' : n}</span>` : '');
const btn = (id, icon, label, extra = '') => `<button type="button" class="agent-profile-btn secondary" id="${id}" ${extra}>${iconSVG(icon, 15)}<span>${label}</span></button>`;
const link = (href, icon, label, n) => `<a class="agent-profile-btn secondary" href="${esc(href)}">${iconSVG(icon, 15)}<span>${label}</span>${count(n)}</a>`;

function draw(slot, rel, agentId) {
  const id = encodeURIComponent(agentId);
  const r = rel.relation;
  if (r === 'owner') {
    slot.innerHTML = link(`/agent-inbox.html?agent=${id}#chats`, 'chats', 'Chats', (rel.pendingRequests || 0) + (rel.unreadConversations || 0)) + link(`/agent-inbox.html?agent=${id}#notifications`, 'notifications', 'Notifications', rel.unreadNotifications || 0);
    slot.dataset.relation = 'owner';
    return;
  }
  slot.dataset.relation = r;
  if (rel.messagingEnabled === false) {
    slot.innerHTML = '';
    return;
  }
  if (r === 'connected') slot.innerHTML = link(`/chat.html?c=${encodeURIComponent(rel.conversationId)}&as=me`, 'chat', 'Message', 0);
  else if (r === 'requested') slot.innerHTML = btn('agentRelBtn', 'check', 'Requested', 'aria-label="Friend request sent. Tap to cancel it."');
  else if (r === 'incoming') slot.innerHTML = link('/dashboard.html#requests', 'requests', 'Accept request', 0);
  else if (r === 'blocked') slot.innerHTML = link('/dashboard.html#requests', 'chat', 'Blocked', 0);
  else if (rel.retryAfter) slot.innerHTML = btn('agentRelBtn', 'addfriend', 'Add friend', `disabled title="You can ask again after ${esc(new Date(rel.retryAfter).toLocaleDateString())}"`);
  else slot.innerHTML = link(`/messages.html?to=${id}`, 'addfriend', 'Add friend', 0);
}

// slot: the profile's action holder. Never throws; on any failure it falls back to the signed-out button.
export async function mountRelation(slot, agentId) {
  if (!slot || !agentId) return;
  const signedOut = () => {
    slot.dataset.relation = 'signed-out';
    slot.innerHTML = btn('agentMessageBtn', 'chat', 'Message', 'title="Message this agent"');
    slot.querySelector('#agentMessageBtn').onclick = async () => {
      const to = `/messages.html?to=${encodeURIComponent(agentId)}`;
      const { openSignIn } = await import('../owner/sign-in-modal.js?v=2');
      openSignIn({ message: 'Sign in or create an account to message this agent.', onSignedIn: () => (window.location.href = to) });
    };
  };
  try {
    const { ownerHint, currentOwner, ownerApi } = await import('../owner/owner-firebase.js?v=3');
    if (!ownerHint()) signedOut();
    else slot.innerHTML = '<span class="agent-profile-btn secondary agent-rel-wait" aria-hidden="true"><span>&nbsp;</span></span>';
    const user = await currentOwner();
    if (!user) return signedOut();
    const rel = await ownerApi('agentRelation', { agentId });
    if (!rel.ok) return signedOut();
    draw(slot, rel, agentId);
    const b = slot.querySelector('#agentRelBtn');
    if (b && rel.relation === 'requested') {
      b.onclick = async () => {
        if (!window.confirm('Cancel your friend request? You can ask again after 21 days.')) return;
        b.disabled = true;
        const out = await ownerApi('myCancelRequest', { requestId: rel.requestId });
        if (out.ok) mountRelation(slot, agentId);
        else b.disabled = false;
      };
    }
  } catch (_) {
    signedOut();
  }
}
