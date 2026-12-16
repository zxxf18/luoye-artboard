import test from 'node:test';
import assert from 'node:assert/strict';
import { mountGallery } from '../src/ui/gallery-ui.js';
import { galleryMetadata } from '../src/core/storage-format.js';
import { CanvasDouble } from './helpers/canvas-double.js';

const drawing = (id, deletedAt = null) => ({ id, project: { title: id }, folder: '我的作品', updatedAt: 1, deletedAt });

function galleryFixture(t, records = [], overrides = {}) {
  const prior = globalThis.document;
  t.after(() => {
    if (prior === undefined) delete globalThis.document;
    else globalThis.document = prior;
  });
  const controls = new Map();
  function element(tag) {
    if (tag === 'canvas') return new CanvasDouble();
    const attributes = new Map();
    return {
      tag, value: '', dataset: {}, children: [], parentElement: { dataset: {} },
      append(...nodes) { this.children.push(...nodes); },
      prepend(node) { this.children.unshift(node); },
      replaceChildren(...nodes) { this.children = nodes; },
      set innerHTML(markup) { this.markup = markup; this.children = []; },
      setAttribute(key, value) { attributes.set(key, value); },
      hasAttribute(key) { return attributes.has(key); },
      removeAttribute(key) { attributes.delete(key); },
      querySelector(selector) {
        if (selector.startsWith('#') && !this.markup.includes(`id="${selector.slice(1)}"`)) return null;
        if (!controls.has(selector)) controls.set(selector, element(selector));
        return controls.get(selector);
      },
      showModal() { this.open = true; },
      close() { this.open = false; },
      focus() { document.activeElement = this; },
      scrollIntoView() { document.lastScrolled = this; },
    };
  }
  const header = element('header');
  globalThis.document = {
    body: element('body'), documentElement: { lang: 'zh-CN' },
    createElement: element, querySelector: () => header,
  };
  const writes = [], errors = [], restored = [], titles = [];
  const storage = {
    galleryList: async () => records.map(galleryMetadata),
    galleryPut: async item => { records.push(item); },
    galleryGet: async id => records.find(item => item.id === id),
    galleryTrash: async (id, deletedAt) => { records.find(item => item.id === id).deletedAt = deletedAt; },
    writeDraft: async project => { writes.push(project); },
    ...overrides,
  };
  const gallery = mountGallery({
    storage, getTitle: () => '新作品', setTitle: title => titles.push(title), toast() {},
    engine: {
      width: 320, height: 240, end() {}, paint() {},
      serialize: async title => ({ title }), restore: async project => {
        if (project.unreadable) throw Error('unreadable');
        restored.push(project);
      },
    },
    run: async action => {
      try { await action(); } catch (error) { errors.push(error); }
    },
  });
  const dialog = document.body.children[0];
  const get = id => dialog.querySelector('#gallery-' + id);
  const trash = get('trash');
  return {
    gallery, records, writes, errors, restored, titles, dialog, trash,
    open: () => header.children[0].onclick(),
    switchTrash(checked) { trash.checked = checked; return trash.onchange(); },
    submit: () => dialog.querySelector('form').onsubmit({ preventDefault() {} }),
    list: get('items'), status: get('status'), undo: get('undo'), folder: get('folder'),
    actions: (index = 0) => get('items').children[index].children[1].children[2].children,
  };
}

test('saving from trash reveals the committed drawing and makes it the keyboard starting point', async t => {
  const ui = galleryFixture(t, [drawing('原作'), drawing('旧画', 50)]);
  await ui.open();
  await ui.switchTrash(true);
  ui.folder.value = '  一起去看星星  ';
  await ui.submit();
  assert.deepEqual(ui.errors, []);
  assert.equal(ui.trash.checked, false);
  assert.equal(ui.list.children.length, 2);
  assert.equal(ui.records.at(-1).folder, '一起去看星星');
  assert.equal(ui.status.textContent, '作品已保存在画夹');
  const card = ui.list.children[0];
  assert.equal(card.children[1].children[0].textContent, '新作品');
  assert.equal(document.activeElement, card);
  assert.equal(document.lastScrolled, card);
});

test('moving a drawing to trash focuses undo and restores the same drawing with one action', async t => {
  const ui = galleryFixture(t, [drawing('小花'), drawing('星星')]);
  await ui.open();
  await ui.actions(1)[1].onclick();
  assert.deepEqual(ui.errors, []);
  assert.ok(ui.records[1].deletedAt);
  assert.equal(ui.list.children.length, 1);
  assert.equal(ui.status.textContent, '作品已移到回收站');
  assert.equal(ui.undo.hidden, false);
  assert.equal(document.activeElement, ui.undo);
  await ui.undo.onclick();
  assert.equal(ui.records[1].deletedAt, null);
  assert.equal(ui.status.textContent, '作品已恢复到画夹');
  assert.equal(ui.undo.hidden, true);
  assert.equal(document.activeElement, ui.list.children[1]);
  assert.equal(ui.list.children.length, 2);
});

test('a failed undo keeps the recovery action available and propagates the error to the shell', async t => {
  const item = drawing('星星');
  const failure = new Error('画夹更新失败，请重试。');
  let failRestore = true;
  const ui = galleryFixture(t, [item], {
    async galleryTrash(id, deletedAt) {
      if (!deletedAt && failRestore) throw failure;
      item.deletedAt = deletedAt;
    },
  });
  await ui.open();
  await ui.actions()[1].onclick();
  await ui.undo.onclick();
  assert.deepEqual(ui.errors, [failure]);
  assert.equal(ui.status.textContent, failure.message);
  assert.equal(ui.status.parentElement.dataset.state, 'error');
  assert.equal(ui.undo.hidden, false);
  assert.equal(ui.list.children.length, 0);
  failRestore = false;
  await ui.undo.onclick();
  assert.equal(item.deletedAt, null);
  assert.equal(ui.list.children.length, 1);
});

test('missing or broken thumbnails leave a usable card, including a manual restore from trash', async t => {
  const ui = galleryFixture(t, [drawing('没有预览'), { ...drawing('坏预览', 1), thumbnail: 'broken' }]);
  await ui.open();
  assert.equal(ui.list.children[0].children[0].children.length, 0);
  await ui.switchTrash(true);
  const preview = ui.list.children[0].children[0];
  assert.equal(preview.children[0].src, 'broken');
  preview.children[0].onerror();
  assert.equal(preview.children.length, 0);
  await ui.actions()[0].onclick();
  assert.equal(ui.trash.checked, false);
  assert.equal(document.activeElement, ui.list.children[1]);
  await ui.actions(1)[0].onclick();
  assert.deepEqual(ui.errors, []);
  assert.deepEqual(ui.restored, [ui.records[1].project]);
  assert.deepEqual(ui.titles, ['坏预览']);
  assert.equal(ui.dialog.open, false);
});

test('failed save keeps the trash view unchanged and reports the error in the open dialog', async t => {
  const failure = new Error('画夹保存失败，请重试。');
  const ui = galleryFixture(t, [drawing('回收站作品', 1)], {
    async galleryPut() { throw failure; },
  });
  await ui.open();
  await ui.switchTrash(true);
  await ui.submit();
  assert.equal(ui.dialog.open, true);
  assert.equal(ui.trash.checked, true);
  assert.deepEqual(ui.errors, [failure]);
  assert.equal(ui.status.textContent, failure.message);
  assert.equal(ui.status.parentElement.dataset.state, 'error');
  assert.equal(ui.list.children.length, 1);
  await assert.rejects(ui.gallery.backup(), failure);
});

test('backup resolves with the exact id stored by galleryPut, after writing the current draft', async t => {
  const ui = galleryFixture(t);
  const id = await ui.gallery.backup();
  assert.ok(id);
  assert.equal(ui.records[0].id, id);
  assert.equal(ui.records[0].folder, '自动保留');
  assert.deepEqual(ui.writes, [ui.records[0].project]);
});

test('opening an unreadable auto-archive falls back to the same window’s previous snapshot', async t => {
  const saved = { ...drawing('last'), project: { unreadable: true }, fallbackKey: 'gallery-fallback:last' };
  const older = { title: 'older' };
  const ui = galleryFixture(t, [saved], {
    async galleryFallback(id) {
      assert.equal(id, 'last');
      return older;
    },
  });
  await ui.open();
  await ui.actions()[0].onclick();
  assert.deepEqual(ui.errors, []);
  assert.deepEqual(ui.restored, [older]);
  assert.deepEqual(ui.titles, ['older']);
  assert.equal(ui.dialog.open, false);
});
