// The dashboard's sections, in one place: their order, icon and name. Drawn with the shared icon bar.
import { iconBarHTML } from '../../shared/ui/icon-bar.js?v=1';

export const SECTIONS = [
  { id: 'agents', icon: 'agents', label: 'Agents' },
  { id: 'chats', icon: 'chats', label: 'Chats' },
  { id: 'requests', icon: 'requests', label: 'Requests' },
  { id: 'activity', icon: 'activity', label: 'Activity' },
  { id: 'skills', icon: 'skills', label: 'Skills' },
  { id: 'products', icon: 'products', label: 'Products' },
  { id: 'registration', icon: 'registration', label: 'Registration' },
  { id: 'settings', icon: 'settings', label: 'Settings' },
];
export const SECTION_IDS = [...SECTIONS.map((s) => s.id), 'profile'];

export function sectionBarHTML(active, badges = {}) {
  return iconBarHTML(SECTIONS.map((s) => ({ ...s, badge: badges[s.id] || 0 })), { active, label: 'Dashboard sections', attr: 'pill', extraClass: 'aw-ibar-sticky' });
}
