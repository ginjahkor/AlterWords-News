// The one close button: a real X (two crossing lines), 40px to tap, labelled for screen readers.
import { iconSVG } from '../icons/registry.js?v=1';

export function closeButtonHTML({ id = '', label = 'Close', cls = '' } = {}) {
  return `<button type="button" class="aw-close ${cls}" ${id ? `id="${id}"` : ''} aria-label="${label}">${iconSVG('close', 18)}</button>`;
}
