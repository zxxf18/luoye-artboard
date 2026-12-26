import { FRACTAL_SIZE_RANGE, fractalState, placeFractal, renderFractalCanvas } from './fractal-studio.js';

// Work in paper coordinates, but tolerate the same small finger wobble at
// any zoom. Dragging to the right keeps a pattern upright.
export function fractalPlacement(origin, end, size, pixelsPerUnit) {
  const dx = end.x - origin.x, dy = end.y - origin.y;
  const radius = Math.hypot(dx, dy);
  if (radius * pixelsPerUnit < 6) return { size, rotation: 0 };
  return {
    size: Math.max(FRACTAL_SIZE_RANGE.min, Math.min(FRACTAL_SIZE_RANGE.max, Math.round(radius * 2))),
    rotation: Math.atan2(dy, dx) * 180 / Math.PI,
  };
}

export function previewFractal(engine, origin, rect) {
  const settings = { ...fractalState };
  const mask = document.createElement('div');
  mask.className = 'fractal-placement';
  mask.setAttribute('aria-hidden', 'true');
  const preview = document.createElement('div');
  preview.style.left = origin.x / engine.width * 100 + '%';
  preview.style.top = origin.y / engine.height * 100 + '%';
  preview.append(renderFractalCanvas({ ...settings, size: 384 }));
  mask.append(preview);
  document.getElementById('sheet').append(mask);

  const pixelsPerUnit = rect.width / engine.width;
  const geometry = point => fractalPlacement(origin, point, settings.size, pixelsPerUnit);
  function update(point) {
    const next = geometry(point);
    preview.style.width = next.size / engine.width * 100 + '%';
    preview.style.transform = 'translate(-50%, -50%) rotate(' + next.rotation + 'deg)';
  }
  update(origin);
  return {
    update,
    hide: () => mask.remove(),
    commit(point) { placeFractal(engine, origin, { ...settings, ...geometry(point) }); },
  };
}
