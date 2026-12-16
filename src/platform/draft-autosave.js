// Snapshots can block pointer samples. Wait for a pause in editing and never
// poll while the pointer is captured. A discard invalidates even a snapshot
// which has started serializing but has not reached storage yet.
export function createDraftAutosave({ revision, drawing, snapshot, write, onSaved, onError }) {
  let timer, deferred = false, retry = false, generation = 0;
  let saving = Promise.resolve();

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    deferred = false;
    retry = false;
    generation++;
    return saving;
  }

  async function save(number, token) {
    const current = () => token === generation && revision() === number;
    try {
      const project = await snapshot();
      if (!current()) return;
      await write(project, { revision: number });
      if (current()) onSaved();
    } catch (error) {
      if (current()) {
        // Retry on a deliberate flush (such as backgrounding), never in a loop.
        retry = true;
        onError(error);
      }
    }
  }

  function flush() {
    if (timer === undefined && !deferred && !retry) return saving;
    cancel();
    saving = save(revision(), generation);
    return saving;
  }

  function schedule() {
    cancel();
    timer = setTimeout(() => {
      if (!drawing()) return flush();
      timer = undefined;
      deferred = true;
    }, 900);
  }

  return { schedule, flush, cancel, release() { if (deferred) schedule(); } };
}
