import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPaperGuide } from '../src/ui/paper-guide.js';

function setup(overrides = {}) {
  const label = {};
  const painting = { focus() { this.focused = true; } };
  const undo = {
    querySelector: () => label, setAttribute(name, value) { this[name] = value; }, disabled: true,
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
  return { guide, state, label, undo, painting };
}

test('new paper offers recovery in the toolbar without adding anything to the canvas', async () => {
  const { guide, undo, label } = setup();
  guide.edited();
  await guide.newPaper();
  assert.equal(undo['aria-label'], '找回上一张');
  assert.equal(undo.title, '找回上一张');
  assert.equal(label.textContent, '找回');
  guide.edited();
  assert.equal(undo['aria-label'], '撤销');
  assert.equal(label.textContent, '撤销');
  assert.equal(guide.canRecover, false);
});

test('a new empty canvas is not backed up, and two New taps recover the same drawing', async () => {
  const { guide, state, label, undo, painting } = setup();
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

test('a failed archive leaves the old picture intact and a failed restore is retryable', async () => {
  let full = true;
  const { guide, state } = setup({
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

test('a drawing edited while its predecessor loads cannot be replaced by the old backup', async () => {
  const pending = Promise.withResolvers();
  const { guide, label, state } = setup({ load: () => pending.promise });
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
