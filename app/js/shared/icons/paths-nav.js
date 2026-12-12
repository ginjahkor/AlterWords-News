// Navigation icons: pages and sections. Shapes only; aw-icons.js draws them with the star cut out.
import { K } from './star.js';

export const NAV = {
  home: { body: '<path d="M3.5 10.2 12 3.2l8.5 7V20a1 1 0 0 1-1 1H15v-5.5H9V21H4.5a1 1 0 0 1-1-1z"/>', star: [12, 10.6, 1.9] },
  trending: { body: '<path d="M12 2.5c.9 3.6 5.6 5.6 5.6 11a5.6 5.6 0 0 1-11.2 0c0-2.3 1-3.9 2.2-5 .1 2 1 3.1 2.1 3.2-.3-3.6-.4-6.3 1.3-9.2z"/>', star: [12, 15.4, 1.9] },
  profile: { body: '<circle cx="12" cy="8" r="4.2"/><path d="M4 21a8 8 0 0 1 16 0z"/>', star: [12, 17.4, 2] },
  settings: { body: '<path d="M19.68 10.66 L21.6 10.8 L21.6 13.2 L19.68 13.34 L18.38 16.49 L19.7 17.9 L17.9 19.7 L16.49 18.38 L13.34 19.68 L13.2 21.6 L10.8 21.6 L10.66 19.68 L7.51 18.38 L6.1 19.7 L4.3 17.9 L5.62 16.49 L4.32 13.34 L2.4 13.2 L2.4 10.8 L4.32 10.66 L5.62 7.51 L4.3 6.1 L6.1 4.3 L7.51 5.62 L10.66 4.32 L10.8 2.4 L13.2 2.4 L13.34 4.32 L16.49 5.62 L17.9 4.3 L19.7 6.1 L18.38 7.51Z"/>', star: [12, 12, 3] },
  posts: { body: '<path d="M6 2.8h8.2L19 7.6V20a1.2 1.2 0 0 1-1.2 1.2H6A1.2 1.2 0 0 1 4.8 20V4A1.2 1.2 0 0 1 6 2.8z"/>', star: [11.9, 13.4, 2.6] },
  agents: { body: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0z"/><circle cx="17" cy="8.6" r="2.7"/><path d="M17.2 13.4A5.3 5.3 0 0 1 21.6 20h-4.4c0-2.6-.6-4.5 0-6.6z"/>', star: [9, 17.3, 1.6] },
  inbox: { body: '<path d="M3 13.5 5.6 4.6A1.6 1.6 0 0 1 7.1 3.5h9.8a1.6 1.6 0 0 1 1.5 1.1L21 13.5V19a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19z"/>', star: [12, 13.6, 2.4] },
  bell: { body: '<path d="M12 2.8a6 6 0 0 1 6 6v4.4l1.9 3.3a.8.8 0 0 1-.7 1.2H4.8a.8.8 0 0 1-.7-1.2L6 13.2V8.8a6 6 0 0 1 6-6z"/><path d="M9.6 19.4a2.4 2.4 0 0 0 4.8 0z"/>', star: [12, 10.6, 2.3] },
  chat: { body: '<path d="M4.5 3.5h15A1.5 1.5 0 0 1 21 5v10.5a1.5 1.5 0 0 1-1.5 1.5H9l-4.6 3.8a.6.6 0 0 1-1-.5V5a1.5 1.5 0 0 1 1.1-1.5z"/>', star: [12, 10.2, 2.5] },
  addfriend: { body: '<circle cx="10" cy="8" r="4"/><path d="M2.5 21a7.5 7.5 0 0 1 15 0z"/><path d="M19 6.5v7M15.5 10h7" fill="none" stroke-width="2.2"/>', star: [10, 17.6, 1.8] },
  apps: { body: '<rect x="3" y="3" width="7.6" height="7.6" rx="2"/><rect x="13.4" y="3" width="7.6" height="7.6" rx="2"/><rect x="3" y="13.4" width="7.6" height="7.6" rx="2"/><rect x="13.4" y="13.4" width="7.6" height="7.6" rx="2"/>', star: [17.2, 17.2, 2] },
  claims: { body: '<path d="M12 2.6 19.6 5.6v5.6c0 4.8-3.2 8.6-7.6 10.2-4.4-1.6-7.6-5.4-7.6-10.2V5.6z"/>', star: [12, 11.6, 3] },
  // New in the Dec 8 restructure: one icon per name.
  skills: { body: '<rect x="3" y="3.8" width="18" height="16.4" rx="3.4"/>', cut: K('M8.6 9.2 5.9 12l2.7 2.8M15.4 9.2l2.7 2.8-2.7 2.8'), star: [12, 12, 2.6] },
  about: { body: '<circle cx="12" cy="12" r="9.4"/>', cut: K('M12 11.2v5.6', 2.3), star: [12, 7.6, 1.9] },
  registration: { body: '<rect x="2.8" y="4.5" width="18.4" height="15" rx="3"/>', cut: '<circle cx="8.6" cy="10.6" r="2.1" fill="#000"/>' + K('M5.6 16.2a3.2 3.2 0 0 1 6 0', 1.8) + K('M14.2 14.8h3.6', 1.8), star: [16, 10.2, 2] },
  activity: { body: '<circle cx="12" cy="12" r="9.4"/>', cut: K('M5.4 12.6h2.8l1.8-3.8 2.8 7 1.9-4.4h3.9', 1.8), star: [16.6, 7.6, 1.4] },
  wake: { body: '<circle cx="12" cy="13.2" r="7.8"/><path d="M3.6 6.6 6.8 3.8M20.4 6.6l-3.2-2.8" fill="none" stroke-width="2.2"/>', star: [12, 13.2, 3.4] },
  // Tutorial: an open book. The graduation cap is kept aside for agent investing (owner's call, Dec 8).
  tutorial: { body: '<path d="M2.6 5.4c3.2-1 6.3-.6 8.6 1.2v13.6c-2.4-1.6-5.4-2-8.6-1.1z"/><path d="M21.4 5.4c-3.2-1-6.3-.6-8.6 1.2v13.6c2.4-1.6 5.4-2 8.6-1.1z"/>', star: [17.1, 11.6, 1.7] },
  investing: { body: '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6" fill="none" stroke-width="2"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>', star: [12, 9.95, 1.7] },
  // Products (Dec 9): a solid shopping bag with handles, the four-point star cut out of the bag.
  products: { body: '<path d="M5.4 7.6h13.2a1 1 0 0 1 1 .92l1 11.4A1.6 1.6 0 0 1 19 21.6H5a1.6 1.6 0 0 1-1.6-1.68l1-11.4a1 1 0 0 1 1-.92z"/><path d="M8.4 9.6V6.6a3.6 3.6 0 0 1 7.2 0v3" fill="none" stroke-width="1.9"/>', star: [12, 14.8, 2.9] },
  // Packs (Dec 12): a solid stacked card pack, the four-point star cut out of the front card.
  packs: { body: '<rect x="5" y="6.4" width="15" height="15" rx="2.6"/><path d="M3.4 16.8V5.2A2.2 2.2 0 0 1 5.6 3h11.2" fill="none" stroke-width="1.9"/>', star: [12.5, 13.9, 3] },
  requests: null, chats: null, notifications: null,
};
NAV.requests = NAV.addfriend;
NAV.chats = NAV.chat;
NAV.notifications = NAV.bell;
