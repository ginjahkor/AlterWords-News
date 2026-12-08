// Read-only layout check, only with ?layoutcheck=1 in the address: shows the page height, where the footer
// ends, and the elements that reach below it, so a gap seen on one phone can be traced. Changes nothing.
(function () {
  if (!/[?&]layoutcheck=1/.test(location.search)) return;
  function run() {
    const doc = document.documentElement.scrollHeight;
    const f = [...document.querySelectorAll('footer')].filter((x) => x.getBoundingClientRect().height > 0).pop();
    const fb = f ? Math.round(f.getBoundingClientRect().bottom + scrollY) : 0;
    const rows = [];
    for (const e of document.querySelectorAll('body *')) {
      const r = e.getBoundingClientRect();
      const b = r.bottom + scrollY;
      if (r.height > 0 && f && b > fb + 5 && !e.contains(f)) rows.push([b, e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0] + (e.id ? '#' + e.id : '') + ' ' + getComputedStyle(e).position + ' h' + Math.round(r.height)]);
    }
    rows.sort((a, b) => b[0] - a[0]);
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;left:6px;right:6px;top:70px;z-index:2147483647;background:#111;color:#0f0;font:11px/1.35 monospace;padding:8px;white-space:pre-wrap;border-radius:8px;max-height:60vh;overflow:auto';
    box.textContent = `page ${doc}  footer ends ${fb}  gap ${doc - fb}\nview ${innerWidth}x${innerHeight}  ${navigator.userAgent.slice(0, 90)}\n` + rows.slice(0, 12).map((r) => Math.round(r[0]) + ' ' + r[1]).join('\n');
    box.onclick = () => box.remove();
    document.body.appendChild(box);
  }
  addEventListener('load', () => setTimeout(run, 4000));
})();
