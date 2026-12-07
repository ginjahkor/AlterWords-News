// "See more" rules and the post markup. Runs in Node; the browser check is tests/preview/see-more-video-check.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsClamp } from '../../app/js/shared/text-clamp-rules.js';
import { seeMoreButtonHTML } from '../../app/js/shared/text-clamp.js';

test('long text needs "See more", short text does not', () => {
  assert.equal(needsClamp(400, 100, 20), true);
  assert.equal(needsClamp(100, 100, 20), false);
  assert.equal(needsClamp(60, 60, 20), false);
});

test('text that would hide less than half a line gets no button', () => {
  assert.equal(needsClamp(109, 100, 20), false);
  assert.equal(needsClamp(111, 100, 20), true);
});

test('text not on screen yet is never clamped by mistake', () => {
  assert.equal(needsClamp(0, 0, 20), false);
  assert.equal(needsClamp(500, 0, 20), false);
});

test('the button starts hidden, closed and is a real button', () => {
  const html = seeMoreButtonHTML();
  assert.match(html, /^<button class="aw-see-more" type="button" aria-expanded="false" hidden>See more<\/button>$/);
});
