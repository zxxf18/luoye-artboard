import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEffect, seededRandom } from '../src/core/pixels.js';

// A slow, direct two-pass reference. Keep Float32 rounding at the same
// boundaries as existing recorded edits, including before unpremultiplying.
function referenceBlur(source, width, height, radius, alphaOnly) {
  function average(input, horizontal) {
    const result = new Float32Array(input.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let d = -radius; d <= radius; d++) {
          const px = horizontal ? Math.max(0, Math.min(width - 1, x + d)) : x;
          const py = horizontal ? y : Math.max(0, Math.min(height - 1, y + d));
          sum += input[(py * width + px) * 4 + channel];
        }
        result[(y * width + x) * 4 + channel] = sum / (2 * radius + 1);
      }
    }
    return result;
  }

  const premultiplied = new Float32Array(source);
  for (let i = 0; i < source.length; i += 4) {
    for (let c = 0; c < 3; c++) premultiplied[i + c] = source[i + c] * source[i + 3] / 255;
  }
  const blurred = average(average(premultiplied, true), false);
  const output = source.slice();
  for (let i = 0; i < source.length; i += 4) {
    const alpha = blurred[i + 3];
    output[i + 3] = alpha;
    if (!alphaOnly) {
      for (let c = 0; c < 3; c++) output[i + c] = alpha ? blurred[i + c] * 255 / alpha : 0;
    }
  }
  return output;
}

for (const kind of ['blur', 'feather']) {
  test(`${kind} matches full-frame filtering across edges, narrow images and repeated windows`, () => {
    const random = seededRandom(42);
    for (const [width, height] of [[1, 1], [1, 39], [31, 1], [4, 3], [37, 77]]) {
      const data = Uint8ClampedArray.from({ length: width * height * 4 }, () => Math.floor(random() * 256));
      for (let i = 3; i < data.length; i += 12) data[i] = 0;
      const original = data.slice();
      for (const radius of [1, 2, 4, 12]) {
        const expected = referenceBlur(data, width, height, radius, kind === 'feather');
        const result = applyEffect(data, width, height, kind, { radius });
        assert.deepEqual(result, expected, `${width} × ${height} r=${radius}`);
        assert.notEqual(result.buffer, data.buffer);
        assert.deepEqual(data, original);
      }
    }
  });
}

test('darkroom filter allocations are bounded by the output and a short row window', t => {
  // Count typed array allocations, including slice() via the source species.
  // This avoids relying on the timing of garbage collection in CI.
  let bytes = 0;
  const tracked = Type => class extends Type {
    constructor(...args) {
      super(...args);
      bytes += this.byteLength;
    }
  };
  const TestPixels = tracked(Uint8ClampedArray);
  for (const name of ['Uint8ClampedArray', 'Float32Array', 'Float64Array']) {
    t.mock.method(globalThis, name, tracked(globalThis[name]));
  }
  const width = 64, height = 512;
  const data = new TestPixels(width * height * 4);
  const windowBudget = width * 32 * 4 * Float32Array.BYTES_PER_ELEMENT;
  for (const [kind, extra] of [
    ['blur', windowBudget], ['feather', windowBudget / 4],
    ['sharpen', 0], ['dilateY', 0], ['openX', data.byteLength],
  ]) {
    bytes = 0;
    const result = applyEffect(data, width, height, kind, { radius: 12 });
    assert.equal(result.byteLength, data.byteLength);
    assert.ok(bytes <= data.byteLength + extra, `${kind} allocated ${bytes} bytes`);
  }
});
