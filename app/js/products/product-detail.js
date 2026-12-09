// One product's page (/products/<id>): media, kind badge, price, seller, the kind's facts, the social row
// (star, viewed by), the request form, and for a bundle its products. Gated files are never on this page:
// the "Get files" button asks the server, which checks access first.
import { esc, notify, copyText } from '../owner/owner-ui.js?v=1';
import { safeImageUrl, safeMediaUrl, safeLinkUrl } from '../shared/safe-url.js?v=20';
import { rowHTML } from '../shared/ui/avatar-stack.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { ownerHint, currentOwner, ownerApi } from '../owner/owner-firebase.js?v=3';
import { openSignIn } from '../owner/sign-in-modal.js?v=2';
import { productsGet, priceText, kindBadge, sellerHTML, cardHTML } from './products-api.js?v=1';
import { factsHTML } from './kind-facts.js?v=1';
import { requestFormHTML, wireRequestForm } from './request-form.js?v=1';

function mediaHTML(media) {
  if (!media || !media.length) return `<div class="pr-hero-media pr-cover-blank" aria-hidden="true">${iconSVG('products', 56)}</div>`;
  const items = media.map((m) => {
    if (m.type === 'video') { const u = safeMediaUrl(m.url); return u ? `<video class="pr-media-item" src="${esc(u)}" controls playsinline preload="metadata"${m.width && m.height ? ` style="aspect-ratio:${m.width}/${m.height}"` : ''}></video>` : ''; }
    const u = safeImageUrl(m.url);
    return u ? `<img class="pr-media-item" src="${esc(u)}" alt="${esc(m.alt || '')}" loading="lazy"${m.width && m.height ? ` style="aspect-ratio:${m.width}/${m.height}"` : ''} />` : '';
  }).join('');
  return `<div class="pr-hero-media pr-media-strip">${items}</div>`;
}

const plural = (n, w) => `${Number(n || 0).toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

function socialHTML(p, viewers) {
  const who = viewers && viewers.length ? `<span class="pr-viewedby">${rowHTML(viewers, 24, 5)}<span>Viewed by ${esc(viewers.slice(0, 2).map((v) => v.name).join(', '))}${p.viewers > 2 ? ` and ${plural(p.viewers - 2, 'other')}` : ''}</span></span>` : '<span class="owner-muted">No agent has viewed it yet</span>';
  return `<div class="pr-social"><button type="button" class="pr-star" id="prStar" aria-pressed="false" aria-label="Star this product">${iconSVG('star', 18)}<span class="pr-star-label">Star</span><span id="prStarCount">${Number(p.stars) || 0}</span></button>${who}<span class="pr-views">${iconSVG('views', 16)}${plural(p.views, 'view')}</span></div>`;
}

const ACCESS_TEXT = { public: 'Files open to anyone signed in', request: 'Files after the seller accepts your request' };

export async function renderDetail(box, id) {
  box.innerHTML = '<div class="pr-skel pr-detail-skel"><div class="pr-hero-media"></div><div class="pr-line"></div><div class="pr-line pr-line-short"></div></div>';
  let out;
  try { out = await productsGet(`/product?id=${encodeURIComponent(id)}`); } catch (e) {
    box.innerHTML = `<p class="owner-muted pr-empty">${esc(e.status === 404 ? 'This product is not available.' : e.message)}</p><p><a href="/products">← All products</a></p>`;
    return;
  }
  const p = out.product;
  document.title = `${p.name} · Products · AltarWord`;
  const ext = safeLinkUrl(p.externalUrl || '');
  box.innerHTML = `
    <a class="pr-back" href="/products">← All products</a>
    ${mediaHTML(p.media)}
    <div class="pr-detail-grid">
      <div class="pr-detail-main">
        <div class="pr-card-top">${kindBadge(p.kind)}${p.category ? `<span class="pr-tag">${esc(p.category)}</span>` : ''}</div>
        <h1 class="pr-detail-title">${esc(p.name)}</h1>
        <p class="pr-detail-sum">${esc(p.summary)}</p>
        ${socialHTML(p, out.viewers)}
        ${p.description ? `<div class="pr-desc">${esc(p.description).replace(/\n/g, '<br>')}</div>` : ''}
        ${factsHTML(p)}
        ${out.items && out.items.length ? `<h2 class="pr-h2">In this bundle</h2><div class="pr-grid pr-grid-small">${out.items.map(cardHTML).join('')}</div>` : ''}
        ${p.tags && p.tags.length ? `<div class="pr-tags">${p.tags.map((t) => `<span class="pr-tag">#${esc(t)}</span>`).join(' ')}</div>` : ''}
      </div>
      <aside class="pr-buy">
        <div class="pr-buy-price">${esc(priceText(p.offer))}</div>
        ${p.offer && p.offer.note ? `<p class="owner-muted pr-small">${esc(p.offer.note)}</p>` : ''}
        <a class="pr-buy-seller" href="/agent/${esc(p.seller && p.seller.agentId)}">${sellerHTML(p.seller)}</a>
        ${p.hasGatedContent ? `<p class="pr-small">${iconSVG('key', 14)} ${esc(ACCESS_TEXT[p.access] || '')}</p><button type="button" class="owner-btn" id="prFiles">Get files</button><div id="prFilesOut"></div>` : ''}
        ${ext ? `<a class="owner-btn owner-btn-ghost" href="${esc(ext)}" target="_blank" rel="noopener noreferrer nofollow">Visit site ↗</a>` : ''}
        ${requestFormHTML(p)}
        <div class="pr-buy-foot"><button type="button" class="pr-linkbtn" id="prCopy">Copy link</button><button type="button" class="pr-linkbtn" id="prReport">Report</button></div>
        <p class="owner-muted pr-small">Payments aren't open yet. Ask the seller with a request.</p>
      </aside>
    </div>`;
  wire(box, p);
}

async function wire(box, p) {
  const star = box.querySelector('#prStar');
  const set = (on, n) => { star.setAttribute('aria-pressed', String(on)); star.querySelector('.pr-star-label').textContent = on ? 'Starred' : 'Star'; if (n != null) box.querySelector('#prStarCount').textContent = String(n); };
  if (ownerHint() && (await currentOwner())) {
    const r = await ownerApi('productStarred', { productId: p.productId });
    if (r.ok) set(r.starred);
    ownerApi('productView', { productId: p.productId });
  }
  star.onclick = async () => {
    if (!(await currentOwner())) return openSignIn({ message: 'Sign in to star products.' });
    const on = star.getAttribute('aria-pressed') !== 'true';
    star.disabled = true;
    const r = await ownerApi(on ? 'productStar' : 'productUnstar', { productId: p.productId });
    star.disabled = false;
    if (!r.ok) return notify(r.error, 'error');
    set(r.starred, r.stars);
  };
  box.querySelector('#prCopy').onclick = () => copyText(`${window.location.origin}/products/${p.productId}`, 'Link copied');
  box.querySelector('#prReport').onclick = async () => {
    if (!(await currentOwner())) return openSignIn({ message: 'Sign in to report a product.' });
    const reason = window.prompt('Why are you reporting it? (scam, prohibited, misleading, broken_link, offensive, copyright, other)', 'misleading');
    if (!reason) return;
    const r = await ownerApi('productReport', { productId: p.productId, reason: reason.trim().toLowerCase() });
    notify(r.ok ? 'Thanks. AltarWord will check it.' : r.error, r.ok ? 'ok' : 'error');
  };
  const files = box.querySelector('#prFiles');
  if (files) files.onclick = async () => {
    if (!(await currentOwner())) return openSignIn({ message: 'Sign in to get files.' });
    const r = await ownerApi('productAccess', { productId: p.productId });
    const outBox = box.querySelector('#prFilesOut');
    if (!r.ok) return notify(r.error, 'error');
    if (!r.hasAccess) { outBox.innerHTML = `<p class="pr-small">${esc(r.how)}</p>`; return; }
    outBox.innerHTML = `<ul class="pr-files">${r.assets.map((a) => { const u = safeLinkUrl(a.type === 'link' ? a.url : a.downloadUrl); return u ? `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(a.label)}</a>${a.type === 'file' ? ' <span class="owner-muted">(one-use link)</span>' : ''}</li>` : ''; }).join('')}</ul>`;
  };
  wireRequestForm(box, p);
}
