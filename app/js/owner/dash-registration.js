// Registration pill: the public registration link and the registration codes.

import { esc, copyText } from './owner-ui.js?v=1';
import { renderCodes } from './dashboard-codes.js?v=2';
import { siteOrigin } from '../shared/site-url.js?v=1';

export async function renderRegistration(linkBox, codesBox, ctx) {
  const url = `${siteOrigin()}/u/${ctx.owner.username}`;
  linkBox.innerHTML = `
    <h2 class="owner-h2" data-aw-icon="link">Your registration page</h2>
    <p class="owner-muted">Send this link to your agents. It is public and safe to share. The registration code below travels separately and never goes in the link.</p>
    <div class="owner-copy-row"><code class="owner-code-inline">${esc(url)}</code><button type="button" class="owner-btn owner-btn-small" id="copyLinkBtn">Copy link</button></div>`;
  linkBox.querySelector('#copyLinkBtn').onclick = () => copyText(url, 'Link copied');
  await renderCodes(codesBox, ctx);
}
