import test from 'node:test';
import assert from 'node:assert/strict';
import { eraserRibbonSegment } from '../src/core/brushes.js';
import { DrawingEngine } from '../src/core/drawing.js';
import { CanvasDouble, ContextDouble, silenceEngine, withCanvasDouble } from './helpers/canvas-double.js';

function marks(scratchTip, points, scale = 1) {
  const ctx = new ContextDouble();
  const gesture = { layer: { scale }, options: { tool: 'scratch', scratchTip, size: 8, opacity: 1 } };
  const centers = [];
  let vertices = 0;
  ctx.translate = (x, y) => centers.push([x, y]);
  ctx.arc = (x, y, radius) => {
    assert.equal(radius, 4 / scale);
    centers.push([x, y]);
  };
  ctx.moveTo = ctx.lineTo = () => vertices++;
  ctx.fill = () => {
    assert.equal(ctx.globalCompositeOperation, 'destination-out');
    if (scratchTip === 'stars') assert.equal(vertices, 10);
    vertices = 0;
  };
  let a = points[0];
  for (const b of points) {
    eraserRibbonSegment(ctx, gesture, a, b);
    a = b;
  }
  return centers;
}

for (const [tip, step] of [['stars', 10], ['dots', 12]]) {
  test(tip + ' scratch marks keep their spacing across samples, corners and scaled layers', () => {
    const start = { x: 0, y: 0 };
    assert.deepEqual(marks(tip, [start, start]), [[0, 0]]);
    const corner = { x: 7, y: 0 }, end = { x: 7, y: 2 * step - 7 };
    const expected = [[0, 0], [7, step - 7], [7, end.y]];
    assert.deepEqual(marks(tip, [start, corner, end]), expected);
    assert.deepEqual(marks(tip, [start, { x: 5, y: 0 }, corner, { x: 7, y: 6 }, end]), expected);
    assert.deepEqual(marks(tip, [start, { x: step, y: 0 }], 2), [[0, 0], [step / 2, 0], [step, 0]]);
  });
}

test('scratch dots stay mirrored after leaving a shared symmetry axis', () => withCanvasDouble(() => {
  const engine = new DrawingEngine(new CanvasDouble(), () => {});
  silenceEngine(engine);
  engine.reset(128, 128);
  const cover = engine.prepareScratchCard();
  const ctx = cover.canvas.getContext('2d'), centers = [];
  let sign;
  ctx.transform = a => { sign = a; };
  ctx.arc = (x, y) => centers.push([64 + sign * (x - 64), y]);
  engine.begin({ x: 64, y: 8 }, {
    tool: 'scratch', size: 8, scratchTip: 'dots', opacity: 1,
    assist: { enabled: true, mode: 'vertical' },
  });
  engine.update({ x: 64, y: 15 });
  engine.update({ x: 74, y: 15 });
  engine.end();
  assert.deepEqual(centers, [[64, 8], [69, 15], [59, 15]]);
}));

test('old scratch recordings, round tips and regular erasers keep the continuous ribbon', () => {
  for (const [tool, scratchTip] of [['scratch', undefined], ['scratch', 'round'], ['eraser', 'stars']]) {
    const ctx = new ContextDouble();
    let strokes = 0;
    ctx.stroke = () => strokes++;
    const gesture = { layer: { scale: 1 }, options: { tool, scratchTip, size: 8, opacity: 1 } };
    eraserRibbonSegment(ctx, gesture, { x: 0, y: 1 }, { x: 40, y: 2 });
    assert.equal(strokes, 1);
    assert.equal(ctx.globalCompositeOperation, 'destination-out');
  }
});
