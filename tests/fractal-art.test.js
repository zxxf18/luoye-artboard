import test from 'node:test';
import assert from 'node:assert/strict';
import { FRACTAL_PRESETS, FRACTAL_MAX_DEPTH, FRACTAL_SIZE_RANGE, renderFractalCanvas, placeFractal } from '../src/ui/fractal-studio.js';
import { CanvasDouble, withCanvasDouble, silenceEngine } from './helpers/canvas-double.js';

// Count work on temporary canvases too. Matching a wall-clock budget would depend
// on the machine, while accidentally drawing 8^6 squares is a regression anywhere.
function measureDrawing(preset, depth) {
  const commands = [];
  let paints = 0;
  document.createElement = () => {
    const canvas = new CanvasDouble();
    for (const op of ['lineTo', 'arc', 'quadraticCurveTo', 'fill', 'stroke', 'fillRect', 'drawImage']) {
      canvas.context[op] = (...args) => {
        commands.push([op, ...args.map(arg => arg instanceof CanvasDouble ? arg.width : arg)]);
        if (['fill', 'stroke', 'fillRect', 'drawImage'].includes(op)) paints++;
      };
    }
    return canvas;
  };
  renderFractalCanvas({ preset, depth, size: FRACTAL_SIZE_RANGE.max });
  return { geometry: JSON.stringify(commands), paints };
}

test('每种分形的六个层级都有变化，绘制工作量有界', async () => {
  await withCanvasDouble(() => {
    for (const { id } of FRACTAL_PRESETS) {
      const variants = new Set();
      for (let depth = 1; depth <= FRACTAL_MAX_DEPTH; depth++) {
        const { geometry, paints } = measureDrawing(id, depth);
        assert.ok(paints > 0 && paints < 3000, id + ' 超出单次绘制预算');
        variants.add(geometry);
      }
      assert.equal(variants.size, FRACTAL_MAX_DEPTH, id + ' 存在重复层级');
    }
    assert.ok(measureDrawing('carpet', 6).paints < 100);
  });
});

test('缩略图中的六层花毯逐级三等分，不会把整块子图缩成一个透明像素', async () => {
  await withCanvasDouble(() => {
    const masks = [];
    document.createElement = () => {
      const canvas = new CanvasDouble();
      canvas.context.drawImage = source => {
        if (canvas.context.globalCompositeOperation !== 'destination-in') masks.push([source.width, canvas.width]);
      };
      return canvas;
    };
    renderFractalCanvas({ preset: 'carpet', size: 120, depth: 6 });
    assert.ok(masks.length);
    for (const [source, target] of masks) assert.equal(target, source * 3);
  });
});

test('分形在独立图层保存方向，撤销重做后位置和角度不变', async () => {
  await withCanvasDouble(async () => {
    const { DrawingEngine } = await import('../src/core/drawing.js');
    const engine = new DrawingEngine(new CanvasDouble(64, 64), () => {});
    silenceEngine(engine);
    const layer = placeFractal(engine, { x: 412, y: 380 }, { preset: 'tree', size: 348, rotation: -48 });
    engine.undo();
    assert.ok(!engine.layers.includes(layer));
    engine.redo();
    assert.deepEqual([engine.active.x, engine.active.y, engine.active.width, engine.active.rotation], [412, 380, 348, -48]);
  });
});
