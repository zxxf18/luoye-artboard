import test from 'node:test';
import assert from 'node:assert/strict';
import { drawPaperFrame } from '../src/core/frame.js';

function render(width, height, band) {
  const calls = [];
  let flipped = false;
  const ctx = {
    save() {},
    translate() {},
    scale(x, y) { flipped = y === -1; },
    restore() { flipped = false; },
    drawImage(image, sx, sy, sw, sh, x, y, w, h) {
      calls.push({ sx, sy, sw, sh, x, y, w, h, flipped });
    },
  };
  drawPaperFrame(ctx, { width: 1672, height: 941 }, width, height, band);
  assert.equal(flipped, false);
  return calls;
}

test('landscape and square frames preserve the original nine-slice fit and open center', () => {
  for (const [width, height] of [[1672, 941], [600, 600], [1280, 720]]) {
    const calls = render(width, height, [328, 632]);
    assert.deepEqual(calls, render(width, height));
    assert.equal(calls.length, 8);
    for (const { x, y, w, h } of calls) {
      assert.ok(x + w <= width / 2 || x >= width / 2 || y + h <= height / 2 || y >= height / 2);
    }
  }
});

test('portrait bubbles repeat across both sides without stretching the corners or leaving gaps', () => {
  const calls = render(360, 640, [328, 632]);
  assert.equal(calls.filter(call => call.sy === 0).length, 3);
  assert.equal(calls.filter(call => call.sy === 632).length, 3);
  for (const left of [true, false]) {
    const side = calls.filter(call => call.sy === 328 && (call.x === 0) === left);
    assert.ok(side.length > 1);
    assert.equal(side.length % 2, 1);
    let start = Math.round(328 * 360 / 941);
    for (const [i, strip] of side.entries()) {
      assert.equal(strip.y, start);
      assert.equal(strip.flipped, Boolean(i % 2));
      assert.ok(Math.abs((strip.h / strip.sh) / (strip.w / strip.sw) - 1) < .25);
      start += strip.h;
    }
    assert.equal(start, 640 - Math.round((941 - 632) * 360 / 941));
  }
});

test('unmarked and malformed strips fall back to a single pass and narrow bands stay bounded', () => {
  for (const band of [undefined, [], [20, 20], [10, 1000], [300, 240]]) {
    assert.equal(render(360, 640, band).length, 8);
  }
  const calls = render(64, 4096, [279, 300]);
  assert.ok(calls.length <= 36);
  assert.ok(calls.every(call => call.w > 0 && call.h > 0));
});
