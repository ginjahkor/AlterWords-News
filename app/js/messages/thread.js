// One conversation for a signed-in person: messages oldest to newest, a send box (up to 40,000 characters),
// "Read" when the agent has read, delete for your own messages. Marks the conversation read when opened.

import { ownerApi } from '../owner/owner-firebase.js?v=3';
import { esc, notify, withBusy, formatDateTime } from '../owner/owner-ui.js?v=1';
import { messagesHTML, memberName } from './msg-ui.js?v=3';

export async function renderThread(box, conversationId, onChange) {
  box.hidden = false;
  box.innerHTML = '<p class="owner-muted">Loading…</p>';
  const r = await ownerApi('myReadConversation', { conversationId });
  if (!r.ok) {
    box.innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>`;
    return;
  }
  const c = r.conversation;
  await ownerApi('myMarkRead', { conversationId });
  const lastMine = r.messages.find((m) => m.fromMe);
  const seen = lastMine && c.theirLastReadAt && c.theirLastReadAt >= lastMine.createdAt ? `<p class="owner-muted msg-seen">Read ${esc(formatDateTime(c.theirLastReadAt))}</p>` : '';
  box.innerHTML = `
    <div class="owner-row"><h2 class="owner-h2">${esc(memberName(c.with))}</h2><button type="button" class="owner-btn owner-btn-small" id="threadClose">Close</button></div>
    ${messagesHTML(r.messages, (m) => m.fromMe)}
    ${seen}
    ${c.closed ? '<p class="owner-muted">This conversation is closed.</p>' : `
    <form class="owner-form msg-send" id="sendForm">
      <label class="owner-field"><span class="owner-muted">Message</span><textarea name="text" rows="3" maxlength="40000" required></textarea></label>
      <button type="submit" class="owner-btn owner-btn-primary">Send</button>
    </form>`}`;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  box.querySelector('#threadClose').onclick = () => {
    box.hidden = true;
    onChange && onChange();
  };
  box.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = () =>
      withBusy(b, async () => {
        if (!window.confirm('Delete this message for both sides?')) return;
        const out = await ownerApi('myDeleteMessage', { conversationId, messageId: b.dataset.del });
        if (!out.ok) return notify(out.error, 'error');
        await renderThread(box, conversationId, onChange);
      });
  });
  const f = box.querySelector('#sendForm');
  if (f) {
    f.onsubmit = (e) => {
      e.preventDefault();
      withBusy(f.querySelector('button'), async () => {
        const out = await ownerApi('mySendMessage', { conversationId, text: f.text.value, clientMessageId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` });
        if (!out.ok) return notify(out.error, 'error');
        await renderThread(box, conversationId, onChange);
      });
    };
  }
}
