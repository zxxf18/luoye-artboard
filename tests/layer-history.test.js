import test from 'node:test';
import assert from 'node:assert/strict';
import { DrawingEngine } from '../src/core/drawing.js';
import { CanvasDouble, silenceEngine, withCanvasDouble } from './helpers/canvas-double.js';

const edits = {
  'merge to bottom': engine => engine.mergeToBottom(),
  'clear animations': engine => engine.clearAnimated(),
  'paper filter': engine => engine.applyBoardFilter('ripple', { radius: 5 }),
  'animated stamp': engine => {
    engine.setFairyGroups([{ frames: [new CanvasDouble()], frameDuration: 100 }], 'dynamic');
    engine.begin({ x: 8, y: 8 }, { tool: 'stamp', size: 8, opacity: 1 });
    engine.end();
  },
};

function checkStack(engine, expected, active) {
  assert.deepEqual(engine.layers.map(layer => layer.id), expected.map(layer => layer.id));
  expected.forEach((layer, index) => assert.equal(engine.layers[index], layer));
  assert.equal(engine.active, active);
}

for (const [name, edit] of Object.entries(edits)) {
  test(`${name} history survives inserting layers after commit and redo`, () => withCanvasDouble(() => {
    const engine = new DrawingEngine(new CanvasDouble(), () => {});
    silenceEngine(engine);
    engine.reset(16, 16);
    engine.paperMode = true;
    const frame = new CanvasDouble();
    const extra = name === 'clear animations' ? { frames: [frame], frameDuration: 100 } : {};
    const top = engine.addLayer('top', frame, true, extra);
    const before = engine.layers.slice();
    const deleted = engine.addLayer('deleted');
    engine.removeActive();
    edit(engine);
    const after = engine.layers.slice(), active = engine.active;

    // Adding a layer and undoing a deletion both splice the live list in place.
    // Neither edit should be reflected in the snapshots on either side.
    for (let cycle = 0; cycle < 2; cycle++) {
      const added = engine.addLayer('added');
      engine.undo();
      checkStack(engine, after, active);
      engine.undo();
      checkStack(engine, before, top);
      engine.undo();
      checkStack(engine, [...before, deleted], deleted);
      engine.redo();
      checkStack(engine, before, top);
      engine.redo();
      checkStack(engine, after, active);
      engine.redo();
      checkStack(engine, [...after, added], added);
      engine.undo();
    }
  }));
}
