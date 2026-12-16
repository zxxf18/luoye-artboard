// Run with node tools/benchmark-regions.mjs. Compare medians on the same
// machine and verify the image hashes before comparing different revisions.
import { createHash } from 'node:crypto';
import { floodFill, closedFloodFill } from '../src/core/core.js';
import { regionMask } from '../src/core/pixels.js';

const width = 1920, height = 1080;
const source = new Uint8ClampedArray(width * height * 4).fill(255);
for (let y = 10; y < height - 10; y++) {
  for (const x of [10, width - 11]) source[(y * width + x) * 4] = 0;
}
for (let x = 10; x < width - 10; x++) {
  for (const y of [10, height - 11]) source[(y * width + x) * 4] = 0;
}

const data = source.slice();
const color = [172, 139, 220, 255];
for (const operation of [regionMask, floodFill, closedFloodFill]) {
  const samples = [];
  let output;
  for (let i = 0; i < 11; i++) {
    data.set(source);
    const start = performance.now();
    const result = operation === regionMask
      ? operation(data, width, height, width / 2, height / 2, 20)
      : operation(data, width, height, width / 2, height / 2, color, 20, { maxGap: 2 });
    const elapsed = performance.now() - start;
    if (i >= 2) samples.push(elapsed);
    output = operation === regionMask ? result : data;
  }
  samples.sort((a, b) => a - b);
  const hash = createHash('sha256').update(output).digest('hex').slice(0, 12);
  console.log(`${operation.name}: median ${samples[4].toFixed(2)} ms, SHA-256 ${hash}`);
}
