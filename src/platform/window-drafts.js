import { DRAFT_STORAGE_VERSION, createDraftRecord, galleryMetadata, previousSessionId, shouldSkipDraftWrite } from '../core/storage-format.js';

// Only small window ids are shared. The snapshot and its fallback must always
// belong to the same window, even when two windows have the same revision.
const draftOwners = 'draft-owners';
function draftKey(kind, owner) {
  return owner ? `${kind}:${owner}` : kind; // unqualified keys are pre-isolation drafts
}

function draftLock(owner) {
  return `luoye-draft:${owner}`;
}

// A page lock disappears automatically on termination, including crashes.
// Without Web Locks we still archive atomically instead of overwriting a draft.
function holdDraftLock(locks, owner, onRelease) {
  if (!locks?.request || !locks?.query) return;
  return new Promise(resolve => {
    locks.request(draftLock(owner), () => {
      resolve();
      return new Promise(release => globalThis.addEventListener('pagehide', () => {
        onRelease();
        release();
      }, { once: true }));
    }).catch(() => resolve());
  });
}

function updateOwners(store, owner, add) {
  const request = store.get(draftOwners);
  request.onsuccess = () => {
    const others = (request.result || []).filter(id => id !== owner);
    if (add) others.unshift(owner);
    if (others.length) store.put(others, draftOwners);
    else store.delete(draftOwners);
  };
}

function archiveDraft(database, owner, finish) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['drafts', 'gallery', 'galleryMeta'], 'readwrite');
    const drafts = transaction.objectStore('drafts');
    const gallery = transaction.objectStore('gallery');
    const request = drafts.get(draftKey('current', owner));
    request.onsuccess = () => {
      const old = request.result;
      if (!old?.project) return;
      const id = previousSessionId(old);
      const existing = gallery.getKey(id);
      existing.onsuccess = () => {
        if (existing.result === undefined) {
          const item = {
            id, folder: '自动保留', project: old.project, thumbnail: '',
            updatedAt: old.updatedAt || Date.now(), deletedAt: null,
            storageVersion: DRAFT_STORAGE_VERSION, recordKind: 'gallery',
          };
          gallery.put(item, id);
          transaction.objectStore('galleryMeta').put(galleryMetadata(item), id);
        }
        drafts.delete(draftKey('current', owner));
        drafts.delete(draftKey('previous', owner));
        if (owner) updateOwners(drafts, owner, false);
      };
    };
    finish(transaction, resolve, reject, '旧草稿保留');
  });
}

export function createWindowDrafts({ sessionId, openDatabase, finish, locks, discardRecording }) {
  let preparation;
  let writes = Promise.resolve();
  let latestRevision = -Infinity;

  async function prepare() {
    const database = await openDatabase();
    const owners = await new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts');
      const request = transaction.objectStore('drafts').get(draftOwners);
      finish(transaction, resolve, reject, '草稿读取', () => request.result || []);
    });
    // Inspect only sessions that already had a draft when preparation began.
    // Concurrent first saves cannot be mistaken for abandoned sessions.
    const active = new Set();
    if (owners.length && locks?.query) {
      try {
        const { held } = await locks.query();
        for (const lock of held) active.add(lock.name);
      } catch { /* Restricted storage contexts may deny the optional lock API. */ }
    }
    await archiveDraft(database, null, finish);
    for (const owner of owners) {
      if (owner !== sessionId && !active.has(draftLock(owner))) await archiveDraft(database, owner, finish);
    }
  }

  function preserveDraft() {
    preparation ??= prepare().catch(error => { preparation = undefined; throw error; });
    return preparation;
  }

  let lock;
  async function write(project, revision) {
    await preserveDraft();
    lock ??= holdDraftLock(locks, sessionId, () => { lock = undefined; });
    await lock;
    if (Number.isFinite(revision) && revision < latestRevision) return { skipped: true, revision };
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts', 'readwrite');
      const store = transaction.objectStore('drafts');
      const key = draftKey('current', sessionId);
      const current = store.get(key);
      let result;
      current.onsuccess = () => {
        if (shouldSkipDraftWrite(current.result, revision)) {
          result = { skipped: true, revision };
          return;
        }
        if (current.result) {
          store.put({ ...current.result, recordKind: 'draft-previous' }, draftKey('previous', sessionId));
        }
        result = { ...createDraftRecord(project, { revision }), recordKind: 'draft-current' };
        store.put(result, key);
        updateOwners(store, sessionId, true);
      };
      finish(transaction, resolve, reject, '草稿保存', () => result);
    });
  }

  function writeDraft(project, { revision = null } = {}) {
    if (Number.isFinite(revision)) latestRevision = Math.max(latestRevision, revision);
    const task = writes.then(() => write(project, revision));
    writes = task.catch(() => {});
    return task;
  }

  async function readDraftsForRecovery() {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts');
      const store = transaction.objectStore('drafts');
      const owners = store.get(draftOwners);
      let current, previous;
      owners.onsuccess = () => {
        const owner = owners.result?.includes(sessionId) ? sessionId : owners.result?.[0];
        current = store.get(draftKey('current', owner));
        previous = store.get(draftKey('previous', owner));
      };
      finish(transaction, resolve, reject, '草稿读取', () => (
        current.result ? [current.result.project, previous.result?.project].filter(Boolean) : []
      ));
    });
  }

  async function discardCurrentDraft() {
    await writes;
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts', 'readwrite');
      const store = transaction.objectStore('drafts');
      store.delete(draftKey('current', sessionId));
      store.delete(draftKey('previous', sessionId));
      updateOwners(store, sessionId, false);
      discardRecording(store, sessionId);
      finish(transaction, resolve, reject, '草稿清理');
    });
  }

  return { writeDraft, readDraftsForRecovery, discardCurrentDraft, preserveDraft };
}
