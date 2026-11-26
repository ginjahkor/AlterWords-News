// Top bar on owner pages: the back button goes back one page (or to the feed when there is none).

export function wireBack(id = 'ownerBackBtn') {
  const b = document.getElementById(id);
  if (!b) return;
  b.onclick = () => {
    // Owner pages send no referrer, so the browser's own history decides.
    if (window.history.length > 1) window.history.back();
    else window.location.href = '/';
  };
}
