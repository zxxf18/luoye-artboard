import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftAutosave } from '../src/platform/draft-autosave.js';

function setup(t, overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { revision: 1, drawing: false, snapshots: 0, writes: [], messages: [] };
  const autosave = createDraftAutosave({
    revision: () => state.revision,
    drawing: () => state.drawing,
    snapshot: async () => ++state.snapshots,
    write: async (project, { revision }) => state.writes.push({ project, revision }),
    onSaved: () => state.messages.push('saved'),
    onError: error => state.messages.push(error.message),
    ...overrides,
  });
  return { state, autosave, tick: ms => t.mock.timers.tick(ms) };
}

test('holding a stroke defers snapshots until 900 ms after release without polling', async t => {
  const { autosave, state, tick } = setup(t);
  state.drawing = true;
  autosave.schedule();
  tick(5000);
  assert.equal(state.snapshots, 0);
  state.drawing = false;
  tick(5000);
  assert.equal(state.snapshots, 0);
  autosave.release();
  tick(899);
  assert.equal(state.snapshots, 0);
  tick(1);
  await autosave.flush();
  assert.deepEqual(state.writes, [{ project: 1, revision: 1 }]);
  assert.deepEqual(state.messages, ['saved']);
});

test('a background flush captures the latest revision once, even after rapid edits', async t => {
  const { state, autosave, tick } = setup(t);
  autosave.schedule();
  tick(800);
  state.revision++;
  autosave.schedule();
  tick(200);
  assert.equal(state.snapshots, 0);
  await autosave.flush();
  tick(1000);
  assert.deepEqual(state.writes, [{ project: 1, revision: 2 }]);
});

test('discard prevents a slow snapshot from resurrecting an abandoned draft', async t => {
  const snapshot = Promise.withResolvers();
  const { state, autosave, tick } = setup(t, { snapshot: () => snapshot.promise });
  autosave.schedule();
  tick(900);
  const discard = autosave.cancel();
  snapshot.resolve('old');
  await discard;
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.messages, []);
});

test('late failures cannot replace the status of a more recent edit, failed writes can retry', async t => {
  const first = Promise.withResolvers();
  let calls = 0;
  const { state, autosave } = setup(t, {
    write: async () => {
      calls++;
      if (calls === 1) return first.promise;
      if (calls === 2) throw new Error('full');
    },
  });
  autosave.schedule();
  const pending = autosave.flush();
  await Promise.resolve();
  state.revision++;
  autosave.schedule();
  first.reject(new Error('old'));
  await pending;
  assert.deepEqual(state.messages, []);
  await autosave.flush();
  autosave.schedule();
  await autosave.flush();
  assert.deepEqual(state.messages, ['full', 'saved']);
});

test('backgrounding retries a failed write once without waiting for another stroke', async t => {
  let calls = 0;
  const { autosave, state, tick } = setup(t, {
    write: async () => { if (++calls === 1) throw Error('unavailable'); },
  });
  autosave.schedule();
  await autosave.flush();
  tick(60000);
  assert.equal(calls, 1);
  await autosave.flush();
  await autosave.flush();
  assert.equal(calls, 2);
  assert.deepEqual(state.messages, ['unavailable', 'saved']);
});
