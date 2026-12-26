export function mountPaperGuide({ painting, undo, backup, load, restore, reset }) {
  let blank = true, previousId;

  function labelUndo(recover) {
    const label = recover ? '找回上一张' : '撤销';
    undo.querySelector('[data-i18n-compact]').textContent = recover ? '找回' : label;
    undo.title = label;
    undo.setAttribute('aria-label', label);
  }

  function edited() {
    blank = false;
    if (previousId) {
      previousId = undefined;
      labelUndo(false);
    }
  }

  async function newPaper(width, height) {
    // Don't replace the recovery target with an empty sheet on a second tap.
    // reset itself fires edited(), so keep the committed id locally until done.
    const id = blank ? previousId : await backup();
    reset(width, height);
    blank = true;
    previousId = id;
    if (id) {
      labelUndo(true);
      undo.disabled = false;
    }
  }

  async function recover() {
    const id = previousId;
    if (!id) return;
    const saved = await load(id);
    if (id !== previousId) return;
    if (!saved?.project) throw new Error('作品不存在');
    await restore(saved.project);
    edited();
    painting.focus({ preventScroll: true });
  }

  return { edited, newPaper, recover, get canRecover() { return Boolean(previousId); } };
}
