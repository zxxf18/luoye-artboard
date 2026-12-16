import { makeCanvas } from '../core/engine.js';
import { galleryMetadata } from '../core/storage-format.js';
import { openDialog } from './dialog-focus.js';
import { hasUICopy } from './i18n.js';
import { playfulIcon } from './playful-icons.js';

function galleryPreview(thumbnail) {
  const preview = document.createElement('span');
  preview.className = 'gallery-preview';
  preview.setAttribute('aria-hidden', 'true');
  const placeholder = () => { preview.innerHTML = playfulIcon('new-paper'); };
  if (!thumbnail) {
    placeholder();
  } else {
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.onerror = placeholder;
    image.src = thumbnail;
    preview.append(image);
  }
  return preview;
}

// Persistence is a platform capability supplied by the app shell.
export function mountGallery({ engine, run, toast, getTitle, setTitle, storage }) {
  const button = document.createElement('button');
  button.id = 'gallery';
  button.type = 'button';
  button.textContent = '我的画夹';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'gallery-dialog');
  document.querySelector('.header-actions').prepend(button);

  const dialog = document.createElement('dialog');
  dialog.id = 'gallery-dialog';
  dialog.className = 'gallery-dialog';
  dialog.setAttribute('aria-labelledby', 'gallery-title');
  dialog.innerHTML = `
    <div class="gallery-heading">
      <h2 id="gallery-title">我的画夹</h2>
      <button type="button" id="gallery-close" aria-label="关闭">×</button>
    </div>
    <p class="gallery-note">作品保存在这台设备。重要作品还请保存为工程文件。</p>
    <form class="gallery-save-controls">
      <label for="gallery-folder">画夹名称
        <input id="gallery-folder" placeholder="我的作品" maxlength="60">
      </label>
      <button type="submit" id="gallery-save" class="primary">保存一份到画夹</button>
    </form>
    <section class="gallery-collection" aria-labelledby="gallery-items-heading">
      <div class="gallery-list-heading">
        <h3 id="gallery-items-heading">已保存的作品</h3>
        <label><input id="gallery-trash" type="checkbox" aria-controls="gallery-items gallery-empty">查看回收站</label>
      </div>
      <div class="gallery-feedback">
        <span id="gallery-status" role="status" aria-atomic="true"></span>
        <button type="button" id="gallery-undo" aria-describedby="gallery-status" hidden>${playfulIcon('undo')}<span>撤销</span></button>
      </div>
      <p id="gallery-empty" class="gallery-empty" role="status" hidden></p>
      <ul id="gallery-items" class="gallery-items" role="list" hidden></ul>
    </section>`;
  document.body.append(dialog);

  const { galleryList, galleryPut, galleryGet, galleryFallback, galleryTrash, writeDraft } = storage;
  const folderInput = dialog.querySelector('#gallery-folder');
  const trashToggle = dialog.querySelector('#gallery-trash');
  const itemsList = dialog.querySelector('#gallery-items');
  const itemsHeading = dialog.querySelector('#gallery-items-heading');
  const empty = dialog.querySelector('#gallery-empty');
  const status = dialog.querySelector('#gallery-status');
  const undo = dialog.querySelector('#gallery-undo');
  let undoId, inTrash = false;
  let items = [];

  function feedback(message = '', error = false) {
    status.textContent = message;
    status.parentElement.dataset.state = message ? (error ? 'error' : 'success') : '';
    undo.hidden = !undoId;
    if (message && dialog.open) status.scrollIntoView({ block: 'nearest' });
  }

  function runInGallery(action) {
    return run(async () => {
      dialog.setAttribute('aria-busy', 'true');
      try {
        await action();
      } catch (error) {
        trashToggle.checked = inTrash;
        feedback(error.message && hasUICopy(error.message) ? error.message : '操作没有完成，请重试。', true);
        // Keep the shell's error reporting, including when the child already closed the dialog.
        throw error;
      } finally {
        dialog.removeAttribute('aria-busy');
      }
    });
  }

  async function openDrawing(id) {
    const saved = await galleryGet(id);
    if (!saved) throw new Error('作品不存在');
    await backup();
    let project = saved.project;
    try {
      await engine.restore(project);
    } catch (error) {
      if (!saved.fallbackKey) throw error;
      project = await galleryFallback(id);
      if (!project) throw error;
      await engine.restore(project);
    }
    setTitle(project.title);
    dialog.close();
    toast(project === saved.project ? '画夹作品已打开' : '已恢复上一份可用草稿');
  }

  async function moveDrawing(id, toTrash) {
    const deletedAt = toTrash ? Date.now() : null;
    await galleryTrash(id, deletedAt);
    // Update only after the transaction commits. A second read failure must not
    // disguise a successful write or take away the undo action.
    items = items.map(item => item.id === id ? { ...item, deletedAt } : item);
    undoId = toTrash ? id : null;
    feedback(toTrash ? '作品已移到回收站' : '作品已恢复到画夹');
    render(false, toTrash ? null : id);
    if (toTrash && dialog.open) undo.focus();
  }

  function renderCard(item, trash) {
    const card = document.createElement('li');
    card.className = 'gallery-card';
    const name = document.createElement('strong');
    name.textContent = item.title;
    if (!['我的奇妙世界', '我的画', '未命名作品'].includes(item.title)) name.dataset.i18nIgnore = '';

    const info = document.createElement('small');
    const folder = document.createElement('span');
    folder.textContent = item.folder;
    if (!['我的作品', '自动保留'].includes(item.folder)) folder.dataset.i18nIgnore = '';
    const date = document.createElement('time');
    const updated = new Date(item.updatedAt);
    if (Number.isFinite(updated.getTime())) {
      date.dateTime = updated.toISOString();
      date.textContent = updated.toLocaleDateString(document.documentElement.lang || undefined);
    }
    info.append(folder, date);

    const actions = document.createElement('div');
    actions.className = 'gallery-card-actions';
    const open = document.createElement('button');
    open.textContent = trash ? '恢复' : '打开';
    open.onclick = () => runInGallery(() => trash ? moveDrawing(item.id, false) : openDrawing(item.id));
    actions.append(open);
    if (!trash) {
      const remove = document.createElement('button');
      remove.textContent = '移到回收站';
      remove.onclick = () => runInGallery(() => moveDrawing(item.id, true));
      actions.append(remove);
    }

    const details = document.createElement('div');
    details.className = 'gallery-card-details';
    details.append(name, info, actions);
    card.append(galleryPreview(item.thumbnail), details);
    return card;
  }

  function render(trash, focusId) {
    inTrash = trashToggle.checked = trash;
    const visible = items.filter(item => Boolean(item.deletedAt) === trash);
    itemsHeading.textContent = trash ? '回收站' : '已保存的作品';
    itemsList.replaceChildren(...visible.map(item => renderCard(item, trash)));
    itemsList.hidden = !visible.length;
    empty.hidden = Boolean(visible.length);
    empty.textContent = visible.length ? '' : trash ? '回收站是空的。' : '还没有作品，先把当前画作保存到画夹吧。';
    if (focusId && dialog.open) {
      const card = itemsList.children[visible.findIndex(item => item.id === focusId)];
      card.tabIndex = -1;
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest' });
    }
  }

  async function refresh(trash) {
    items = await galleryList();
    undoId = null;
    feedback();
    render(trash);
  }

  async function save(folder, project) {
    const preview = makeCanvas(240, Math.round(240 * engine.height / engine.width));
    const composite = makeCanvas(engine.width, engine.height);
    engine.paint(composite.getContext('2d'));
    preview.getContext('2d').drawImage(composite, 0, 0, preview.width, preview.height);
    const item = { id: crypto.randomUUID(), folder, project, thumbnail: preview.toDataURL(), updatedAt: Date.now(), deletedAt: null };
    await galleryPut(item);
    return galleryMetadata(item);
  }

  async function backup() {
    engine.end();
    const project = await engine.serialize(getTitle());
    await writeDraft(project);
    const item = await save('自动保留', project);
    return item.id;
  }

  button.onclick = () => runInGallery(async () => {
    undoId = null;
    feedback();
    items = [];
    itemsList.replaceChildren();
    empty.hidden = true;
    openDialog(dialog);
    await refresh(inTrash);
  });
  dialog.querySelector('#gallery-close').onclick = () => dialog.close();
  undo.onclick = () => undoId && runInGallery(() => moveDrawing(undoId, false));
  trashToggle.onchange = () => {
    if (dialog.hasAttribute('aria-busy')) {
      trashToggle.checked = inTrash;
      return;
    }
    return runInGallery(() => refresh(trashToggle.checked));
  };
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    return runInGallery(async () => {
      engine.end();
      const folder = folderInput.value.trim() || '我的作品';
      const item = await save(folder, await engine.serialize(getTitle()));
      items.unshift(item);
      undoId = null;
      feedback('作品已保存在画夹');
      render(false, item.id);
      toast('作品已保存在画夹');
    });
  };
  return { backup };
}
