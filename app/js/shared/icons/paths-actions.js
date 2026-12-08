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
  external: { body: '<path d="M13.5 3.5h7v7M20.5 3.5l-9 9M18 14v5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 19V8a1.5 1.5 0 0 1 1.5-1.5h5" fill="none" stroke-width="2.2"/>', star: [0, 0, 0] },
};
