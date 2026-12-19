import test from 'node:test';
import assert from 'node:assert/strict';
import { DrawingEngine } from '../src/core/drawing.js';
import { CanvasDouble, ContextDouble, silenceEngine, withCanvasDouble } from './helpers/canvas-double.js';

function paper() {
  const engine = new DrawingEngine(new CanvasDouble(), () => {});
  silenceEngine(engine);
  engine.paperMode = true;
  return engine;
}

function erase(engine, eraserMode, cancel = false) {
  engine.begin({ x: 15, y: 25 }, { tool: 'eraser', eraserMode, size: 12, opacity: 1 });
  engine.update({ x: 20, y: 31 });
  engine.end(cancel);
}

for (const mode of ['hard', 'soft', 'shape', 'rect']) {
  test(`unselected ${mode} paper eraser uses mask swaps without pixel readbacks`, t => withCanvasDouble(() => {
    const engine = paper();
    const layer = engine.active;
    const before = layer.eraseMask = new CanvasDouble(engine.width, engine.height);
    const distant = engine.addLayer('distant', new CanvasDouble(), false);
    const reads = t.mock.method(ContextDouble.prototype, 'getImageData');
    erase(engine, mode, true);
    assert.equal(layer.eraseMask, before);
    assert.equal(engine.history.past.length, 0);

    erase(engine, mode);
    const after = layer.eraseMask;
    assert.ok(after && after !== before);
    assert.equal(engine.history.past.length, 1);
    engine.undo();
    assert.equal(layer.eraseMask, before);
    engine.redo();
    assert.equal(layer.eraseMask, after);
    assert.equal(reads.mock.callCount(), 0);
    assert.equal(Object.hasOwn(distant, 'eraseMask'), false);
  }));
}

test('clicking without dragging a rectangular eraser leaves the layer reusable', () => withCanvasDouble(() => {
  const engine = paper();
  engine.begin({ x: 10, y: 10 }, { tool: 'eraser', eraserMode: 'rect', size: 12, opacity: 1 });
  engine.end();
  assert.equal(engine.active.eraseMask, undefined);
  assert.equal(engine.history.past.length, 0);
}));

test('rectangular erase restores fully covered sprites together with their mask', () => withCanvasDouble(() => {
  const engine = paper();
  const inside = { x: 17, y: 28, size: 2 }, outside = { x: 50, y: 40, size: 6 };
  const layer = engine.active;
  layer.sprites = [inside, outside];
  erase(engine, 'rect');
  assert.deepEqual(layer.sprites, [outside]);
  const after = layer.eraseMask;
  engine.undo();
  assert.deepEqual(layer.sprites, [inside, outside]);
  assert.equal(layer.eraseMask, undefined);
  engine.redo();
  assert.deepEqual(layer.sprites, [outside]);
  assert.equal(layer.eraseMask, after);
}));

for (const mode of ['hard', 'soft', 'shape']) {
  test(`selected ${mode} strokes project once per touched layer until the selection or transform changes`, t => withCanvasDouble(() => {
    const engine = paper();
    engine.reset(512, 512);
    const layer = engine.addLayer('海马', new CanvasDouble(160, 160), false, { rotation: 30, flipX: true });
    engine.addLayer('distant', new CanvasDouble(20, 20), false, { x: 8, y: 8 });
    engine.selection = new Uint8ClampedArray(512 * 512).fill(255);
    engine.selectionCanvas = new CanvasDouble(512, 512);
    const projections = t.mock.method(engine, 'selectionInLayer');
    engine.begin({ x: 250, y: 250 }, { tool: 'eraser', eraserMode: mode, size: 12, opacity: 1 });
    for (let x = 251; x < 280; x++) engine.update({ x, y: 250 });
    assert.equal(projections.mock.callCount(), 1);
    layer.rotation = 60;
    engine.update({ x: 280, y: 250 });
    assert.equal(projections.mock.callCount(), 2);
    engine.selection = engine.selection.slice();
    engine.update({ x: 281, y: 250 });
    assert.equal(projections.mock.callCount(), 3);
    engine.end(true);
    assert.equal(layer.eraseMask, undefined);
    assert.equal(engine.history.past.length, 0);
  }));
}

test('only new or partially selected tiles need readback as the eraser moves', t => withCanvasDouble(() => {
  const engine = paper();
  engine.reset(384, 128);
  engine.selection = Uint8ClampedArray.from({ length: 384 * 128 }, (_, i) => i % 384 < 200 ? 255 : 0);
  const reads = t.mock.method(ContextDouble.prototype, 'getImageData');
  engine.begin({ x: 64, y: 64 }, { tool: 'eraser', eraserMode: 'hard', size: 4, opacity: 1 });
  engine.update({ x: 320, y: 64 });
  engine.update({ x: 324, y: 64 });
  engine.update({ x: 64, y: 64 });
  engine.end();
  assert.deepEqual(reads.mock.calls.map(call => call.arguments[0]), [0, 128, 256, 128, 128]);
  const mask = engine.active.eraseMask;
  engine.undo();
  assert.equal(engine.active.eraseMask, undefined);
  engine.redo();
  assert.equal(engine.active.eraseMask, mask);
}));

test('a small rectangular erase snapshots only its footprint after layer rotation', t => withCanvasDouble(() => {
  const engine = paper();
  engine.reset(1024, 1024);
  engine.active.rotation = 45;
  engine.active.flipX = true;
  engine.selection = new Uint8ClampedArray(1024 * 1024).fill(255);
  engine.selectionCanvas = new CanvasDouble(1024, 1024);
  const capture = t.mock.method(engine, 'captureTiles');
  engine.begin({ x: 540, y: 547 }, { tool: 'eraser', eraserMode: 'rect', size: 4, opacity: 1 });
  engine.update({ x: 526, y: 533 });
  engine.end();
  assert.equal(capture.mock.callCount(), 1);
  // Both pointer positions land near y = 517. Only the top right corner
  // crosses into the preceding tile row.
  assert.deepEqual([...capture.mock.calls[0].arguments[2].keys()], ['3:3', '3:4']);
}));

test('a selection protects mask pixels outside the erased area across undo and redo', () => withCanvasDouble(() => {
  const engine = paper();
  engine.reset(4, 1);
  engine.selection = new Uint8ClampedArray([0, 255, 0, 255]);
  engine.selectionCanvas = new CanvasDouble(4, 1);

  // Give the one-row mask real alpha storage for the engine's tile operations.
  document.createElement = () => {
    const canvas = new CanvasDouble(4, 1), ctx = canvas.context;
    const pixels = new Uint8ClampedArray(16);
    ctx.fillRect = (x, y, width) => {
      for (let i = x; i < x + width; i++)
        pixels[i * 4 + 3] = ctx.globalCompositeOperation === 'destination-out' ? 0 : 255;
    };
    ctx.fill = () => ctx.fillRect(0, 0, 4, 1); // The oversized round tip covers all four pixels.
    ctx.getImageData = () => ({ width: 4, height: 1, data: pixels.slice() });
    ctx.putImageData = image => pixels.set(image.data);
    return canvas;
  };
  const alpha = () => {
    const image = engine.active.eraseMask.getContext('2d').getImageData(0, 0, 4, 1);
    return [...image.data.filter((_, i) => i % 4 === 3)];
  };
  engine.begin({ x: 2, y: .5 }, { tool: 'eraser', eraserMode: 'hard', size: 12, opacity: 1 });
  assert.deepEqual(alpha(), [255, 0, 255, 0]);
  engine.end(true);
  assert.equal(engine.active.eraseMask, undefined);

  engine.begin({ x: 0, y: 0 }, { tool: 'eraser', eraserMode: 'rect', size: 12, opacity: 1 });
  engine.update({ x: 3, y: 1 });
  engine.end();
  assert.deepEqual(alpha(), [255, 0, 255, 255]);
  engine.undo();
  assert.equal(engine.active.eraseMask, undefined);
  engine.redo();
  assert.deepEqual(alpha(), [255, 0, 255, 255]);
}));
