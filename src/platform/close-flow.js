export function createCloseFlow({ hasChanges, ask, save, discard, flushRecording }) {
  let pending;

  async function decide() {
    if (!hasChanges()) {
      // A recording may have been imported or trimmed without editing the picture.
      await flushRecording?.();
      if (!hasChanges()) return { action: 'exit' };
    }
    const choice = await ask();
    if (choice === 'save') return { action: 'save', payload: await save() };
    if (choice === 'discard') {
      await discard();
      return { action: 'exit' };
    }
    return { action: 'cancel' };
  }

  return function requestClose() {
    pending ??= decide().finally(() => { pending = undefined; });
    return pending;
  };
}
