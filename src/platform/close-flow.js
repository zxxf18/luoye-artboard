export function createCloseFlow({ hasChanges, ask, save, discard, ensureRecordingSaved }) {
  let pending;

  async function decide() {
    // No recording changes means the drawing prompt can open synchronously.
    // Wait for any recording decision before checking the drawing itself.
    const recording = ensureRecordingSaved ? ensureRecordingSaved() : true;
    if (recording !== true && !(await recording)) return { action: 'cancel' };
    if (!hasChanges()) return { action: 'exit' };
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
