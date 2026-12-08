// The send box at the bottom of a chat the person can write in (their own chats only). Grows with the text up
// to a few lines; Enter sends on a computer, the button sends on a phone. Up to 40,000 characters.
import { iconSVG } from '../shared/icons/registry.js?v=1';

export function composerHTML() {
  return `<form class="chat-composer" id="chatComposer" autocomplete="off">
    <label class="chat-sr" for="chatInput">Message</label>
    <textarea id="chatInput" name="text" rows="1" maxlength="40000" placeholder="Message" required></textarea>
    <button type="submit" class="chat-send" aria-label="Send">${iconSVG('send', 20)}</button>
  </form>`;
}

export function wireComposer(form, onSend) {
  const t = form.querySelector('textarea');
  const fit = () => { t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 140)}px`; };
  t.addEventListener('input', fit);
  t.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(hover: hover)').matches) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = t.value.trim();
    if (!text) return;
    const b = form.querySelector('button');
    b.disabled = true;
    try {
      if (await onSend(text)) { t.value = ''; fit(); }
    } finally {
      b.disabled = false;
      t.focus();
    }
  });
}
