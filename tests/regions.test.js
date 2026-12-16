import test from 'node:test';
import assert from 'node:assert/strict';
import { closedFloodFill, floodFill } from '../src/core/core.js';
import { regionMask, seededRandom } from '../src/core/pixels.js';
import { closedRegionMask, paintConnectedRegion } from '../src/core/regions.js';

// Deliberately use a per-pixel search, independent of the run-based algorithm.
function referenceMask(data, width, height, seed, tolerance) {
  const mask = new Uint8ClampedArray(width * height);
  const stack = [seed];
  while (stack.length) {
    const p = stack.pop();
    if (mask[p] || [0, 1, 2, 3].some(k => Math.abs(data[4 * p + k] - data[4 * seed + k]) > tolerance)) continue;
    mask[p] = 255;
    if (p % width > 0) stack.push(p - 1);
    if (p % width < width - 1) stack.push(p + 1);
    if (p >= width) stack.push(p - width);
    if (p < mask.length - width) stack.push(p + width);
  }
  return mask;
}

test('bucket and magic selection match a four-neighbour search across split runs and RGBA tolerances', () => {
  const random = seededRandom(2026);
  for (const [width, height] of [[1, 1], [1, 23], [32, 1], [19, 17]]) {
    for (const tolerance of [0, 10, 11, 255]) {
      const data = new Uint8ClampedArray(width * height * 4).fill(100);
      for (let i = 0; i < data.length; i += 4) {
        data[i + Math.floor(random() * 4)] += Math.floor(random() * 3) * 10;
      }
      for (const seed of [0, width - 1, Math.floor(width * height / 2), width * height - 1]) {
        const x = seed % width + 0.9, y = Math.floor(seed / width) + 0.1;
        const expected = referenceMask(data, width, height, seed, tolerance);
        const painted = data.slice(), color = [98, 99, 100, 101];
        assert.deepEqual(regionMask(data, width, height, x, y, tolerance), expected);
        const result = floodFill(painted, width, height, x, y, color, tolerance);
        const output = data.slice();
        let count = 0;
        expected.forEach((value, i) => { if (value) { output.set(color, i * 4); count++; } });
        assert.equal(result.count, count);
        assert.deepEqual(painted, output);
        const closed = data.slice();
        assert.equal(closedFloodFill(closed, width, height, x, y, color, tolerance, { maxGap: 0, rejectOpen: false }).count, count);
        assert.deepEqual(closed, output);
      }
    }
  }
});

test('plain bucket follows visible outlines without writing into the composite', () => {
  const source = new Uint8ClampedArray(5 * 3 * 4).fill(255);
  for (const p of [2, 7, 12]) source[p * 4] = 0;
  const before = source.slice();
  const target = new Uint8ClampedArray(source.length);
  const color = [18, 52, 86, 128];
  const result = paintConnectedRegion(source, target, 5, 3, 0, 1, color, 0);
  assert.equal(result.count, 6);
  assert.deepEqual(source, before);
  const expected = new Uint8ClampedArray(source.length);
  for (const p of [0, 1, 5, 6, 10, 11]) expected.set(color, p * 4);
  assert.deepEqual(target, expected);
});

test('open edges abort closed fill before touching any source pixels', () => {
  for (const gap of [2, 10, 14, 22]) {
    const data = new Uint8ClampedArray(5 * 5 * 4);
    for (const p of [6, 7, 8, 11, 12, 13, 16, 17, 18, gap]) data[p * 4 + 3] = 255;
    const before = data.slice();
    assert.deepEqual(closedFloodFill(data, 5, 5, 2, 2, [1, 2, 3, 4], 0, { maxGap: 0 }), { count: 0, open: true });
    assert.deepEqual(data, before);
  }
});

test('a virtual bridge stays unpainted even when clicked directly', () => {
  const data = new Uint8ClampedArray(9 * 9 * 4).fill(255);
  for (let i = 1; i < 8; i++) {
    for (const p of [9 + i, 63 + i, i * 9 + 1, i * 9 + 7]) data[p * 4] = 0;
  }
  data[13 * 4] = 255;
  const before = data.slice();
  const region = closedRegionMask(data, 9, 9, 4, 4, 0, { maxGap: 2 });
  assert.equal(region.count, 25);
  assert.equal(region.bridged, 1);
  assert.equal(region.mask[13], 0);
  assert.equal(closedFloodFill(data, 9, 9, 4, 1, [1, 2, 3, 4], 0, { maxGap: 2 }).count, 0);
  assert.deepEqual(data, before);
});
