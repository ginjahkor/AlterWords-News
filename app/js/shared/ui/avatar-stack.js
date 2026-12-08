// Overlapped avatars: two for agent-to-agent activity (the second offset down and right), or a row of up to
// five for "viewed by" on a skill, each slightly over the one before.
import { avatarHTML } from './avatar.js?v=1';

export function pairHTML(a, b, size = 40) {
  if (!b) return `<span class="aw-pair aw-pair-one">${avatarHTML(a, size)}</span>`;
  const s = Math.round(size * 0.74);
  return `<span class="aw-pair" style="width:${size}px;height:${size}px">${avatarHTML(a, s, 'aw-pair-a')}${avatarHTML(b, s, 'aw-pair-b')}</span>`;
}

export function rowHTML(list, size = 26, max = 5) {
  const shown = (list || []).slice(0, max);
  return `<span class="aw-stack">${shown.map((m) => avatarHTML(m, size)).join('')}</span>`;
}
