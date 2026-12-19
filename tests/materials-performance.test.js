import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrawingEngine } from '../src/core/drawing.js';
import { CanvasDouble, silenceEngine, withCanvasDouble } from './helpers/canvas-double.js';

const source = readFileSync(new URL('../src/core/materials.js', import.meta.url), 'utf8');
const materialBody = source.slice(source.indexOf('export function materialSegment'));

test('material strokes avoid per-sample full pixel readback', () => {
  assert.match(source, /materialScratch/);
  assert.match(materialBody, /source-in/);
  assert.match(materialBody, /destination-in/);
  assert.doesNotMatch(materialBody, /tmp\.getImageData\(/);
  assert.doesNotMatch(materialBody, /tmp\.putImageData\(/);
});

test('paper textures precompute reusable luminance masks', () => {
  assert.match(source, /paperMask/);
  assert.match(source, /maskCanvas/);
  assert.match(source, /paper\.maskCanvases\.size > 4/);
});

test('textured segments reuse transformable patterns instead of allocating per sample', () => {
  assert.match(source, /entry\?\.transformable/);
  assert.match(source, /entry\.pattern\.setTransform/);
});

test('large textured pointer jumps are split into bounded material segments', () => withCanvasDouble(() => {
  const drawing = new DrawingEngine(new CanvasDouble());
  silenceEngine(drawing);
  drawing.paintTexture = { canvas: new CanvasDouble() };
  const segments = [];
  drawing.drawAssistSegment = (ctx, gesture, start, end) => segments.push(end.x - start.x);
  for (const [size, span] of [[8, 96], [100, 150], [300, 320]]) {
    drawing.begin({ x: 100, y: 120 }, { tool: 'pen', brush: 'pencil', fillSource: 'texture', size });
    segments.length = 0;
    drawing.update({ x: 1060, y: 120 });
    assert.equal(segments.length, Math.ceil(960 / span));
    assert.ok(segments.every(length => length > 0 && length <= span));
    assert.equal(drawing.gesture.gradientDistance, 960);
    drawing.end(true);
  }
}));
