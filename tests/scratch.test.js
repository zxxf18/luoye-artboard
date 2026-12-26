import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCRATCH_GRADIENTS, scratchStyle, paintScratchBase, paintScratchCover } from '../src/core/engine.js';
import { eraserRibbonSegment } from '../src/core/brushes.js';
import { validateProject } from '../src/core/core.js';
import { documentHeader } from '../src/core/document.js';

const root = new URL('../', import.meta.url);
const tinyPNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS5kAAAAASUVORK5CYII=';

test('刮刮画样式有稳定的覆盖层与刮笔颜色默认值', () => {
  assert.deepEqual(scratchStyle({}), {
    color: '#162346', secondaryColor: '#44366f', baseMode: 'rainbow',
    baseColor: '#fffdf8', baseSecondaryColor: '',
  });
  assert.equal(scratchStyle({ baseColor: '#fedcba' }).baseMode, 'solid');
});

test('刮开的渐变与选色样本共用色标，透明模式不填底', () => {
  const fills = [];
  const ctx = {
    createLinearGradient() {
      const stops = [];
      return { stops, addColorStop(offset, color) { stops.push([offset, color]); } };
    },
    fillRect() { fills.push(this.fillStyle); },
  };
  for (const baseMode of ['rainbow', 'aurora', 'sunset']) {
    paintScratchBase(ctx, 10, 10, { baseMode });
    const { stops } = fills.pop();
    assert.deepEqual(stops.map(([, color]) => color), SCRATCH_GRADIENTS[baseMode]);
    assert.equal(stops[0][0], 0);
    assert.equal(stops.at(-1)[0], 1);
  }
  paintScratchBase(ctx, 10, 10, { baseMode: 'transparent' });
  assert.equal(fills.length, 0);
});

test('刮笔使用 destination-out，拖动会真正擦开覆盖层', () => {
  const calls = [];
  const ctx = {
    save() { calls.push('save'); }, restore() { calls.push('restore'); },
    beginPath() { calls.push('beginPath'); }, arc() { calls.push('arc'); }, fill() { calls.push('fill'); },
    moveTo() {}, lineTo() {}, stroke() { calls.push('stroke'); }, fillRect() {},
    globalCompositeOperation: 'source-over', globalAlpha: 1,
  };
  eraserRibbonSegment(ctx, { layer: { scale: 1 }, options: { tool: 'scratch', size: 24, opacity: 1 } }, { x: 10, y: 10 }, { x: 30, y: 10 });
  assert.equal(ctx.globalCompositeOperation, 'destination-out');
  assert.ok(calls.includes('stroke') || calls.includes('fill'));
});

test('刮刮画底色和覆盖层绘制使用传入样式', () => {
  const fills = [];
  const ctx = {
    fillStyle: '', fillRect(x, y, width, height) { fills.push({ style: this.fillStyle, width, height }); },
    createLinearGradient() { return { addColorStop() {}, toString() { return 'gradient'; } }; },
  };
  paintScratchBase(ctx, 20, 10, { baseColor: '#123456' });
  paintScratchCover(ctx, 20, 10, { color: '#654321', secondaryColor: '' });
  assert.equal(fills.length, 2);
  assert.equal(fills[0].style, '#123456');
  assert.equal(fills[1].style, '#654321');
});

test('工程 schema 接受可保存的 scratch 与 scratch-base 图层', () => {
  const project = {
    ...documentHeader(1, 1), width: 1, height: 1, title: '刮刮画',
    layers: [
      { id: 'base', name: '刮刮画底色', width: 1, height: 1, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, visible: true, role: 'scratch-base', image: tinyPNG },
      { id: 'cover', name: '刮刮画', width: 1, height: 1, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, visible: true, role: 'scratch', scratchStyle: scratchStyle({}), image: tinyPNG },
    ],
  };
  for (const mode of ['solid', 'rainbow', 'aurora', 'sunset', 'transparent']) {
    project.layers[1].scratchStyle.baseMode = mode;
    assert.doesNotThrow(() => validateProject(project));
  }
  project.layers[1].scratchStyle.baseMode = 'unknown';
  assert.throws(() => validateProject(project), /底色模式/);
});

test('刮刮画左侧可重新覆盖，参数区分开设置纸面和刮开后的颜色', () => {
  const classic = readFileSync(new URL('src/ui/classic-ui.js', root), 'utf8')
    + readFileSync(new URL('src/ui/classic-scratch.js', root), 'utf8');
  const app = readFileSync(new URL('src/platform/app.js', root), 'utf8');
  assert.match(classic, /createToolRegistry\(\)\.list\(\)/);
  assert.match(classic, /我的刮刮画/);
  assert.match(classic, /重新覆盖/);
  assert.match(classic, /纸面/);
  assert.match(classic, /刮开后/);
  assert.match(classic, /粗细/);
  assert.match(app, /mountDrawingTools/);
  assert.match(app, /resetScratchCard/);
});

// —— 去掉刮刮画：整体移除覆盖层与底色，原作与背景可完整恢复 ——
test('去掉刮刮画一次性移除覆盖层和底色，撤销可整卡找回', async () => {
  const { withCanvasDouble, silenceEngine, CanvasDouble } = await import('./helpers/canvas-double.js');
  await withCanvasDouble(async () => {
    const { DrawingEngine } = await import('../src/core/drawing.js');
    const engine = new DrawingEngine(new CanvasDouble(8, 8), () => {});
    silenceEngine(engine);
    const artwork = engine.active;
    engine.createScratchCard();
    assert.deepEqual(engine.layers.map(layer => layer.role), ['scratch-base', undefined, 'scratch'], '建卡后应为 底色/画笔/覆盖层 三层（底色垫在画作下）');
    assert.ok(engine.layers.includes(artwork), '原画笔图层对象应保持不变');
    assert.equal(engine.removeScratchCard(), true);
    assert.deepEqual(engine.layers.map(layer => layer.role), [undefined], '去掉后应只剩原画笔层');
    assert.ok(engine.layers.includes(artwork), '原画作完好保留');
    engine.undo();
    assert.deepEqual(engine.layers.map(layer => layer.role), ['scratch-base', undefined, 'scratch'], '撤销应整卡找回（含刮痕）');
    engine.redo();
    assert.deepEqual(engine.layers.map(layer => layer.role), [undefined]);
    assert.equal(engine.removeScratchCard(), false, '没有刮刮画时再次移除应无效果');
  });
});

test('去掉刮刮画的入口与提示文案已接线', () => {
  const classic = readFileSync(new URL('src/ui/classic-scratch.js', root), 'utf8');
  const app = readFileSync(new URL('src/platform/app.js', root), 'utf8');
  assert.match(classic, /去掉刮刮画/);
  assert.match(classic, /action\('remove'/);
  assert.match(app, /scratch-remove/);
  assert.match(app, /removeScratchCard/);
  assert.match(app, /刮刮画已去掉/);
});

test('刮笔在移除、撤销或切换图层后只能擦开覆盖层', async () => {
  const { withCanvasDouble, silenceEngine, CanvasDouble } = await import('./helpers/canvas-double.js');
  const { DrawingEngine } = await import('../src/core/drawing.js');
  await withCanvasDouble(() => {
    const engine = new DrawingEngine(new CanvasDouble(), () => {});
    silenceEngine(engine);
    engine.reset(32, 32);
    const artwork = engine.active;
    const scratch = () => {
      engine.begin({ x: 8, y: 8 }, { tool: 'scratch', size: 6, opacity: 1 });
      assert.equal(engine.gesture.layer.role, 'scratch');
      assert.notEqual(engine.gesture.layer, artwork);
      engine.end();
      assert.equal(engine.layers.filter(layer => layer.role === 'scratch').length, 1);
      assert.notEqual(artwork.canvas.getContext('2d').globalCompositeOperation, 'destination-out');
    };
    engine.prepareScratchCard();
    engine.undo();
    scratch();
    const cover = engine.active;
    engine.activeId = artwork.id;
    scratch();
    assert.equal(engine.active, cover);
    engine.removeScratchCard();
    scratch();
    assert.notEqual(engine.active, cover);
  });
});

test('刮刮画底色与覆盖层一起检查图层和像素预算，失败时不留下半张卡片', async () => {
  const { withCanvasDouble, silenceEngine, CanvasDouble } = await import('./helpers/canvas-double.js');
  const { DrawingEngine } = await import('../src/core/drawing.js');
  const { MAX_LAYERS } = await import('../src/core/core.js');
  await withCanvasDouble(() => {
    const engine = new DrawingEngine(new CanvasDouble(), () => {});
    silenceEngine(engine);
    for (const [size, count] of [[4, MAX_LAYERS - 1], [2000, 10]]) {
      engine.reset(size, size);
      while (engine.layers.length < count) engine.addLayer('原画', new CanvasDouble(size, size), false);
      const before = engine.layers.slice(), active = engine.active;
      assert.throws(() => engine.prepareScratchCard(), /图层/);
      assert.deepEqual(engine.layers, before);
      assert.equal(engine.active, active);
      assert.equal(engine.history.past.length, 0);
    }
  });
});

test('重复建卡不叠加，换底不重绘刮痕，换封面保留刮痕并可连续撤回重做', async () => {
  const { withCanvasDouble, silenceEngine, CanvasDouble } = await import('./helpers/canvas-double.js');
  const { DrawingEngine } = await import('../src/core/drawing.js');
  await withCanvasDouble(() => {
    const masks = [];
    document.createElement = () => {
      const canvas = new CanvasDouble();
      canvas.context.drawImage = function (source) {
        if (this.globalCompositeOperation === 'destination-in') masks.push(source);
      };
      return canvas;
    };
    const engine = new DrawingEngine(new CanvasDouble(), () => {});
    silenceEngine(engine);
    engine.reset(48, 48);
    const cover = engine.createScratchCard(), base = engine.layers[0];
    const rainbow = base.canvas, original = cover.canvas;
    assert.equal(engine.createScratchCard(), cover);
    assert.equal(engine.layers.length, 3);
    assert.equal(engine.history.past.length, 1);
    engine.setScratchStyle({ baseMode: 'aurora' });
    const aurora = base.canvas;
    assert.notEqual(aurora, rainbow);
    assert.equal(cover.canvas, original);
    assert.deepEqual(masks, []);
    engine.setScratchStyle({ color: '#123456', secondaryColor: '' });
    const recolored = cover.canvas;
    assert.notEqual(recolored, original);
    assert.equal(base.canvas, aurora);
    assert.deepEqual(masks, [original]);
    assert.equal(recolored.context.globalCompositeOperation, 'source-over');
    engine.resetScratchCard();
    const fresh = cover.canvas;
    assert.notEqual(fresh, recolored);
    engine.undo();
    assert.equal(cover.canvas, recolored);
    engine.undo();
    assert.equal(cover.canvas, original);
    assert.equal(cover.scratchStyle.baseMode, 'aurora');
    engine.undo();
    assert.equal(base.canvas, rainbow);
    assert.equal(cover.scratchStyle.baseMode, 'rainbow');
    engine.redo();
    engine.redo();
    engine.redo();
    assert.equal(base.canvas, aurora);
    assert.equal(cover.canvas, fresh);
    assert.equal(cover.scratchStyle.color, '#123456');
  });
});

test('重新进入刮刮画时可撤销置顶，不改变其他图层的顺序', async () => {
  const { withCanvasDouble, silenceEngine, CanvasDouble } = await import('./helpers/canvas-double.js');
  const { DrawingEngine } = await import('../src/core/drawing.js');
  await withCanvasDouble(() => {
    const engine = new DrawingEngine(new CanvasDouble(), () => {});
    silenceEngine(engine);
    engine.reset(24, 24);
    const cover = engine.prepareScratchCard();
    const sticker = engine.addLayer('贴纸');
    const before = engine.layers.slice();
    assert.equal(engine.prepareScratchCard(), cover);
    assert.equal(engine.layers.at(-1), cover);
    engine.undo();
    assert.deepEqual(engine.layers, before);
    assert.equal(engine.active, sticker);
    engine.redo();
    assert.equal(engine.layers.at(-1), cover);
    assert.equal(engine.active, cover);
  });
});
