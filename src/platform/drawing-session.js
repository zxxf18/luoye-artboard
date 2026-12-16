// An explicit save is the baseline for close confirmation. Autosaving a
// temporary draft must never advance that baseline.
export function createDrawingSession({ currentTitle, onEdit }) {
  let revision = 0, savedRevision, savedTitle;

  function markSaved(number = revision, title = currentTitle()) {
    savedRevision = number;
    savedTitle = title;
  }

  return {
    get revision() { return revision; },
    markSaved,
    hasChanges: () => revision !== savedRevision || currentTitle() !== savedTitle,
    changed() {
      revision++;
      if (savedRevision !== undefined) onEdit();
    },
    async initialize({ offlineWeb, preserveDraft, recoverOfflineDraft }) {
      if (!offlineWeb) {
        // The blank canvas is already editable. Storage serializes new draft
        // writes behind preservation of the previous session.
        markSaved();
        await preserveDraft();
        return;
      }
      // Restoring a document also fires changed(). Start tracking user edits
      // only when recovery has finished, even if storage was unavailable.
      try { await recoverOfflineDraft(); }
      finally { markSaved(); }
    },
  };
}
