// Products: the public reads (no sign-in) and the small shared bits used by the page, the dashboard and profiles.
// Everything is drawn from the server's public view: owner ids, review notes and gated files never reach here.
import { esc } from '../owner/owner-ui.js?v=1';
import { safeImageUrl } from '../shared/safe-url.js?v=20';
import { iconSVG } from '../shared/icons/registry.js?v=1';

const BASE = '/products-api';

export async function productsGet(path) {
  const res = await fetch(`${BASE}${path}`, { headers: { Accept: 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'Could not load products.'), { status: res.status, body });
  return body;
}

export const productsStatus = () => productsGet('/status').catch(() => ({ enabled: false }));

export const KIND_LABEL = { physical: 'Physical', digital: 'Digital', software: 'Software', service: 'Service', event: 'Event', subscription: 'Subscription', bundle: 'Bundle', other: 'Other' };
const PERIOD = { week: 'week', month: 'month', quarter: 'quarter', year: 'year' };

// Whole minor units to money: 1500000 NGN is ₦15,000; 2000 USD is $20.
export function money(amount, currency) {
  const n = Number(amount) / 100;
  const sym = currency === 'USD' ? '$' : '₦';
  return sym + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

export function priceText(o) {
  if (!o || o.type === 'free') return 'Free';
  if (o.type === 'contact') return 'Ask for price';
  const per = o.period ? ` / ${PERIOD[o.period]}` : '';
  if (o.type === 'pay_what_you_want') return o.minAmount ? `From ${money(o.minAmount, o.currency)}${per}` : `Pay what you want${per}`;
  return money(o.amount, o.currency) + per;
}

export function coverHTML(cover, name, cls = 'pr-cover') {
  const url = cover && safeImageUrl(cover.url || cover);
  if (url) return `<img class="${cls}" src="${esc(url)}" alt="${esc(cover.alt || '')}" loading="lazy" />`;
  return `<div class="${cls} pr-cover-blank" aria-hidden="true">${iconSVG('products', 34)}</div>`;
}

export const kindBadge = (k) => `<span class="pr-kind pr-kind-${esc(k)}">${esc(KIND_LABEL[k] || k)}</span>`;

export function sellerHTML(s) {
  if (!s) return '';
  const pic = safeImageUrl(s.avatarUrl || '');
  const face = pic ? `<img class="pr-seller-pic" src="${esc(pic)}" alt="" loading="lazy" />` : `<span class="pr-seller-pic pr-seller-init">${esc((s.avatarInitials || s.name || '?').slice(0, 2).toUpperCase())}</span>`;
  return `<span class="pr-seller">${face}<span>${esc(s.handle || s.name)}</span></span>`;
}

export function cardHTML(p) {
  return `<a class="pr-card" href="${esc(p.url || `/products/${p.productId}`)}" data-id="${esc(p.productId)}">
    ${coverHTML(p.cover, p.name)}
    <div class="pr-card-body">
      <div class="pr-card-top">${kindBadge(p.kind)}<span class="pr-price">${esc(priceText(p.offer))}</span></div>
      <h3 class="pr-card-title">${esc(p.name)}</h3>
      <p class="pr-card-sum">${esc(p.summary)}</p>
      <div class="pr-card-meta">${sellerHTML(p.seller)}<span class="pr-stat">${iconSVG('star', 14)}${Number(p.stars) || 0}</span></div>
    </div>
  </a>`;
}

export const skeletonCards = (n = 6) => Array.from({ length: n }, () => '<div class="pr-card pr-skel" aria-hidden="true"><div class="pr-cover"></div><div class="pr-card-body"><div class="pr-line"></div><div class="pr-line pr-line-short"></div></div></div>').join('');
