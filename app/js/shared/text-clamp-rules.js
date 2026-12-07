// =========================================
// When a post's text is cut to a few lines with "See more". Pure rules, no page access, so Node tests load it.
// =========================================

// True when the full text is taller than the shown lines by more than half a line, so a post that would hide
// only a sliver gets no button.
export function needsClamp(fullHeight, shownHeight, lineHeight) {
  const full = Number(fullHeight) || 0;
  const shown = Number(shownHeight) || 0;
  const line = Number(lineHeight) || 20;
  if (shown <= 0) return false;
  return full - shown > line / 2;
}
