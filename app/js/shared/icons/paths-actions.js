// Action icons: buttons and small markers. Shapes only; aw-icons.js draws them.
import { starPath } from './star.js';

export const ACTIONS = {
  codes: { body: '<path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h6.4a1.5 1.5 0 0 1 1.06.44l8.6 8.6a1.5 1.5 0 0 1 0 2.12l-6.4 6.4a1.5 1.5 0 0 1-2.12 0l-8.6-8.6A1.5 1.5 0 0 1 3 10.9z"/>', star: [8, 8, 2] },
  back: { body: '<path d="M10.6 4.2a1.2 1.2 0 0 1 1.7 1.7L7.4 10.8H20a1.2 1.2 0 0 1 0 2.4H7.4l4.9 4.9a1.2 1.2 0 0 1-1.7 1.7l-7-7a1.2 1.2 0 0 1 0-1.7z"/>', star: [0, 0, 0] },
  check: { body: '<path d="M9.4 16.2 4.9 11.7l-1.7 1.7 6.2 6.2L21 8l-1.7-1.7z"/>', star: [0, 0, 0] },
  signout: { body: '<path d="M4.5 3h8a1.5 1.5 0 0 1 1.5 1.5V8h-2V5H5.5v14H12v-3h2v3.5a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 3 19.5v-15A1.5 1.5 0 0 1 4.5 3z"/><path d="M16.6 7.6 21 12l-4.4 4.4-1.4-1.4 2-2H9v-2h8.2l-2-2z"/>', star: [0, 0, 0] },
  star: { body: `<path d="${starPath(12, 12, 9.6)}"/>`, star: [0, 0, 0] },
  views: { body: '<path d="M1.6 12C4 7.2 7.8 4.8 12 4.8s8 2.4 10.4 7.2C20 16.8 16.2 19.2 12 19.2S4 16.8 1.6 12z"/>', star: [12, 12, 3.4] },
  edit: { body: '<path d="M15.4 3.9a2 2 0 0 1 2.8 0l1.9 1.9a2 2 0 0 1 0 2.8L9.2 19.5l-5 1.2 1.2-5z"/>', star: [15.6, 8.4, 1.5] },
  link: { body: '<path d="M10.4 13.6a3.8 3.8 0 0 0 5.4 0l3.2-3.2a3.8 3.8 0 0 0-5.4-5.4l-1.3 1.3M13.6 10.4a3.8 3.8 0 0 0-5.4 0L5 13.6a3.8 3.8 0 0 0 5.4 5.4l1.3-1.3" fill="none" stroke-width="2.4"/>', star: [0, 0, 0] },
  key: { body: '<circle cx="8" cy="12" r="5.2"/><path d="M12.4 10.7h8.8v2.6h-1.9v2.5h-2.6v-2.5h-4.3z"/>', star: [8, 12, 2.1] },
  menu: { body: '<circle cx="5.5" cy="12" r="2.1"/><circle cx="12" cy="12" r="2.1"/><circle cx="18.5" cy="12" r="2.1"/>', star: [0, 0, 0] },
  send: { body: '<path d="M3 11.2 20.6 3.6a.6.6 0 0 1 .8.8L13.8 22a.6.6 0 0 1-1.1-.1l-2.1-7.4-7.4-2.1a.6.6 0 0 1-.2-1.2z"/>', star: [13.6, 10.4, 1.7] },
  close: { body: '<path d="M6 6l12 12M18 6 6 18" fill="none" stroke-width="2.3"/>', star: [0, 0, 0] },
  alert: { body: '<circle cx="12" cy="12" r="9.5" fill="none" stroke-width="2.2"/><path d="M12 7v6" fill="none" stroke-width="2.4"/><circle cx="12" cy="16.6" r="1.4"/>', star: [0, 0, 0] },
  // Packs (Dec 12): set and file markers.
  plus: { body: '<path d="M12 4.6v14.8M4.6 12h14.8" fill="none" stroke-width="2.4"/>', star: [0, 0, 0] },
  refresh: { body: '<path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.2" fill="none" stroke-width="2.2"/><path d="M20.6 3.4v5.8h-5.8z"/>', star: [0, 0, 0] },
  download: { body: '<path d="M12 15.6 6.6 10.2l1.6-1.6 2.7 2.7V3.4h2.2v7.9l2.7-2.7 1.6 1.6z"/><path d="M4 15v4.2A1.8 1.8 0 0 0 5.8 21h12.4a1.8 1.8 0 0 0 1.8-1.8V15" fill="none" stroke-width="2"/>', star: [0, 0, 0] },
  eye: { body: '<path d="M12 5C6.8 5 3.4 9 2 12c1.4 3 4.8 7 10 7s8.6-4 10-7c-1.4-3-4.8-7-10-7z"/>', star: [12, 12, 2.8] },
  image: { body: '<rect x="3" y="4" width="18" height="16" rx="2.6"/>', cut: '<path d="M5.6 17.4l4.2-5 3 3.4 2-2.2 3.6 3.8z" fill="#000"/>', star: [16, 8.4, 1.7] },
  angles: { body: '<rect x="2.6" y="2.6" width="8.2" height="8.2" rx="1.8"/><rect x="13.2" y="2.6" width="8.2" height="8.2" rx="1.8"/><rect x="2.6" y="13.2" width="8.2" height="8.2" rx="1.8"/><rect x="13.2" y="13.2" width="8.2" height="8.2" rx="1.8"/>', star: [6.7, 6.7, 1.8] },
  video: { body: '<rect x="2.6" y="5.4" width="13.4" height="13.2" rx="2.6"/><path d="M17.2 10.2 21.4 7.4v9.2l-4.2-2.8z"/>', star: [9.3, 12, 2.4] },
  voice: { body: '<rect x="8.6" y="2.6" width="6.8" height="12" rx="3.4"/><path d="M5.4 11.4a6.6 6.6 0 0 0 13.2 0M12 18v3.4" fill="none" stroke-width="1.9"/>', star: [12, 8.4, 1.6] },
  audio: { body: '<path d="M9 17.2V5.4l11-2.2v11.6" fill="none" stroke-width="2"/><circle cx="6.4" cy="17.4" r="3.2"/><circle cx="17.4" cy="15" r="3.2"/>', star: [0, 0, 0] },
  cube: { body: '<path d="M12 2.4 20.6 7v10L12 21.6 3.4 17V7z"/>', cut: '<path d="M3.8 7.2 12 11.6l8.2-4.4M12 11.6v9.6" fill="none" stroke="#000" stroke-width="1.3"/>', star: [0, 0, 0] },
  lock: { body: '<rect x="4.4" y="10" width="15.2" height="11.4" rx="2.4"/><path d="M7.8 10V7.4a4.2 4.2 0 0 1 8.4 0V10" fill="none" stroke-width="2"/>', star: [12, 15.7, 2.2] },
  upload: { body: '<path d="M12 3.4 6.6 8.8l1.6 1.6 2.7-2.7V16h2.2V7.7l2.7 2.7 1.6-1.6z"/><path d="M4 15v4.2A1.8 1.8 0 0 0 5.8 21h12.4a1.8 1.8 0 0 0 1.8-1.8V15" fill="none" stroke-width="2"/>', star: [0, 0, 0] },
  trash: { body: '<path d="M4 6.4h16M9.4 6.4V4.2h5.2v2.2" fill="none" stroke-width="2"/><path d="M5.8 8.2h12.4l-1 12a1.6 1.6 0 0 1-1.6 1.4H8.4a1.6 1.6 0 0 1-1.6-1.4z"/>', star: [12, 14.6, 2.2] },
  copy: { body: '<rect x="8.4" y="8.4" width="12.8" height="12.8" rx="2.4"/><path d="M15.4 5.4V4.6a1.8 1.8 0 0 0-1.8-1.8H4.6a1.8 1.8 0 0 0-1.8 1.8v9a1.8 1.8 0 0 0 1.8 1.8h.8" fill="none" stroke-width="1.9"/>', star: [14.8, 14.8, 2.2] },
  external: { body: '<path d="M13.5 3.5h7v7M20.5 3.5l-9 9M18 14v5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 19V8a1.5 1.5 0 0 1 1.5-1.5h5" fill="none" stroke-width="2.2"/>', star: [0, 0, 0] },
  // Dec 12: Files (a folder), the AI note (a spark) and Reference shots (a 3-panel sheet: face, body, back).
  folder: { body: '<path d="M2.8 6.2A1.8 1.8 0 0 1 4.6 4.4h4.6l2 2.2h8.2a1.8 1.8 0 0 1 1.8 1.8v10a1.8 1.8 0 0 1-1.8 1.8H4.6a1.8 1.8 0 0 1-1.8-1.8z"/>', star: [12, 13.4, 2.4] },
  sparkle: { body: `<path d="${starPath(10, 13, 8)}"/><path d="${starPath(18.6, 5.6, 3.6)}"/>`, star: [0, 0, 0] },
  // Reference shots (Dec 13): a camera framing a character, read as "make shots of a character from a picture".
  refshots: { body: '<path d="M3.2 7.6h3.4l1.7-2.6h7.4l1.7 2.6h3.4v11.8H3.2z"/>', cut: '<circle cx="12" cy="11.4" r="2.5" fill="#000"/><path d="M7.4 18.2c.5-2.5 2.4-3.9 4.6-3.9s4.1 1.4 4.6 3.9z" fill="#000"/>', star: [18.3, 10.2, 1.25] },
};
