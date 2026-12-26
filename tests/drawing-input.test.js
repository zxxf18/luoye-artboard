import test from 'node:test';
import assert from 'node:assert/strict';
import { DrawingEngine } from '../src/core/drawing.js';
import { createPenSettings } from '../src/ui/classic-ui.js';
import { Recorder } from '../src/ui/recording.js';
import { mountDrawingTools } from '../src/platform/drawing-tools.js';
import { mountDrawingInput } from '../src/platform/drawing-input.js';
import { CanvasDouble, silenceEngine, withCanvasDouble } from './helpers/canvas-double.js';

// Use the real layer, stroke and history implementations with synthetic DOM
// events. The paper is twice the displayed width to also exercise mapping.
function drawing(run) {
  return withCanvasDouble(async () => {
    const previousWindow = globalThis.window;
    function control() {
      return Object.assign(new EventTarget(), {
        dataset: {}, children: [], style: { setProperty() {} }, classList: { remove() {} },
        append(child) { this.children.push(child); child.parentElement = this; },
        remove() { this.parentElement.children = this.parentElement.children.filter(item => item !== this); },
        setAttribute(name, value) { this[name] = String(value); },
      });
    }
    const nodes = new Map(), el = id => {
      if (!nodes.has(id)) nodes.set(id, control());
      return nodes.get(id);
    };
    globalThis.document = Object.assign(new EventTarget(), {
      getElementById: el, createElement: tag => tag === 'canvas' ? new CanvasDouble() : control(),
    });
    globalThis.window = new EventTarget();
    const canvas = el('painting');
    let captive, released = 0, layouts = 0;
    Object.assign(canvas, {
      getContext: () => new CanvasDouble().getContext('2d'),
      getBoundingClientRect() { layouts++; return { left: 0, top: 0, width: 64, height: 32 }; },
      focus() {},
      setPointerCapture(id) { captive = id; },
      hasPointerCapture(id) { return captive === id; },
      releasePointerCapture() { captive = undefined; },
    });
    const engine = new DrawingEngine(canvas);
    silenceEngine(engine);
    engine.reset(128, 64);
    engine.paperMode = true;
    el('brush').value = 'pencil';
    el('size').value = 8;
    el('opacity').value = 100;
    el('geometry').options = ['line', 'triangle', 'polygon', 'bezier'].map(value => ({ value }));
    const messages = [], changes = [], toast = message => messages.push(message);
    const tools = mountDrawingTools({
      engine, toast, finishInput: () => input.finish(), switchPenSettings: createPenSettings(el),
      onToolChange: value => changes.push(value),
    });
    const options = { eraserMode: 'hard', selectionShape: 'rect' };
    const input = mountDrawingInput({
      engine, tools, toast, isBusy: () => false, run: fn => fn(), onRelease: () => released++,
      studio: { options: () => options },
      creative: { options: () => ({ radius: 8, filterKind: 'ripple' }) },
      classic: { strokeSize: () => Number(el('size').value), scratchTip: () => 'stars' },
      materials: { options: () => ({}) }, assist: { options: () => ({}) },
    });

    function send(type, x = 1, props = {}, target = canvas) {
      target.dispatchEvent(Object.assign(new Event(type), {
        button: 0, pointerId: 7, pointerType: 'pen', pressure: .65, clientX: x, clientY: 2, ...props,
      }));
    }
    try {
      await run({ send, el, tools, engine, input, canvas, options, messages, changes,
        counts: () => ({ captive, released, layouts }) });
      assert.deepEqual(messages, []);
    } finally {
      input.finish();
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    }
  });
}

test('pixel pen commits the release cell once, ignores a second finger and remains undoable', t =>
  drawing(({ send, el, engine, input, counts }) => {
    el('brush').value = 'pixel-pen';
    const ctx = engine.active.canvas.getContext('2d');
    const ink = t.mock.method(ctx, 'fillRect');
    const restore = t.mock.method(ctx, 'putImageData');
    send('pointermove');
    assert.equal(counts().layouts, 0, 'idle hover should not measure the paper');
    send('pointerdown');
    assert.equal(engine.gesture.options.pressure, .65);
    assert.equal(engine.gesture.options.pointerType, 'pen');
    assert.equal(counts().captive, 7);
    send('pointermove', 60, { pointerId: 9 });
    send('pointerup', 60, { pointerId: 9 });
    assert.equal(input.active, true);
    send('pointerup', 13);
    send('lostpointercapture');
    assert.deepEqual(ink.mock.calls.map(call => call.arguments[0]), [0, 8, 16, 24]);
    assert.deepEqual(counts(), { captive: undefined, released: 1, layouts: 2 });
    assert.equal(engine.history.past.length, 1);
    engine.undo();
    engine.redo();
    assert.equal(restore.mock.callCount(), 2);
    send('pointerdown');
    send('pointercancel', 30);
    assert.equal(engine.history.past.length, 1);
    assert.equal(restore.mock.callCount(), 3);
    assert.equal(input.active, false);
  }));

test('raw samples apply to continuous erasers only and coalesced history is not replayed', t =>
  drawing(({ send, tools, engine, counts, options }) => {
    const update = t.mock.method(engine, 'update');
    const coalesced = { getCoalescedEvents: () => [{ clientX: 3, clientY: 2 }, { clientX: 5, clientY: 2 }] };
    send('pointerdown');
    send('pointerrawupdate', 2);
    send('pointermove', 5, coalesced);
    assert.deepEqual(update.mock.calls.map(call => call.arguments[0].x), [6, 10]);
    assert.equal(counts().layouts, 2, 'one rectangle for down, one for both move samples');
    send('pointerup');
    tools.setTool('eraser');
    for (const mode of ['hard', 'soft', 'rect']) {
      options.eraserMode = mode;
      update.mock.resetCalls();
      send('pointerdown');
      send('pointerrawupdate', 7, coalesced);
      send('pointermove', 7, coalesced);
      send('pointermove', 9, coalesced);
      assert.deepEqual(update.mock.calls.map(call => call.arguments[0].x), mode === 'rect' ? [6, 10, 6, 10] : [6, 10, 14, 18]);
      send('pointercancel');
    }
  }));

test('warp flushes the latest sample on tool change, Escape and cancellation drop it', t =>
  drawing(({ send, tools, engine, input, counts }) => {
    const update = t.mock.method(engine, 'update');
    tools.setTool('warp');
    send('pointerdown');
    send('pointermove', 4);
    send('pointermove', 9);
    tools.setTool('pen');
    assert.deepEqual(update.mock.calls.map(call => call.arguments[0].x), [18]);
    assert.equal(engine.history.past.length, 1);
    tools.setTool('warp');
    for (const abort of [() => input.cancel(), () => send('pointercancel')]) {
      send('pointerdown');
      send('pointermove', 16);
      abort();
      assert.equal(engine.gesture, null);
      assert.equal(input.active, false);
    }
    assert.equal(update.mock.callCount(), 1);
    assert.equal(counts().released, 3);
  }));

test('a filter applies at the clamped release position only, never on a lost pointer', t =>
  drawing(({ send, tools, engine, input, el }) => {
    const apply = t.mock.method(engine, 'applyBoardFilter', () => {});
    const target = el('sheet').children[0];
    tools.setTool('board-filter');
    for (const interrupt of [() => send('pointercancel'), () => send('lostpointercapture'),
      () => window.dispatchEvent(new Event('blur')), () => tools.setTool('picker')]) {
      send('pointerdown');
      assert.equal(target.hidden, false);
      interrupt();
      assert.equal(target.hidden, true);
      assert.equal(input.active, false);
      assert.equal(apply.mock.callCount(), 0);
    }
    tools.setTool('board-filter');
    send('pointerdown');
    send('pointerup', 90, { clientY: -10 });
    assert.deepEqual(apply.mock.calls[0].arguments, ['ripple', { radius: 8, filterKind: 'ripple', x: 128, y: 0 }]);
    assert.equal(input.active, false);
  }));

test('capture failure can finish off-paper, and a late lost capture does not end a new stroke', () =>
  drawing(({ send, canvas, counts, input, engine }) => {
    canvas.setPointerCapture = () => { throw new Error('No capture support'); };
    send('pointerdown');
    send('pointerup', 3, {}, window);
    assert.equal(input.active, false);
    send('pointerdown', 1, { pointerId: 3 });
    send('lostpointercapture');
    assert.equal(input.active, true);
    window.dispatchEvent(new Event('blur'));
    assert.equal(counts().released, 2);
    assert.equal(engine.history.past.length, 2);
  }));

test('tool changes preserve group settings and never publish a failed scratch card', t =>
  drawing(({ tools, engine, el, changes, messages }) => {
    el('opacity').value = 37;
    tools.setTool('triangle');
    el('size').value = 30;
    el('opacity').value = 62;
    tools.setTool('line');
    tools.setTool('stamp');
    assert.equal(el('size').value, 160);
    el('size').value = 100;
    tools.setTool('polygon');
    assert.deepEqual([el('size').value, el('opacity').value], [30, 62]);
    tools.setTool('stamp');
    assert.equal(el('size').value, 100);
    tools.setTool('pen');
    assert.deepEqual([el('size').value, el('opacity').value], [8, 37]);
    const setup = t.mock.method(engine, 'prepareScratchCard', () => { throw new Error('limit'); });
    tools.setTool('scratch');
    assert.equal(messages.pop(), 'limit');
    assert.equal(el('painting').dataset.tool, 'pen');
    assert.equal(changes.at(-1), 'pen');
    setup.mock.restore();
    tools.setTool('scratch');
    assert.equal(tools.getTool(), 'scratch');
    assert.equal(el('painting').dataset.tool, 'scratch');
    assert.equal(el('size').value, 54);
    el('size').value = 84;
    tools.setTool('pen');
    assert.equal(el('size').value, 8);
    tools.setTool('scratch');
    assert.equal(el('size').value, 84);
  }));

test('fractal dragging only previews until release and commits one undoable layer', () =>
  drawing(({ tools, send, input, engine, el }) => {
    const start = engine.layers.length, sheet = el('sheet');
    const overlays = sheet.children.length;
    tools.setTool('fractal');
    send('pointerdown', 10);
    send('pointermove', 10, { clientY: 28 });
    assert.equal(sheet.children.length, overlays + 1);
    assert.equal(engine.layers.length, start);
    send('pointerup', 10, { clientY: 42 });
    assert.equal(sheet.children.length, overlays);
    assert.equal(engine.layers.length, start + 1);
    assert.equal(engine.active.rotation, 90);
    assert.equal(engine.active.width, 160);
    assert.equal(input.active, false);
    engine.undo();
    assert.equal(engine.layers.length, start);
    for (const end of ['pointercancel', 'lostpointercapture', 'switch']) {
      send('pointerdown', 12);
      if (end === 'switch') tools.setTool('pen');
      else send(end);
      assert.equal(engine.layers.length, start);
      assert.equal(sheet.children.length, overlays);
      assert.equal(input.active, false);
    }
  }));

test('scratch tip is independent of brush, width ratio and pen opacity', () =>
  drawing(({ tools, send, engine, el, options }) => {
    el('opacity').value = 12;
    el('brush').value = 'pixel-pen';
    options.ratio = 0.3;
    tools.setTool('scratch');
    send('pointerdown', 12);
    const { scratchTip, opacity, ratio, size, brush } = engine.gesture.options;
    assert.deepEqual([scratchTip, opacity, ratio, size, brush], ['stars', 1, 1, 54, 'pencil']);
    send('pointerup', 50);
    assert.equal(engine.active.role, 'scratch');
  }));

test('drawing a polygon on a placed fractal records the new drawing layer before any vertices', t =>
  drawing(async ({ tools, send, input, engine, messages }) => {
    tools.setTool('fractal');
    send('pointerdown', 12);
    assert.equal(input.active, true);
    send('pointerup', 12);
    assert.equal(engine.active.x, 24);
    assert.equal(input.active, false);
    tools.setTool('polygon');
    t.mock.method(engine, 'serialize', async title => ({ title }));
    const recorder = new Recorder(engine);
    await recorder.start(0, '图形');
    send('pointerdown', 10);
    send('pointerdown', 20);
    const drawingId = engine.activeId;
    assert.equal(engine.path.points.length, 2);
    input.cancel();
    assert.equal(engine.path, null);
    const events = recorder.slots[0].events;
    assert.deepEqual(events.map(event => event.method), ['addLayer', 'addVertex', 'addVertex', 'finishPath']);
    assert.equal(events[0].resultId, drawingId);
    assert.equal(events[1].activeId, drawingId);
  }));

test('picker, stamp preview and tool transition keep the selected color and stop repeat dabs', t =>
  drawing(({ send, tools, engine, el, input }) => {
    t.mock.method(engine, 'sampleColor', () => [0, 255, 18]);
    tools.setTool('picker');
    send('pointerdown', 1, { ctrlKey: true });
    assert.equal(el('background-color').value, '#00ff12');
    assert.equal(tools.getColor(), '#000000');
    tools.setTool('picker');
    send('pointerdown');
    assert.equal(tools.getColor(), '#00ff12');
    assert.equal(tools.getTool(), 'pen');
    assert.equal(input.active, false);
    engine.setStampImages([new CanvasDouble(8, 8)]);
    tools.setTool('stamp');
    send('pointermove', 5);
    assert.deepEqual(engine.stampPreview, { point: { x: 10, y: 4 }, size: 160 });
    t.mock.timers.enable({ apis: ['setInterval'] });
    const repeat = t.mock.method(engine, 'repeatStamp');
    send('pointerdown');
    send('pointerleave', 50, { pointerId: 9 });
    assert.ok(engine.stampPreview, 'a second finger leaving the canvas must not hide the pen preview');
    t.mock.timers.tick(165);
    assert.equal(repeat.mock.callCount(), 1);
    tools.setTool('pen');
    el('size').dispatchEvent(new Event('input'));
    assert.equal(engine.stampPreview, null);
    t.mock.timers.tick(200);
    assert.equal(repeat.mock.callCount(), 1);
    assert.equal(input.active, false);
  }));
