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
