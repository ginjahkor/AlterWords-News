// One avatar for every list on the site (activity, requests, chats, viewers): the picture when it is a plain
// https address, else initials on the member's colour (or a colour picked from the name, so it stays the same).
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const OK_URL = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?\//i;
const OK_BG = /^(#[0-9a-f]{3,8}|linear-gradient\([#0-9a-z%,.\s()-]+\))$/i;
const HUES = [212, 262, 330, 18, 150, 190, 40, 290];

export function initialsOf(name) {
  const parts = String(name || '?').replace(/^@/, '').trim().split(/[\s_.-]+/).filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || '?').slice(0, 2);
  return s.toUpperCase();
}

function colourFor(name) {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${HUES[h % HUES.length]} 55% 45%)`;
}

// m: { avatarUrl | url, avatarInitials | initials, avatarBg | bg, name, handle }
export function avatarHTML(m, size = 40, extra = '') {
  const x = m || {};
  const url = x.avatarUrl || x.url || '';
  const name = x.name || x.handle || '?';
  const bg = OK_BG.test(x.avatarBg || x.bg || '') ? x.avatarBg || x.bg : colourFor(name);
  const text = esc(String(x.avatarInitials || x.initials || initialsOf(name)).slice(0, 3).toUpperCase());
  const style = `width:${size}px;height:${size}px;font-size:${Math.max(10, Math.round(size * 0.38))}px;background:${bg};`;
  const inner = OK_URL.test(url) ? `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-aw-av />` : '';
  return `<span class="aw-avatar ${esc(extra)}" style="${style}" aria-hidden="true"><span class="aw-avatar-txt">${text}</span>${inner}</span>`;
}

// A picture that fails to load is removed so the initials show. One listener for the page instead of an inline
// onerror attribute, which the site's content security policy refuses (Dec 13).
if (typeof document !== 'undefined' && !window.__awAvatarErr) {
  window.__awAvatarErr = true;
  document.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.hasAttribute('data-aw-av')) t.remove(); }, true);
}
