import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPaperGuide } from '../src/ui/paper-guide.js';

function setup(t, overrides = {}) {
  const prior = globalThis.document;
  const local = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (prior === undefined) delete globalThis.document;
    else globalThis.document = prior;
    if (local) Object.defineProperty(globalThis, 'localStorage', local);
    else delete globalThis.localStorage;
  });
  const seen = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: key => seen.get(key), setItem: (key, value) => seen.set(key, value) },
  });
  const hint = { setAttribute() {} }, label = {};
  globalThis.document = Object.assign(new EventTarget(), { createElement: () => hint });
  const painting = Object.assign(new EventTarget(), {
    dataset: { tool: 'pen' }, parentElement: { append() {} },
    setAttribute() {}, removeAttribute() {}, focus() { this.focused = true; },
  });
  const undo = {
    querySelector: () => label, setAttribute() {}, toggleAttribute() {}, disabled: true,
  };
  const state = { backups: [], restored: [], resets: 0 };
  const guide = mountPaperGuide({
    painting, undo,
    backup: async () => {
      const id = 'copy-' + state.backups.length;
      state.backups.push(id);
      return id;
    },
    reset() { state.resets++; guide.edited(); undo.disabled = true; },
    load: async id => ({ project: { id, title: '小鱼', layers: ['蓝色的海'] } }),
    restore: async project => { state.restored.push(project); guide.edited(); },
    ...overrides,
  });
  return { guide, state, hint, label, undo, painting, seen };
}

test('the first stroke dismisses the hint and marks it seen without cancelling input', t => {
  const { hint, painting, seen } = setup(t);
  assert.equal(hint.hidden, false);
  assert.match(hint.innerHTML, /选个颜色/);
  assert.ok(painting.dispatchEvent(new Event('pointerdown', { cancelable: true })));
  assert.equal(hint.hidden, true);
  assert.equal(seen.size, 1);
});

test('a new empty canvas is not backed up, and two New taps recover the same drawing', async t => {
  const { guide, state, label, undo, painting } = setup(t);
  await guide.newPaper();
  assert.equal(guide.canRecover, false);
  guide.edited();
  await guide.newPaper();
  await guide.newPaper();
  assert.deepEqual(state.backups, ['copy-0']);
  assert.equal(label.textContent, '找回');
  assert.equal(undo.disabled, false);
  await guide.recover();
  assert.deepEqual(state.restored, [{ id: 'copy-0', title: '小鱼', layers: ['蓝色的海'] }]);
  assert.equal(label.textContent, '撤销');
  assert.equal(painting.focused, true);
  assert.equal(guide.canRecover, false);
});

test('a failed archive leaves the old picture intact and a failed restore is retryable', async t => {
  let full = true;
  const { guide, state } = setup(t, {
    backup: async () => { if (full) throw Error('full'); return 'id'; },
    load: async () => undefined,
  });
  guide.edited();
  await assert.rejects(guide.newPaper(), /full/);
  assert.equal(state.resets, 0);
  full = false;
  await guide.newPaper();
  await assert.rejects(guide.recover(), /作品不存在/);
  assert.equal(guide.canRecover, true);
});

test('a drawing edited while its predecessor loads cannot be replaced by the old backup', async t => {
  const pending = Promise.withResolvers();
  const { guide, label, state } = setup(t, { load: () => pending.promise });
  guide.edited();
  await guide.newPaper();
  const restore = guide.recover();
  guide.edited();
  pending.resolve({ project: { title: 'old' } });
  await restore;
  assert.equal(label.textContent, '撤销');
  assert.equal(guide.canRecover, false);
  assert.deepEqual(state.restored, []);
});
