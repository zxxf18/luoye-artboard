import test from 'node:test';
import assert from 'node:assert/strict';
import { PaintEngine } from '../src/core/engine.js';
import { CanvasDouble, ContextDouble, withCanvasDouble } from './helpers/canvas-double.js';

test('picker samples one pixel from the clean static image and clamps paper edges', t => withCanvasDouble(() => {
  const cached = new CanvasDouble(4096, 2048);
  const engine = { width: 4096, height: 2048, staticComposite: cached };
  const draw = t.mock.method(ContextDouble.prototype, 'drawImage');
  const read = t.mock.method(ContextDouble.prototype, 'getImageData', function (...args) {
    assert.deepEqual([this.canvas.width, this.canvas.height], [1, 1]);
    assert.deepEqual(args, [0, 0, 1, 1]);
    return { data: new Uint8ClampedArray([10, 112, 255, 255]) };
  });
  const color = PaintEngine.prototype.sampleColor.call(engine, { x: 4096.8, y: -2 });
  assert.deepEqual(color, [10, 112, 255]);
  assert.deepEqual(draw.mock.calls[0].arguments, [cached, 4095, 0, 1, 1, 0, 0, 1, 1]);
  assert.equal(read.mock.callCount(), 1);
}));

test('picker composites the current animation on white without guides or a full-size canvas', t => withCanvasDouble(() => {
  const translate = t.mock.method(ContextDouble.prototype, 'translate');
  const fill = t.mock.method(ContextDouble.prototype, 'fillRect');
  const engine = {
    width: 4096, height: 2048, playing: true, staticComposite: new CanvasDouble(4096, 2048),
    layers: [{ visible: true, opacity: 1, frames: [{}] }],
    drawLayers: t.mock.fn(ctx => {
      assert.deepEqual([ctx.canvas.width, ctx.canvas.height], [1, 1]);
      assert.equal(ctx.fillStyle, '#ffffff');
    }),
  };
  PaintEngine.prototype.sampleColor.call(engine, { x: 127.8, y: 929.3 });
  assert.equal(engine.drawLayers.mock.callCount(), 1);
  assert.deepEqual(fill.mock.calls[0].arguments, [0, 0, 1, 1]);
  assert.deepEqual(translate.mock.calls[0].arguments, [-127, -929]);
}));
