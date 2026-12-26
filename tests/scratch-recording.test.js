import test from 'node:test';
import assert from 'node:assert/strict';
import { DrawingEngine } from '../src/core/drawing.js';
import { Recorder, validateRecording } from '../src/ui/recording.js';
import { mountRecorder } from '../src/ui/recorder-ui.js';
import { CanvasDouble, silenceEngine, withCanvasDouble } from './helpers/canvas-double.js';

// Keep real project and recording validation in the loop. The canvas double
// has no PNG codec, so supply a fixed 1x1 image for both snapshot APIs.
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS5kAAAAASUVORK5CYII=';
function withRecorder(t, run) {
  return withCanvasDouble(async () => {
    const { FileReader, Image } = globalThis;
    t.after(() => {
      if (FileReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = FileReader;
      if (Image === undefined) delete globalThis.Image; else globalThis.Image = Image;
    });
    globalThis.FileReader = class {
      readAsDataURL(data) { this.result = data; this.onload(); }
    };
    globalThis.Image = class {
      width = 1;
      height = 1;
      set src(value) { assert.equal(value, png); this.onload(); }
    };
    class SnapshotCanvas extends CanvasDouble {
      toBlob(done) { done(this.toDataURL()); }
      toDataURL() { assert.deepEqual([this.width, this.height], [1, 1]); return png; }
    }
    document.createElement = () => new SnapshotCanvas();
    const engine = new DrawingEngine(new CanvasDouble(), () => {});
    silenceEngine(engine);
    engine.reset(1, 1);
    engine.paperMode = true;
    return run(engine, new Recorder(engine));
  });
}

function scratch(engine) {
  engine.begin({ x: 0, y: 0 }, { tool: 'scratch', color: '#123456', size: 1, opacity: 1 });
  engine.update({ x: 1, y: 1 });
  engine.end();
}

function reopen(recorder) {
  recorder.stop();
  const file = JSON.parse(JSON.stringify(recorder.export()));
  assert.equal(file.version, 1);
  recorder.import(file);
  return file.slots[0].events;
}

test('scratch strokes on an existing cover survive export, import and replay', t => withRecorder(t, async (engine, recorder) => {
  const cover = engine.prepareScratchCard();
  await recorder.start(0, '刮刮画');
  scratch(engine);
  const events = reopen(recorder);
  assert.equal(events[0].activeId, cover.id);
  const replay = await recorder.replay(0, Infinity, new CanvasDouble());
  assert.equal(replay.layers.at(-1).id, cover.id);
  assert.equal(replay.operations.at(-1).type, 'scratch');
}));

test('replay tracks scratch layers, recoloring, resetting and removal while recording', t => withRecorder(t, async (engine, recorder) => {
  const artwork = engine.activeId;
  await recorder.start(0, '刮刮画');
  const cover = engine.prepareScratchCard();
  const layerIds = engine.layers.map(layer => layer.id);
  scratch(engine);
  engine.setScratchStyle({ color: '#543210', baseMode: 'rainbow' });
  engine.resetScratchCard();
  const resetStep = recorder.slots[0].events.length;
  engine.removeScratchCard();
  const removedStep = recorder.slots[0].events.length;
  scratch(engine);
  scratch(engine);
  const events = reopen(recorder);
  assert.equal(events[resetStep - 1].method, 'resetScratchCard');
  const preview = new CanvasDouble();
  const reset = await recorder.replay(0, resetStep, preview);
  assert.deepEqual(reset.layers.map(layer => layer.id), layerIds);
  assert.deepEqual(reset.layers.at(-1).scratchStyle, cover.scratchStyle);
  const removed = await recorder.replay(0, removedStep, preview);
  assert.deepEqual(removed.layers.map(layer => layer.id), [artwork]);
  const resumed = await recorder.replay(0, Infinity, preview);
  assert.deepEqual(resumed.layers.map(layer => layer.role), ['scratch-base', undefined, 'scratch']);
  assert.deepEqual(resumed.layers.map(layer => layer.id), engine.layers.map(layer => layer.id));
}));

test('recorded scratch style cannot be attached to unrelated layers or invoke arbitrary actions', t => withRecorder(t, async (engine, recorder) => {
  await recorder.start(0, '刮刮画');
  engine.createScratchCard();
  scratch(engine);
  engine.setScratchStyle({ baseMode: 'transparent', baseColor: '', baseSecondaryColor: '' });
  reopen(recorder);
  const file = recorder.export();
  const events = file.slots[0].events;
  const layer = events.find(event => event.method === 'addLayer' && event.args[3].role === 'scratch');
  const replay = await recorder.replay(0, Infinity, new CanvasDouble());
  assert.equal(replay.layers.at(-1).scratchStyle.baseMode, 'transparent');
  layer.args[3].role = 'background';
  assert.throws(() => validateRecording(file), /图层参数|刮刮画/);
  layer.args[3].role = 'scratch';
  const event = events.at(-1);
  for (const style of [null, [], { color: 1 }, { baseMode: 'other' }, { unrelated: true }]) {
    event.args = [style];
    assert.throws(() => validateRecording(file), /刮刮画/);
  }
  event.method = 'removeScratchCard';
  event.args = ['unexpected'];
  assert.throws(() => validateRecording(file), /录像操作/);
  event.method = 'restore';
  assert.throws(() => validateRecording(file), /录像操作/);
}));

test('recording autosave reports synchronous export errors and retains the previous draft', t => withCanvasDouble(async () => {
  const engine = new DrawingEngine(new CanvasDouble(), () => {});
  silenceEngine(engine);
  const parent = { append() {} };
  document.body = parent;
  document.querySelector = () => parent;
  document.getElementById = () => ({ value: '0' });
  document.createElement = () => ({ addEventListener() {} });
  let autosave;
  t.mock.method(globalThis, 'setTimeout', fn => { autosave = fn; });
  const errors = [], saved = [];
  const recorder = mountRecorder({
    engine, toast: message => errors.push(message),
    storage: { readRecordingDraft: async () => null, writeRecordingDraft: async data => saved.push(data) },
  });
  recorder.slots[0] = { events: [] };
  recorder.onState();
  await autosave();
  assert.match(errors[0], /工程/);
  assert.equal(saved.length, 0);
  await assert.rejects(recorder.flush(), /工程/);
  recorder.slots[0] = null;
  await recorder.flush();
  assert.equal(saved.length, 1);
}));

test('scratch replay keeps the palette of its recording, including old gold cards', t => withRecorder(t, async (engine, recorder) => {
  await recorder.start(0, '刮刮画');
  engine.prepareScratchCard();
  engine.setScratchStyle({ baseMode: 'aurora' });
  engine.setScratchStyle({ baseMode: 'sunset' });
  reopen(recorder);
  const replay = async count => (await recorder.replay(0, count, new CanvasDouble())).layers.at(-1).scratchStyle;
  assert.equal((await replay(1)).baseMode, 'rainbow');
  assert.equal((await replay(2)).baseMode, 'aurora');
  assert.equal((await replay(3)).baseMode, 'sunset');
  const legacy = structuredClone(recorder.export());
  delete legacy.slots[0].scratchPalette;
  recorder.import(legacy);
  const gold = await replay(1);
  assert.equal(gold.color, '#c99559');
  assert.equal(gold.baseMode, 'solid');
  assert.equal(gold.baseColor, '#fffdf8');
}));

test('new pen strokes stay visible above the foil, including on replay', t => withRecorder(t, async (engine, recorder) => {
  const cover = engine.prepareScratchCard();
  await recorder.start(0, '刮刮画');
  engine.ensureDrawingLayer();
  const ink = engine.active;
  engine.begin({ x: 0, y: 0 }, { tool: 'pen', brush: 'pencil', size: 1, color: '#334455', opacity: 1 });
  engine.end();
  assert.notEqual(cover.id, ink.id);
  assert.equal(engine.layers.at(-1), ink);
  assert.equal(engine.ensureDrawingLayer(), ink);
  const events = reopen(recorder);
  assert.deepEqual(events.map(event => event.method), ['addLayer', 'stroke']);
  const replay = await recorder.replay(0, Infinity, new CanvasDouble());
  assert.deepEqual(replay.layers.map(layer => layer.id), engine.layers.map(layer => layer.id));
  engine.prepareScratchCard();
  assert.equal(engine.layers.at(-1), cover);
  engine.undo();
  assert.equal(engine.layers.at(-1), ink);
  engine.removeScratchCard();
  assert.equal(engine.layers.at(-1), ink);
}));
