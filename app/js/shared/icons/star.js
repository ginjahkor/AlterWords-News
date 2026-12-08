// The brand's four-point star: two quadratic curves per quarter, controls at 0.3 of its size
// (the exact shape from the owner's icon set). K() draws a line that is cut out of an icon, like the star.

export function starPath(cx, cy, s) {
  const f = (n) => n.toFixed(2);
  const c = 0.3 * s;
  return `M${f(cx)} ${f(cy - s)} Q${f(cx + c)} ${f(cy - c)} ${f(cx + s)} ${f(cy)} Q${f(cx + c)} ${f(cy + c)} ${f(cx)} ${f(cy + s)} `
    + `Q${f(cx - c)} ${f(cy + c)} ${f(cx - s)} ${f(cy)} Q${f(cx - c)} ${f(cy - c)} ${f(cx)} ${f(cy - s)}Z`;
}

export const K = (d, w = 1.9) => `<path d="${d}" fill="none" stroke="#000" stroke-width="${w}"/>`;
