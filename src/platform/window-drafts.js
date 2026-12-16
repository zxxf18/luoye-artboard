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

function archiveDraft(database, owner, finish, uncertain = false) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['drafts', 'gallery', 'galleryMeta'], 'readwrite');
    const drafts = transaction.objectStore('drafts');
    const gallery = transaction.objectStore('gallery');
    const current = drafts.get(draftKey('current', owner));
    const previous = drafts.get(draftKey('previous', owner));
    previous.onsuccess = () => {
      // A legacy 'previous' without 'current' can be a deliberate discard.
      const old = current.result?.project ? current.result : owner && previous.result;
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
          // Opening a gallery card normally reads one project. Load the older
          // copy only if decoding fails, and never put pixels into galleryMeta.
          if (previous.result?.project && old !== previous.result) {
            item.fallbackKey = 'gallery-fallback:' + id;
            drafts.put(previous.result.project, item.fallbackKey);
          }
          gallery.put(item, id);
          transaction.objectStore('galleryMeta').put(galleryMetadata(item), id);
        }
        // Older WebViews cannot tell whether another page is alive. Keep
        // recently edited slots until a later startup can retire them.
        if (uncertain && Date.now() - old.updatedAt < 5 * 60 * 1000) return;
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

  async function candidates(database, includeActive) {
    // Read the list before inspecting locks so concurrent first saves cannot
    // be mistaken for abandoned sessions.
    const owners = await new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts');
      const request = transaction.objectStore('drafts').get(draftOwners);
      finish(transaction, resolve, reject, '草稿读取', () => request.result || []);
    });
    if (includeActive) return { owners };
    if (owners.length && locks?.query) {
      try {
        const { held } = await locks.query();
        const active = new Set(held.map(lock => lock.name));
        return { owners: owners.filter(owner => !active.has(draftLock(owner))) };
      } catch { /* Restricted contexts may deny the optional lock API. */ }
    }
    return { owners, uncertain: true };
  }

  async function prepare() {
    const database = await openDatabase();
    const { owners, uncertain } = await candidates(database, false);
    await archiveDraft(database, null, finish);
    for (const owner of owners) {
      if (owner !== sessionId) await archiveDraft(database, owner, finish, uncertain);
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

  async function readDraftsForRecovery({ includeActive = false } = {}) {
    const database = await openDatabase();
    const { owners, uncertain } = await candidates(database, includeActive);
    const owner = owners.includes(sessionId) ? sessionId : owners[0];
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(['drafts', 'gallery']);
      const store = transaction.objectStore('drafts');
      const current = store.get(draftKey('current', owner));
      const previous = store.get(draftKey('previous', owner));
      let archived;
      current.onsuccess = () => {
        if (uncertain && current.result?.id) {
          archived = transaction.objectStore('gallery').getKey(previousSessionId(current.result));
        }
      };
      finish(transaction, resolve, reject, '草稿读取', () => {
        if (archived?.result || (!owner && !current.result)) return [];
        return [current.result?.project, previous.result?.project].filter(Boolean);
      });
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
