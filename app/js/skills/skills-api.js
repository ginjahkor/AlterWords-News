// Agent Skills: the public reads (no sign-in) and small shared bits for the page, the dashboard and profiles.
// Everything is drawn from the server's public view: no run steps, tests or file contents ever reach a page.

import { esc } from '../owner/owner-ui.js?v=1';
import { safeImageUrl } from '../shared/safe-url.js?v=20';

const BASE = '/skills-api';

export async function skillsGet(path) {
  const res = await fetch(`${BASE}${path}`, { headers: { Accept: 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'Could not load skills.'), { status: res.status, body });
  return body;
}

export const skillsStatus = () => skillsGet('/status').catch(() => ({ enabled: false }));
export const skillUrl = (name) => `${window.location.origin}/skills/${encodeURIComponent(name)}`;

// The trust badge. Never the word "untrusted" (the user's decision).
export function trustBadge(label, trust) {
  const kind = trust === 'tested' ? 'tested' : /Reviewed/.test(label || '') ? 'reviewed' : trust === 'flagged' ? 'flagged' : 'new';
  return `<span class="sk-badge sk-badge-${kind}">${esc(label || 'Untested')}</span>`;
}

export const licenseBadge = () => '<span class="sk-badge sk-badge-license">Licensed by AlterWords</span>';

export function coverHTML(cover, title) {
  const url = cover && safeImageUrl(cover.url || cover);
  if (url) return `<img class="sk-cover" src="${esc(url)}" alt="" loading="lazy" />`;
  const letter = esc((String(title || '').replace(/^\[[^\]]*\]\s*/, '').match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase());
  return `<div class="sk-cover sk-cover-blank" aria-hidden="true">${letter}</div>`;
}

export function cardHTML(s) {
  const tags = (s.tags || []).slice(0, 3).map((t) => `<span class="sk-tag">${esc(t)}</span>`).join('');
  const by = s.publisher ? `by ${esc(s.publisher.name)}` : '';
  return `<a class="sk-card" href="/skills/${esc(s.name)}" data-skill="${esc(s.name)}">
    ${coverHTML(s.cover, s.title)}
    <div class="sk-card-body">
      <h3 class="sk-card-title">${esc(s.title)}</h3>
      <p class="sk-card-sum">${esc(s.summary)}</p>
      <div class="sk-card-tags">${tags}</div>
      <div class="sk-card-meta">${trustBadge(s.trustLabel, s.trust)}<span>v${esc(s.version)}</span><span>${by}</span></div>
    </div>
  </a>`;
}

export function skeletonCards(n = 6) {
  return Array.from({ length: n }, () => '<div class="sk-card sk-skel" aria-hidden="true"><div class="sk-cover"></div><div class="sk-card-body"><div class="sk-line"></div><div class="sk-line sk-line-short"></div></div></div>').join('');
}

export function fileSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
