import test from 'node:test';
import assert from 'node:assert/strict';
import { documentHeader } from '../src/core/document.js';
import { mountRecorder } from '../src/ui/recorder-ui.js';

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS5kAAAAASUVORK5CYII=';
const layer = { id: 'a', name: '画', width: 1, height: 1, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, visible: true, image };
const base = { ...documentHeader(1, 1), title: '画画', width: 1, height: 1, layers: [layer] };
const event = { method: 'selectAll', activeId: 'a', args: [], time: 1 };
const recording = { format: 'luoye-recording', version: 1, slots: [{ base, events: [event] }, null, null, null, null] };

async function setup(t, overrides = {}) {
  const previous = globalThis.document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const controls = new Map(), writes = [], messages = [];
  function el(id) {
    if (!controls.has(id)) controls.set(id, { value: '0', focus() { this.focused = true; } });
    return controls.get(id);
  }
  let prompt = Promise.withResolvers();
  async function choose(value) {
    const dialog = await prompt.promise;
    prompt = Promise.withResolvers();
    dialog.close(value);
    return dialog.reason.textContent;
  }
  class Dialog extends EventTarget {
    reason = {};
    querySelector(selector) { return selector === 'p' ? this.reason : null; }
    showModal() {
      this.open = true;
      if (this.id === 'record-exit-dialog') prompt.resolve(this);
    }
    close(value) {
      this.open = false;
      this.returnValue = value;
      this.dispatchEvent(new Event('close'));
    }
    remove() { controls.delete(this.id); }
  }
  const parent = { append(node) { controls.set(node.id, node); } };
  globalThis.document = {
    body: parent, querySelector: () => parent, getElementById: el,
    createElement: tag => tag === 'dialog' ? new Dialog() : {},
  };
  const engine = {
    begin() {}, update() {}, end() {}, repeatStamp() {}, undo() {}, redo() {}, reset() {}, restore() {},
    finishPath() {}, serialize: async () => base,
  };
  const recorder = mountRecorder({
    engine, run: fn => fn(), toast: message => messages.push(message),
    storage: {
      readRecordingDraft: async () => ({ recording, revision: null }),
      writeRecordingDraft: async (data, revision) => {
        writes.push({ data, revision });
        return { revision: String(writes.length) };
      },
      ...overrides,
    },
  });
  await el('recordings').onclick();
  return { recorder, el, writes, messages, choose };
}

test('hydrating a legacy recording, switching slots and closing leave the shared draft untouched', async t => {
  const { recorder, el, writes } = await setup(t);
  assert.deepEqual(recorder.export(), recording);
  el('record-slot').value = '2';
  el('record-slot').onchange();
  el('record-close').onclick();
  recorder.stop();
  recorder.truncate(0, 1);
  await recorder.flush();
  assert.equal(writes.length, 0);
  assert.equal(recorder.ensureSavedForClose(), true);

  recorder.truncate(0, 0);
  await recorder.flush();
  recorder.import(recording);
  await Promise.all([recorder.flush(), recorder.flush()]);
  assert.deepEqual(writes.map(({ data, revision }) => [data.slots[0].events.length, revision]), [[0, null], [1, '1']]);
});

test('edits made during a pending save use the committed revision and a separate event list', async t => {
  const started = Promise.withResolvers(), first = Promise.withResolvers();
  const writes = [];
  const { recorder } = await setup(t, {
    writeRecordingDraft: async (data, revision) => {
      writes.push({ data, revision });
      started.resolve();
      return writes.length === 1 ? first.promise : { revision: 'two' };
    },
  });
  await recorder.start(1, '花朵');
  const pending = recorder.flush();
  await started.promise;
  recorder.add(event);
  const next = recorder.flush();
  first.resolve({ revision: 'one' });
  await Promise.all([pending, next]);
  assert.deepEqual(writes.map(({ data, revision }) => [data.slots[1].events.length, revision]), [[0, null], [1, 'one']]);
});

test('a stale window warns once, allows export and never overwrites the winning recording on close', async t => {
  const attempts = [];
  let exported;
  const { recorder, el, messages } = await setup(t, {
    readRecordingDraft: async () => ({ recording, revision: 'old' }),
    writeRecordingDraft: async (_, revision) => { attempts.push(revision); return { conflict: true }; },
    deliverFile: async (_, mime, content) => { exported = JSON.parse(content); return '文件已保存'; },
  });
  recorder.truncate(0, 0);
  await recorder.flush();
  recorder.import(recording);
  await recorder.flush();
  assert.deepEqual(attempts, ['old']);
  assert.equal(messages.length, 1);
  assert.match(el('record-draft-warning').textContent, /另一个窗口.*导出/);
  await el('record-export').onclick();
  assert.deepEqual(exported, recording);
});

test('discard skips queued changes and waits for in-flight transactions, including rejected saves', async t => {
  const started = Promise.withResolvers(), first = Promise.withResolvers();
  let attempts = 0;
  const { recorder, choose } = await setup(t, {
    writeRecordingDraft: async () => { attempts++; started.resolve(); return first.promise; },
  });
  recorder.truncate(0, 0);
  const pending = recorder.flush();
  await started.promise;
  recorder.import(recording);
  const next = recorder.flush();
  const discard = recorder.cancelPendingSave();
  first.reject(new Error('full'));
  await assert.rejects(pending, /录像草稿保存失败/);
  await Promise.all([next, discard]);
  await recorder.flush();
  assert.equal(attempts, 1);
  // If clearing the database failed, the user can still revisit the recording.
  const retry = recorder.ensureSavedForClose();
  await choose('export');
  assert.equal(await retry, false);
  assert.equal(attempts, 2);
});

test('reading an unavailable draft does not let a later import silently replace it', async t => {
  const { recorder, el, messages, writes } = await setup(t, {
    readRecordingDraft: async () => { throw new Error('unavailable'); },
  });
  recorder.import(recording);
  await recorder.flush();
  assert.equal(writes.length, 0);
  assert.match(messages[0], /读取失败/);
  assert.match(el('record-draft-warning').textContent, /导出/);
  assert.deepEqual(recorder.export(), recording);
});

test('conflict detected during close offers export, cancellation and permission for one attempt only', async t => {
  let attempts = 0, outcome = '已取消保存';
  const { recorder, el, choose } = await setup(t, {
    writeRecordingDraft: async () => { attempts++; return { conflict: true }; },
    deliverFile: async () => outcome,
  });
  recorder.truncate(0, 0);
  el('record-close').onclick();
  const first = recorder.ensureSavedForClose();
  assert.match(await choose('export'), /另一个窗口/);
  assert.equal(await first, false);
  assert.equal(el('recording-dialog').open, true);
  assert.equal(el('record-export').focused, true);

  await el('record-export').onclick();
  const second = recorder.ensureSavedForClose();
  await choose('discard');
  assert.equal(await second, true);
  const retry = recorder.ensureSavedForClose();
  await choose('cancel');
  assert.equal(await retry, false);

  outcome = '文件已保存';
  await el('record-export').onclick();
  assert.equal(await recorder.ensureSavedForClose(), true);
  recorder.import(recording);
  const edited = recorder.ensureSavedForClose();
  await choose('export');
  assert.equal(await edited, false);
  assert.equal(attempts, 1);
});

test('storage failure during close allows leaving, returning, or retrying the pending edit', async t => {
  let full = true;
  const { recorder, choose } = await setup(t, {
    writeRecordingDraft: async () => {
      if (full) throw new Error('full');
      return { revision: 'saved' };
    },
  });
  recorder.truncate(0, 0);
  const first = recorder.ensureSavedForClose();
  assert.match(await choose('discard'), /保存失败/);
  assert.equal(await first, true);
  const retry = recorder.ensureSavedForClose();
  await choose('cancel');
  assert.equal(await retry, false);
  full = false;
  assert.equal(await recorder.ensureSavedForClose(), true);
  assert.equal(recorder.ensureSavedForClose(), true);
});

test('a late export completion only covers the version written to the file', async t => {
  const exportResult = Promise.withResolvers();
  const { recorder, el, choose } = await setup(t, {
    writeRecordingDraft: async () => ({ conflict: true }),
    deliverFile: async () => exportResult.promise,
  });
  recorder.truncate(0, 0);
  const pending = el('record-export').onclick();
  recorder.import(recording);
  exportResult.resolve('文件已保存');
  await pending;
  const close = recorder.ensureSavedForClose();
  await choose('export');
  assert.equal(await close, false);
});
