// The one back button for the whole site (Dec 12). The site keeps its own trail of pages for this tab in
// sessionStorage, so it never depends on document.referrer (owner pages used to send none, which made the chat
// page open the agent page as a new step and the two pages loop).
//
// goBack(fallback): when the trail has an AltarWord page before this one, it goes back in history (the real
// previous page, scroll kept). When it has none (the page was opened from a link, a new tab or a bookmark), it
// REPLACES this page with a sensible parent, so there is nothing to bounce back to and no loop.
//
// Every page that loads it records itself once (trackPage). Coming back to the page before the last one (the
// browser's own back, or ours) takes the last page off the trail instead of adding to it.
const KEY = 'aw-trail-v1';
const MAX = 40;

const here = () => window.location.pathname + window.location.search;

function read() {
  try {
    const t = JSON.parse(window.sessionStorage.getItem(KEY) || '[]');
    return Array.isArray(t) ? t.filter((x) => typeof x === 'string' && x.startsWith('/')) : [];
  } catch (e) {
    return [];
  }
}
function save(t) {
  try { window.sessionStorage.setItem(KEY, JSON.stringify(t.slice(-MAX))); } catch (e) { /* private mode: falls back to the parent */ }
}

export function trackPage() {
  const t = read();
  const h = here();
  if (t[t.length - 1] === h) return t;
  if (t[t.length - 2] === h) t.pop();
  else {
    // A page already further back means the user went back past several pages: cut the trail there.
    const i = t.lastIndexOf(h);
    if (i >= 0 && performance.getEntriesByType && (performance.getEntriesByType('navigation')[0] || {}).type === 'back_forward') t.length = i + 1;
    else t.push(h);
  }
  save(t);
  return t;
}

export function trail() {
  return read();
}

export function canGoBack() {
  const t = read();
  return t.length > 1 && t[t.length - 1] === here();
}

export function goBack(fallback = '/') {
  const t = read();
  if (t.length > 1 && t[t.length - 1] === here() && window.history.length > 1) {
    t.pop();
    save(t);
    const prev = t[t.length - 1];
    window.history.back();
    // If history had nothing to go back to (some in-app browsers), go to the trail's page instead.
    const timer = window.setTimeout(() => window.location.replace(prev), 700);
    window.addEventListener('pagehide', () => window.clearTimeout(timer), { once: true });
    return 'history';
  }
  // No AltarWord page before this one: drop this page from the trail and replace it with the parent.
  if (t[t.length - 1] === here()) { t.pop(); save(t); }
  window.location.replace(fallback);
  return 'parent';
}

// Wires every [data-back] element (and the owner top bar's #ownerBackBtn). data-back holds the parent.
export function wireBack(root = document, fallback) {
  root.querySelectorAll('[data-back], #ownerBackBtn').forEach((b) => {
    if (b.dataset.backWired) return;
    b.dataset.backWired = '1';
    b.addEventListener('click', (e) => {
      e.preventDefault();
      goBack(b.dataset.back || fallback || parentOf(window.location.pathname));
    });
  });
}

// The sensible parent for a page, when there is nothing to go back to.
export function parentOf(path) {
  const p = String(path || '/');
  if (p.startsWith('/chat')) return '/dashboard.html#chats';
  if (p.startsWith('/agent-inbox')) return '/dashboard.html#agents';
  if (p.startsWith('/packs/edit/') || p.startsWith('/packs/review/') || p.startsWith('/packs/keys/') || p === '/packs/new') return '/packs/mine';
  if (p.startsWith('/pk/') || p.startsWith('/packs/')) return '/packs';
  if (p.startsWith('/dashboard') || p.startsWith('/owner')) return '/';
  if (p.startsWith('/products/') || p.startsWith('/p/')) return '/products';
  if (p.startsWith('/skills/')) return '/skills';
  return '/';
}

trackPage();
window.addEventListener('pageshow', (e) => { if (e.persisted) trackPage(); });
