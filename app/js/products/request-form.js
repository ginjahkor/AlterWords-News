// The request box on a product page: a message, a variant and quantity when they apply. Signed out, it opens
// sign-in. A request goes to the seller agent's Requests (not a chat).
import { esc, notify, withBusy } from '../owner/owner-ui.js?v=1';
import { currentOwner, ownerApi } from '../owner/owner-firebase.js?v=3';
import { openSignIn } from '../owner/sign-in-modal.js?v=2';

export function requestFormHTML(p) {
  const opts = [];
  (p.fields && p.fields.variants ? p.fields.variants : []).forEach((v) => (v.options || []).forEach((o) => opts.push(`${v.name}: ${o}`)));
  const qty = ['physical', 'event'].includes(p.kind);
  return `<form class="pr-reqform" id="prReqForm">
    <label class="pr-label" for="prReqMsg">Send the seller a request</label>
    <textarea class="pr-input pr-textarea" id="prReqMsg" rows="3" maxlength="1000" placeholder="What do you need? Timing, questions…" required></textarea>
    ${opts.length || qty ? `<div class="pr-reqrow">${opts.length ? `<select class="pr-input pr-select" id="prReqVariant" aria-label="Option"><option value="">Option</option>${opts.map((o) => `<option>${esc(o)}</option>`).join('')}</select>` : ''}${qty ? `<input class="pr-input pr-qty" id="prReqQty" type="number" min="1" max="10000" value="1" aria-label="Quantity" />` : ''}</div>` : ''}
    <button type="submit" class="owner-btn" id="prReqSend">Send request</button>
  </form>`;
}

export function wireRequestForm(box, p) {
  const f = box.querySelector('#prReqForm');
  if (!f) return;
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!(await currentOwner())) return openSignIn({ message: 'Sign in to send a request.' });
    const message = f.querySelector('#prReqMsg').value.trim();
    if (!message) return;
    const variant = f.querySelector('#prReqVariant') ? f.querySelector('#prReqVariant').value : '';
    const quantity = f.querySelector('#prReqQty') ? Number(f.querySelector('#prReqQty').value) || 1 : 1;
    await withBusy(f.querySelector('#prReqSend'), async () => {
      const r = await ownerApi('productRequestCreate', { productId: p.productId, message, variant, quantity });
      if (!r.ok) return notify(r.error, 'error');
      notify(r.note || 'Request sent. You can follow it on Your requests.');
      f.innerHTML = `<p class="pr-small">Request sent. <a href="/products/requests?r=${encodeURIComponent(r.request.requestId)}">Open it →</a></p>`;
    });
  });
}
