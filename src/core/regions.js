// Four-connected regions for the bucket, magic selection and closed line art.
function regionSeed(width, height, x, y) {
  x = Math.floor(x);
  y = Math.floor(y);
  return x >= 0 && x < width && y >= 0 && y < height ? y * width + x : -1;
}

function matchesRegionColor(data, seed, tolerance) {
  const offset = seed * 4;
  const r = data[offset], g = data[offset + 1], b = data[offset + 2], a = data[offset + 3];
  return pixel => {
    const i = pixel * 4;
    return Math.abs(data[i] - r) <= tolerance && Math.abs(data[i + 1] - g) <= tolerance &&
      Math.abs(data[i + 2] - b) <= tolerance && Math.abs(data[i + 3] - a) <= tolerance;
  };
}

// Mark a whole horizontal run before queuing it. Neighbouring rows can reach
// the same run from several places, but only the first will enqueue it.
function connectedRegion(width, height, seed, matches, { rejectOpen = false, onRun } = {}) {
  const mask = new Uint8ClampedArray(width * height);
  const runs = [];
  let count = 0;
  function enqueue(pixel) {
    const start = pixel - pixel % width, end = start + width;
    let left = pixel, right = pixel + 1;
    while (left > start && matches(left - 1)) left--;
    while (right < end && matches(right)) right++;
    mask.fill(255, left, right);
    count += right - left;
    if (onRun) onRun(left, right);
    runs.push(left, right);
    return right;
  }
  function scan(left, right) {
    for (let p = left; p < right;) {
      if (!mask[p] && matches(p)) p = enqueue(p);
      else p++;
    }
  }
  if (seed >= 0 && matches(seed)) enqueue(seed);
  while (runs.length) {
    const right = runs.pop(), left = runs.pop();
    if (rejectOpen && (left < width || right > mask.length - width || left % width === 0 || right % width === 0)) {
      return { count: 0, open: true };
    }
    if (left >= width) scan(left - width, right - width);
    if (right <= mask.length - width) scan(left + width, right + width);
  }
  return { mask, count };
}

export function regionMask(data, width, height, x, y, tolerance = 20) {
  const seed = regionSeed(width, height, x, y);
  return connectedRegion(width, height, seed, matchesRegionColor(data, seed, tolerance)).mask;
}

function paintRegionPixel(data, pixel, color) {
  const offset = pixel * 4;
  data[offset] = color[0];
  data[offset + 1] = color[1];
  data[offset + 2] = color[2];
  data[offset + 3] = color[3] ?? data[offset + 3];
}

export function paintRegion(data, mask, color) {
  for (let p = 0; p < mask.length; p++) {
    if (mask[p]) paintRegionPixel(data, p, color);
  }
  return data;
}

// A plain bucket can commit runs immediately. For small regions this avoids
// scanning a whole canvas, even when the visible outline is on another layer.
export function paintConnectedRegion(source, data, width, height, x, y, color, tolerance) {
  const seed = regionSeed(width, height, x, y);
  const matches = matchesRegionColor(source, seed, tolerance);
  const { count } = connectedRegion(width, height, seed, matches, {
    onRun(left, right) {
      for (let p = left; p < right; p++) paintRegionPixel(data, p, color);
    },
  });
  return { count };
}

export function floodFill(data, width, height, x, y, color, tolerance = 12) {
  const seed = regionSeed(width, height, x, y);
  if (seed < 0 || color.every((v, i) => v === data[seed * 4 + i])) return { count: 0 };
  return paintConnectedRegion(data, data, width, height, x, y, color, tolerance);
}

function morphAxis(source, output, width, height, radius, horizontal, dilate) {
  const lines = horizontal ? height : width;
  const length = horizontal ? width : height;
  const prefix = new Uint32Array(length + 1);
  for (let line = 0; line < lines; line++) {
    for (let i = 0; i < length; i++) {
      const index = horizontal ? line * width + i : i * width + line;
      prefix[i + 1] = prefix[i] + source[index];
    }
    for (let i = 0; i < length; i++) {
      const start = Math.max(0, i - radius), end = Math.min(length, i + radius + 1);
      const count = prefix[end] - prefix[start], span = end - start;
      const value = dilate ? count > 0 : count === span;
      const index = horizontal ? line * width + i : i * width + line;
      output[index] = value ? 1 : 0;
    }
  }
}

function closeBoundaryMask(mask, width, height, radius) {
  if (!radius) return mask;
  const temp = new Uint8Array(mask.length), closed = new Uint8Array(mask.length);
  morphAxis(mask, temp, width, height, radius, true, true);
  morphAxis(temp, closed, width, height, radius, false, true);
  morphAxis(closed, temp, width, height, radius, true, false);
  morphAxis(temp, closed, width, height, radius, false, false);
  return closed;
}

// Close small breaks for reachability only. Keep both the original outlines
// and virtual bridges out of the paint mask. An open region never commits.
export function closedRegionMask(data, width, height, x, y, tolerance = 12, options = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || data.length < width * height * 4) return { count: 0 };
  const seed = regionSeed(width, height, x, y);
  if (seed < 0) return { count: 0 };
  const matches = matchesRegionColor(data, seed, tolerance);
  const barrier = new Uint8Array(width * height);
  for (let p = 0; p < barrier.length; p++) barrier[p] = matches(p) ? 0 : 1;

  const maxGap = Math.max(0, Math.min(32, Math.floor(Number(options.maxGap ?? 4) || 0)));
  const closed = closeBoundaryMask(barrier, width, height, Math.ceil(maxGap / 2));
  if (closed[seed]) return { count: 0 };
  const result = connectedRegion(width, height, seed, p => !closed[p], { rejectOpen: options.rejectOpen !== false });
  if (result.open) return result;

  const { mask } = result;
  let bridged = 0;
  if (maxGap) {
    for (let p = 0; p < mask.length; p++) {
      if (!closed[p] || barrier[p]) continue;
      const x = p % width;
      if ((x && mask[p - 1]) || (x < width - 1 && mask[p + 1]) || mask[p - width] || mask[p + width]) bridged++;
    }
  }
  return { ...result, open: false, bridged };
}

export function closedFloodFill(data, width, height, x, y, color, tolerance = 12, options = {}) {
  const seed = regionSeed(width, height, x, y);
  if (seed < 0 || color.every((v, i) => v === data[seed * 4 + i])) return { count: 0 };
  const { mask, ...result } = closedRegionMask(data, width, height, x, y, tolerance, options);
  if (mask) paintRegion(data, mask, [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0, color[3] ?? 255]);
  return result;
}
