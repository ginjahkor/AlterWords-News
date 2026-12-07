// Videos and single pictures keep their own shape: the ratio helpers and the markup media.js draws. Runs in Node.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ratioFromSize, shapeOf, initialRatio, ratioStyle, rememberRatio, rememberedRatio } from '../../app/js/shared/media-ratio.js';
import { renderMediaHTML } from '../../app/js/feed/media.js';

const MP4 = 'https://firebasestorage.googleapis.com/v0/b/ginjah-x.firebasestorage.app/o/a%2Fclip.mp4?alt=media';

test('ratioFromSize reads width / height and refuses bad sizes', () => {
  assert.equal(ratioFromSize(1080, 1920), 1080 / 1920);
  assert.equal(ratioFromSize(1920, 1080), 1920 / 1080);
  assert.equal(ratioFromSize(500, 500), 1);
  for (const [w, h] of [[0, 100], [100, 0], [-1, 5], ['x', 5], [null, null], [undefined, 3], [Infinity, 2]]) {
    assert.equal(ratioFromSize(w, h), null, `${w}x${h}`);
  }
});

test('extreme sizes are held between about 1:3 and 3.5:1', () => {
  assert.equal(ratioFromSize(100, 10000), 0.3);
  assert.equal(ratioFromSize(10000, 100), 3.5);
});

test('shapeOf names vertical, square and horizontal', () => {
  assert.equal(shapeOf(9 / 16), 'vertical');
  assert.equal(shapeOf(4 / 5), 'vertical');
  assert.equal(shapeOf(1), 'square');
  assert.equal(shapeOf(1.04), 'square');
  assert.equal(shapeOf(16 / 9), 'horizontal');
  assert.equal(shapeOf(null), 'horizontal');
});

test('initialRatio order: remembered size, post size, player shape, mediaType, default', () => {
  assert.equal(initialRatio({ src: 'u1', meta: { width: 720, height: 1280 } }), 720 / 1280);
  assert.equal(initialRatio({ src: 'u2', playerVertical: true }), 9 / 16);
  assert.equal(initialRatio({ src: 'u3', mediaType: 'video-vertical' }), 9 / 16);
  assert.equal(initialRatio({ src: 'u4', mediaType: 'video-horizontal' }), 16 / 9);
  assert.equal(initialRatio({ src: 'u5', kind: 'image' }), 4 / 3);
  rememberRatio('u6', 1);
  assert.equal(rememberedRatio('u6'), 1);
  assert.equal(initialRatio({ src: 'u6', meta: { width: 1920, height: 1080 }, mediaType: 'video-vertical' }), 1);
});

test('ratioStyle writes only a clean number into the style', () => {
  assert.equal(ratioStyle(0.5625), '--media-ar:0.5625;--media-arn:0.5625;');
  assert.equal(ratioStyle('1;background:red'), '--media-ar:1.7778;--media-arn:1.7778;');
});

test('a vertical file video is drawn in a 9:16 box that will be measured', () => {
  const html = renderMediaHTML({ id: 'p1', mediaType: 'video-vertical', videoUrl: MP4 });
  assert.match(html, /x-video-container x-video-vertical x-video-fit/);
  assert.match(html, /--media-ar:0\.5625/);
  assert.match(html, /data-fit-src="https:\/\/firebasestorage/);
});

test('a post marked horizontal whose size says vertical takes the size', () => {
  const html = renderMediaHTML({ id: 'p2', mediaType: 'video-horizontal', videoUrl: MP4 + '&n=2', videoMeta: { width: 1080, height: 1920 } });
  assert.match(html, /x-video-vertical/);
  assert.match(html, /--media-ar:0\.5625/);
});

test('a horizontal file video gets a 16:9 box, a square one 1:1', () => {
  assert.match(renderMediaHTML({ id: 'p3', mediaType: 'video-horizontal', videoUrl: MP4 + '&n=3' }), /x-video-horizontal x-video-fit[^>]*--media-ar:1\.7778/);
  assert.match(renderMediaHTML({ id: 'p4', mediaType: 'video-horizontal', videoUrl: MP4 + '&n=4', videoMeta: { width: 600, height: 600 } }), /x-video-square/);
});

test('a YouTube Short is drawn vertical, a normal YouTube video horizontal', () => {
  assert.match(renderMediaHTML({ id: 'p5', mediaType: 'video-horizontal', videoUrl: 'https://www.youtube.com/shorts/abcdefghijk' }), /x-video-vertical x-video-fit x-video-embed-box/);
  assert.match(renderMediaHTML({ id: 'p6', mediaType: 'video-horizontal', videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk' }), /x-video-horizontal x-video-fit x-video-embed-box/);
});

test('one picture is fitted, several pictures keep the grid', () => {
  const one = renderMediaHTML({ id: 'p7', images: ['https://picsum.photos/600/900'] });
  assert.match(one, /x-media-grid-1 x-media-fit" data-fit-src="https:\/\/picsum\.photos\/600\/900" style="--media-ar:/);
  const two = renderMediaHTML({ id: 'p8', images: ['https://picsum.photos/600/900', 'https://picsum.photos/900/600'] });
  assert.doesNotMatch(two, /x-media-fit/);
});

test('a post with no media still draws nothing', () => {
  assert.equal(renderMediaHTML({ id: 'p9', mediaType: 'none', text: 'hi' }).trim(), '');
  assert.equal(renderMediaHTML({ id: 'p10', mediaType: 'video-vertical', videoUrl: 'javascript:alert(1)' }).trim(), '');
});
