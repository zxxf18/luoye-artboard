import { createRecordingDrafts, discardRecordingDraft } from './recording-drafts.js';
import { createWindowDrafts } from './window-drafts.js';
import { DRAFT_STORAGE_VERSION, galleryMetadata, storageErrorMessage } from '../core/storage-format.js';

const DATABASE_NAME = globalThis.document?.documentElement?.dataset?.offlineWeb === 'true'
  ? 'luoye-studio-offline'
  : 'luoye-studio';
const DATABASE_VERSION = 3;
let draftDatabase;

function failStorage(error, operation) {
  if (error instanceof Error && error.message.startsWith(`${operation}失败：`)) return error;
  const wrapped = new Error(storageErrorMessage(error, operation));
  wrapped.name = error?.name || 'StorageError';
  wrapped.cause = error;
  return wrapped;
}

export function finishTransaction(transaction, resolve, reject, operation, value) {
  transaction.oncomplete = () => resolve(typeof value === 'function' ? value() : value);
  transaction.onerror = () => reject(failStorage(transaction.error, operation));
  transaction.onabort = () => reject(failStorage(transaction.error || new Error('事务中断'), operation));
}

function reconcileGalleryMetadata(database) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['gallery', 'galleryMeta'], 'readwrite');
    const gallery = transaction.objectStore('gallery');
    const metadata = transaction.objectStore('galleryMeta');
    const galleryCount = gallery.count();
    const metadataCount = metadata.count();
    metadataCount.onsuccess = () => {
      // Version 3 databases created by older builds may have an empty index
      // even though their original gallery records are present.
      if (metadataCount.result === galleryCount.result) return;
      metadata.clear();
      const cursor = gallery.openCursor();
      cursor.onsuccess = () => {
        const entry = cursor.result;
        if (!entry) return;
        metadata.put(galleryMetadata(entry.value), entry.key);
        entry.continue();
      };
    };
    finishTransaction(transaction, resolve, reject, '画夹读取');
  });
}

export async function openStudioDatabase(name, onInvalidate = () => {}) {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DATABASE_VERSION);
    let blocked = false;
    request.onupgradeneeded = () => {
      if (blocked) { request.transaction.abort(); return; }
      for (const store of ['drafts', 'gallery', 'galleryMeta']) {
        if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
      }
    };
    request.onsuccess = () => {
      const connection = request.result;
      if (blocked) { connection.close(); return; }
      connection.onversionchange = () => { connection.close(); onInvalidate(); };
      connection.onclose = onInvalidate;
      resolve(connection);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('请先关闭旧版本创作室，再打开画夹。'));
    };
    request.onerror = () => reject(request.error);
  });
  try {
    await reconcileGalleryMetadata(database);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

function openDraftDatabase() {
  if (!draftDatabase) {
    const invalidate = () => { if (draftDatabase === opening) draftDatabase = undefined; };
    const opening = openStudioDatabase(DATABASE_NAME, invalidate).catch(error => {
      invalidate();
      throw error;
    });
    draftDatabase = opening;
  }
  return draftDatabase;
}

function studioLocks() {
  try { return globalThis.navigator?.locks; }
  catch { return undefined; }
}

export const draftSessionId = crypto.randomUUID();
export const { writeDraft, readDraftsForRecovery, discardCurrentDraft, preserveDraft } = createWindowDrafts({
  sessionId: draftSessionId,
  openDatabase: openDraftDatabase,
  finish: finishTransaction,
  locks: studioLocks(),
  discardRecording: discardRecordingDraft,
});

export async function deliverFile(name, mime, textOrDataURL) {
  if (window.webkit?.messageHandlers?.files) {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const listener = event => {
        if (event.detail.id !== id) return;
        window.removeEventListener('native-file-result', listener);
        if (event.detail.error) reject(new Error(event.detail.error)); else resolve(event.detail.saved ? '文件已保存' : '已取消保存');
      };
      window.addEventListener('native-file-result', listener);
      window.webkit.messageHandlers.files.postMessage({ id, name, mime, content: textOrDataURL });
    });
  }
  const url = textOrDataURL.startsWith('data:') ? textOrDataURL : URL.createObjectURL(new Blob([textOrDataURL], { type: mime }));
  const link = document.createElement('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 10000);
  return '已生成下载文件';
}

export async function galleryList() {
  const database = await openDraftDatabase();
  return new Promise((resolve, reject) => {
    const items = [];
    const transaction = database.transaction('galleryMeta');
    const request = transaction.objectStore('galleryMeta').openCursor();
    request.onsuccess = () => {
      const current = request.result;
      if (!current) return;
      items.push(current.value);
      current.continue();
    };
    finishTransaction(transaction, resolve, reject, '画夹读取',
      () => items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
  });
}

export async function galleryGet(id) {
  const database = await openDraftDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction('gallery').objectStore('gallery').get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(failStorage(request.error, '作品读取'));
  });
}

export async function galleryFallback(id) {
  const database = await openDraftDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('drafts');
    const request = transaction.objectStore('drafts').get('gallery-fallback:' + id);
    finishTransaction(transaction, resolve, reject, '草稿读取', () => request.result);
  });
}

export async function galleryTrash(id, deletedAt) {
  const database = await openDraftDatabase();
  return new Promise((resolve, reject) => {
    let missing = false;
    const transaction = database.transaction(['gallery', 'galleryMeta'], 'readwrite');
    const store = transaction.objectStore('gallery');
    const meta = transaction.objectStore('galleryMeta');
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) { missing = true; transaction.abort(); return; }
      const item = { ...request.result, deletedAt };
      store.put(item, id);
      meta.put(galleryMetadata(item), id);
    };
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(missing ? new Error('画夹作品不存在。') : failStorage(transaction.error, '画夹更新'));
    transaction.onabort = () => reject(missing ? new Error('画夹作品不存在。') : failStorage(transaction.error || new Error('画夹更新中断'), '画夹更新'));
  });
}

export async function galleryPut(item) {
  const database = await openDraftDatabase();
  const value = { ...item, storageVersion: DRAFT_STORAGE_VERSION, recordKind: 'gallery' };
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['gallery', 'galleryMeta'], 'readwrite');
    transaction.objectStore('gallery').put(value, value.id);
    transaction.objectStore('galleryMeta').put(galleryMetadata(value), value.id);
    finishTransaction(transaction, resolve, reject, '画夹保存');
  });
}

export const { writeRecordingDraft, readRecordingDraft } = createRecordingDrafts({
  sessionId: draftSessionId,
  openDatabase: openDraftDatabase,
  finish: finishTransaction,
});
