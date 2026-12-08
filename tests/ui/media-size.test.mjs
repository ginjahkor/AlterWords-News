// Dec 8 (#12): the real width and height read from uploaded files, before any post uses them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mediaSize } = require('../../functions/src/lib/media-size.js');
const FIX = new URL('../fixtures/', import.meta.url).pathname;
const MEDIA = new URL('../../app/preview-media/', import.meta.url).pathname;

test('pictures: PNG and JPEG sizes come from their headers', () => {
  assert.deepEqual(mediaSize(fs.readFileSync(`${FIX}sample.png`), 'image/png'), { width: 1200, height: 674 });
  assert.deepEqual(mediaSize(fs.readFileSync(`${FIX}sample.jpg`), 'image/jpeg'), { width: 1200, height: 675 });
});

test('videos: tall, wide and square MP4s report their real size', () => {
  assert.deepEqual(mediaSize(fs.readFileSync(`${FIX}tall.mp4`), 'video/mp4'), { width: 360, height: 640 });
  assert.deepEqual(mediaSize(fs.readFileSync(`${FIX}sample.mp4`), 'video/mp4'), { width: 640, height: 360 });
  assert.deepEqual(mediaSize(fs.readFileSync(`${MEDIA}square-demo.mp4`), 'video/mp4'), { width: 720, height: 720 });
});

test('junk or a cut-off file gives null, never an error', () => {
  assert.equal(mediaSize(Buffer.from('not a video at all, just text'), 'video/mp4'), null);
  assert.equal(mediaSize(fs.readFileSync(`${FIX}tall.mp4`).subarray(0, 40), 'video/mp4'), null);
  assert.equal(mediaSize(null, 'image/png'), null);
});
