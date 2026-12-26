import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrawingEngine } from '../src/core/drawing.js';
import {
  assistSegmentCopies,
  assistSegmentCopiesFromGeometry,
  assistTransformDescriptors,
  normalizeAssistConfig,
} from '../src/core/assist.js';
import { CanvasDouble, silenceEngine } from './helpers/canvas-double.js';

const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');

// The engine instantiates canvases and schedules animation frames; the shared
// double installs both for the whole suite while the browser build keeps the
// real surfaces.
const previousDocument = globalThis.document;
const previousRaf = globalThis.requestAnimationFrame;
const previousCancelRaf = globalThis.cancelAnimationFrame;
let engine;
before(async () => {
  globalThis.document = { createElement: () => new CanvasDouble() };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  const { PaintEngine } = await import('../src/core/engine.js');
  engine = new PaintEngine(new CanvasDouble(), () => {});
  silenceEngine(engine);
});
after(() => {
  // The render fallback timer may still be scheduled; cancel it before the
  // RAF globals are restored so it cannot fire in the bare node environment.
  clearTimeout(engine?.renderDeadline);
  if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  if (previousRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = previousRaf;
  if (previousCancelRaf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = previousCancelRaf;
});

test('宽笔尖在多份辅助下合并密集采样，单份笔触保持原有密度', () => {
  const gesture = overrides => ({ layer: { scale: 1 }, options: { tool: 'pen', brushVersion: 2, brush: 'rainbow', size: 300, ...overrides } });
  // 渐变画笔本身开销大，即使没有对称也合并。
  assert.ok(engine.strokeCoalesceDistance(gesture()) > 0);
  // 16 轴环形对称把同样工作放大 16 份，任何笔刷都合并。
  assert.ok(engine.strokeCoalesceDistance(gesture({ brush: 'pencil', assist: { enabled: true, mode: 'radial', axes: 16 } })) > 0);
  // 四向对称同样合并；普通单份笔触不合并，保留原始采样密度。
  assert.ok(engine.strokeCoalesceDistance(gesture({ brush: 'pencil', assist: { enabled: true, mode: 'four' } })) > 0);
  assert.equal(engine.strokeCoalesceDistance(gesture({ brush: 'pencil' })), 0);
  assert.equal(engine.strokeCoalesceDistance(gesture({ tool: 'eraser' })), 0);
  assert.equal(engine.strokeCoalesceDistance(gesture({ tool: 'scratch', size: 40 })), 10);
  // 默认彩虹笔的段长接近笔带宽，避免圆头短段叠成点状。
  assert.ok(engine.strokeCoalesceDistance(gesture({ size: 24 })) > 10);
  // 合并距离跟随笔宽但有上限，避免长笔画跳点。
  assert.equal(engine.strokeCoalesceDistance(gesture({ size: 300 })), 72);
  // 最大笔尖的渐变带足够宽，可以安全跳过更多被覆盖的采样点。
  assert.ok(engine.strokeCoalesceDistance(gesture({ size: 600 })) > 72);
  assert.ok(engine.strokeCoalesceDistance(gesture({ size: 24 })) < 72);
});

test('update 使用平方距离比较并且收笔前释放被合并的采样点', () => {
  const engineSource = read('src/core/engine.js');
  assert.match(engineSource, /distanceSquared < coalesceDistance \* coalesceDistance/);
  assert.match(engineSource, /g\.pending && \['pen', 'eraser', 'scratch'\]\.includes\(g\.options\.tool\)/);
  // Scratch and pen now share the same coalescing path. A short drag
  // within the brush radius must still reach the final finger position.
  const drawing = new DrawingEngine(new CanvasDouble());
  silenceEngine(drawing);
  drawing.reset(128, 128);
  const segments = [];
  drawing.segment = (from, to) => segments.push([from.x, to.x]);
  drawing.begin({ x: 10, y: 30 }, { tool: 'scratch', size: 40, opacity: 1 });
  assert.equal(drawing.gesture.coalesceDistance, 10);
  drawing.update({ x: 17, y: 30 });
  assert.deepEqual(segments, [[10, 10]]);
  drawing.end();
  assert.deepEqual(segments, [[10, 10], [10, 17]]);
});

test('刮画只为刮笔实际可能触及的区块保存撤销像素', () => {
  const drawing = new DrawingEngine(new CanvasDouble());
  silenceEngine(drawing);
  drawing.reset(512, 512);
  for (const scratchTip of ['round', 'dots', 'stars']) {
    drawing.begin({ x: 192, y: 192 }, { tool: 'scratch', scratchTip, size: 96, opacity: 1 });
    assert.deepEqual([...drawing.gesture.tiles.keys()], ['1:1']);
    drawing.end();
  }
  drawing.begin({ x: 192, y: 192 }, { tool: 'scratch', size: 96, ratio: 2, opacity: 1 });
  assert.ok(drawing.gesture.tiles.has('0:1') && drawing.gesture.tiles.has('2:1'));
  drawing.end();
});

test('环形对称的多个副本各自捕获磁贴而不是整张并集', () => {
  const drawing = new DrawingEngine(new CanvasDouble());
  silenceEngine(drawing);
  drawing.reset(1024, 1024);
  drawing.begin({ x: 64, y: 448 }, {
    tool: 'pen', brush: 'pencil', size: 4, color: '#285b49', opacity: 1,
    assist: { enabled: true, mode: 'radial', axes: 4 },
  });
  assert.deepEqual([...drawing.gesture.tiles.keys()].sort(), ['0:3', '3:7', '4:0', '7:4']);
});

test('选区内对称画笔只回读本次触及的边界磁贴，撤销仍恢复完整笔迹', () => {
  const drawing = new DrawingEngine(new CanvasDouble());
  silenceEngine(drawing);
  drawing.reset(1024, 1);
  const ctx = drawing.active.canvas.getContext('2d');
  const pixels = new Uint8ClampedArray(drawing.width * 4);
  const reads = [];
  ctx.getImageData = (x, y, width, height) => {
    reads.push(x);
    return { width, height, data: pixels.slice(x * 4, (x + width) * 4) };
  };
  ctx.putImageData = (image, x) => pixels.set(image.data, x * 4);
  // Two pixels at each tip straddle the alternating selection boundary.
  drawing.selection = Uint8ClampedArray.from({ length: drawing.width }, (_, x) => x % 2 ? 0 : 255);
  drawing.drawAssistSegment = (context, g, start, end, texture, paper, bounds, copy) => {
    const x = copy ? drawing.width - end.x : end.x;
    pixels.fill(255, x * 4, (x + 2) * 4);
  };
  drawing.begin({ x: 448, y: .5 }, {
    tool: 'pen', brush: 'pencil', size: 4, color: '#285b49', opacity: 1,
    assist: { enabled: true, mode: 'vertical' },
  });
  drawing.update({ x: 64, y: .5 });
  assert.equal(drawing.gesture.tiles.size, 8);
  reads.length = 0;
  drawing.update({ x: 72, y: .5 });
  assert.deepEqual(reads, [0, 896]);
  const painted = new Uint8ClampedArray(pixels.length);
  for (const x of [448, 576, 64, 960, 72, 952]) painted.fill(255, x * 4, (x + 1) * 4);
  assert.deepEqual(pixels, painted);
  reads.length = 0;
  drawing.end();
  assert.equal(reads.length, 8, '收笔时每块只读取一次重做快照');
  drawing.undo();
  assert.ok(!pixels.some(Boolean));
  drawing.redo();
  assert.deepEqual(pixels, painted);
});

test('整块选中和整块未选中时重复落笔无需额外读取像素', t => {
  const drawing = new DrawingEngine(new CanvasDouble());
  silenceEngine(drawing);
  drawing.reset(256, 128);
  drawing.selection = Uint8ClampedArray.from({ length: 256 * 128 }, (_, i) => i % 256 < 128 ? 255 : 0);
  const ctx = drawing.active.canvas.getContext('2d');
  const reads = t.mock.method(ctx, 'getImageData');
  const writes = t.mock.method(ctx, 'putImageData');
  drawing.begin({ x: 64, y: 64 }, { tool: 'pen', brush: 'pencil', size: 4, color: '#285b49', opacity: 1 });
  drawing.update({ x: 192, y: 64 });
  drawing.update({ x: 200, y: 64 });
  assert.equal(reads.mock.callCount(), 2, '两块各读取一次撤销快照');
  assert.deepEqual(writes.mock.calls.map(call => call.arguments[1]), [128, 128]);
  drawing.end();
  assert.equal(reads.mock.callCount(), 4, '收笔只补两份重做快照');
  assert.equal(writes.mock.callCount(), 2, '已裁剪的图块不重复回写');
});

test('更换选区或提交独立图块时不能沿用笔迹的裁剪结果', t => {
  const drawing = new DrawingEngine(new CanvasDouble());
  silenceEngine(drawing);
  drawing.reset(16, 16);
  drawing.selection = new Uint8ClampedArray(16 * 16).fill(255);
  const writes = t.mock.method(drawing.active.canvas.getContext('2d'), 'putImageData');
  drawing.begin({ x: 8, y: 8 }, { tool: 'pen', brush: 'pencil', size: 2, color: '#123456', opacity: 1 });
  assert.equal(writes.mock.callCount(), 0);
  drawing.recordPixels(drawing.active, new Map(drawing.gesture.tiles));
  assert.equal(writes.mock.callCount(), 1, '独立提交仍应裁剪');
  drawing.selection = new Uint8ClampedArray(16 * 16);
  drawing.end();
  assert.equal(writes.mock.callCount(), 2, '新选区必须在收笔时生效');
});

test('形状和局部变形在提交时仍对图块应用选区', t => {
  const drawing = new DrawingEngine(new CanvasDouble());
  silenceEngine(drawing);
  drawing.reset(16, 16);
  drawing.selection = new Uint8ClampedArray(16 * 16);
  drawing.drawShape = () => {};
  const writes = t.mock.method(drawing.active.canvas.getContext('2d'), 'putImageData');
  for (const tool of ['line', 'triangle', 'warp']) {
    drawing.begin({ x: 1, y: 1 }, { tool, size: 2, opacity: 1 });
    drawing.update({ x: 8, y: 8 });
    const before = writes.mock.callCount();
    drawing.end();
    assert.equal(writes.mock.callCount(), before + 1, tool);
  }
});

test('缓存的对称几何与慢速路径给出完全相同的线段副本', () => {
  for (const mode of ['vertical', 'horizontal', 'four', 'radial']) {
    for (const axes of [2, 8, 16]) {
      const config = normalizeAssistConfig({ enabled: true, mode, axes });
      const center = { x: 960, y: 540 };
      const geometry = { config, center, transforms: assistTransformDescriptors(config, center) };
      const start = { x: 1200, y: 700 }, end = { x: 1300, y: 620 };
      assert.deepEqual(
        assistSegmentCopiesFromGeometry(start, end, geometry),
        assistSegmentCopies(start, end, config, center),
        `${mode} ${axes} 轴的快速路径结果必须与慢速路径一致`,
      );
    }
  }
});

test('渐变画笔的九个颜色停靠点按段缓存并在对称副本间共享', () => {
  const brushesSource = read('src/core/brushes.js');
  const drawingSource = read('src/core/drawing.js');
  assert.match(brushesSource, /export function prepareGradientStops/);
  assert.match(brushesSource, /gradientStopsSignature===signature&&gesture\.gradientStops\?\.length===9/);
  assert.match(drawingSource, /if \(gradientStops\) copy\.gradientStops = gradientStops;/);
});

test('动画播放时静态前缀只合成一次并按帧复用', () => {
  const staticLayer = engine.layers[0];
  const frame = new CanvasDouble(480, 480);
  engine.addLayer('会动的小伙伴', frame, false, { frames: [frame], frameDuration: 120, insertAt: 1 });
  const prefix = engine.scenePrefixFor(true);
  assert.ok(prefix, '动画场景应返回静态前缀缓存');
  assert.equal(prefix.count, 1, '前缀只包含第一个动画图层之下的静态图层');
  engine.render();
  const cached = engine.scenePrefixFor(true);
  assert.equal(cached.canvas, prefix.canvas, '前缀在同一次文档修订内必须复用同一张缓存面');
  assert.ok(engine.metrics.scenePrefixHits >= 1);
  assert.equal(engine.scenePrefixFor(true, staticLayer), null, '在前缀内部绘画时必须绕过缓存避免陈旧像素');
  // 收尾：移除动画图层，恢复静态场景。
  engine.layers.splice(1, 1); engine.activeId = staticLayer.id; engine.changed();
  assert.equal(engine.scenePrefixFor(false), null, '没有动画时不使用前缀路径');
});

test('弹窗背景不再使用 backdrop-filter 模糊', () => {
  for (const file of ['public/styles.css', 'public/playroom.css']) {
    assert.doesNotMatch(read(file), /backdrop-filter:\s*blur/, `${file} 不应保留模糊滤镜`);
  }
});

test('纸面橡皮和变形跨层编辑时逐帧重绘动画下方的内容', () => {
  const frame = new CanvasDouble(20, 20);
  engine.addLayer('动画', frame, false, { frames: [frame], frameDuration: 120 });
  try {
    assert.ok(engine.scenePrefixFor(true));
    for (const kind of ['paper-erase', 'paper-warp']) {
      engine.gesture = { kind, targets: engine.layers.map(layer => ({ layer })) };
      assert.equal(engine.scenePrefixFor(true), null);
    }
    engine.gesture = null;
    assert.ok(engine.scenePrefixFor(true));
  } finally {
    engine.gesture = null;
    engine.layers.pop();
    engine.activeId = engine.layers[0].id;
    engine.changed();
  }
});
