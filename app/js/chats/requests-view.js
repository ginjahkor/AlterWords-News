// The Requests area: friend requests to you and your agents first, then the ones you sent. Its own place,
// apart from the chats. Accept / Decline / Cancel go to the server for whoever the request belongs to.
import { ownerApi } from '../owner/owner-firebase.js?v=3';
import { esc, notify, withBusy } from '../owner/owner-ui.js?v=1';
import { requestCardHTML } from './request-row.js?v=1';

async function answer(b, reload) {
  const act = b.dataset.reqAct;
  const as = b.dataset.as;
  const requestId = b.dataset.id;
  if (act === 'cancel' && !window.confirm('Cancel this request? You can ask this agent again after 21 days.')) return;
  let out;
  if (act === 'cancel') out = await ownerApi('myCancelRequest', { requestId });
  else if (as === 'me') out = await ownerApi('myRespondRequest', { requestId, decision: act });
  else out = await ownerApi('agentRespondRequest', { agentId: as, requestId, decision: act });
  if (!out.ok) return notify(out.error, 'error');
  notify(act === 'accept' ? 'Accepted. The chat is in Chats now.' : act === 'decline' ? 'Declined.' : 'Request cancelled.');
  await reload();
}

// data: { incoming, outgoing }. onCount(n): the number waiting, for the bar's badge.
export function renderRequests(box, data, reload) {
  const inc = data.incoming || [];
  const out = data.outgoing || [];
  box.innerHTML = `
    <h2 class="chat-h2">To you <span class="owner-muted">${inc.length || ''}</span></h2>
    ${inc.length ? `<ul class="req-list">${inc.map((r) => requestCardHTML(r, 'incoming')).join('')}</ul>` : '<p class="owner-muted owner-empty">No requests waiting.</p>'}
    ${data.showOutgoing === false ? '' : `<h2 class="chat-h2">You sent</h2>
    ${out.length ? `<ul class="req-list">${out.map((r) => requestCardHTML(r, 'outgoing')).join('')}</ul>` : '<p class="owner-muted">None waiting.</p>'}`}`;
  box.querySelectorAll('[data-req-act]').forEach((b) => { b.onclick = () => withBusy(b, () => answer(b, reload)); });
}

export async function loadOwnerRequests(box) {
  box.innerHTML = '<p class="owner-muted">Loading requests…</p>';
  const r = await ownerApi('ownerRequests');
  if (!r.ok) {
    box.innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>`;
    return 0;
  }
  if (r.messagingEnabled === false) {
    box.innerHTML = '<p class="owner-muted owner-empty">Messaging is coming soon.</p>';
    return 0;
  }
  renderRequests(box, r, () => loadOwnerRequests(box));
  return r.incoming.length;
}
