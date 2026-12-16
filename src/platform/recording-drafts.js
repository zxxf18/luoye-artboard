// Keep the v1 recording intact. A small, transactional side record lets us
// detect stale saves without reading up to 64 MiB back for every edit.
const recordingVersion = 'recording-version';

export function createRecordingDrafts({ sessionId, openDatabase, finish }) {
  async function writeRecordingDraft(recording, expectedRevision) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts', 'readwrite');
      const store = transaction.objectStore('drafts');
      const current = store.get(recordingVersion);
      let result;
      current.onsuccess = () => {
        if ((current.result?.revision ?? null) !== expectedRevision) {
          result = { conflict: true };
          return;
        }
        const revision = crypto.randomUUID();
        store.put(recording, 'recording');
        store.put({ revision, sessionId }, recordingVersion);
        result = { revision };
      };
      finish(transaction, resolve, reject, '录像保存', () => result);
    });
  }

  async function readRecordingDraft() {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts');
      const store = transaction.objectStore('drafts');
      const recording = store.get('recording');
      const version = store.get(recordingVersion);
      finish(transaction, resolve, reject, '录像读取', () => ({
        recording: recording.result, revision: version.result?.revision ?? null,
      }));
    });
  }

  return { writeRecordingDraft, readRecordingDraft };
}

export function discardRecordingDraft(store, sessionId) {
  const version = store.get(recordingVersion);
  version.onsuccess = () => {
    if (version.result?.sessionId === sessionId) {
      store.delete('recording');
      store.delete(recordingVersion);
    }
  };
}
