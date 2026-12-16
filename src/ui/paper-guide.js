import { playfulIcon } from './playful-icons.js';

// The guide is a sibling of the painted pixels. It never captures a stroke,
// enters a snapshot, or takes up space in the toolbars.
export function mountPaperGuide({ painting, undo, backup, load, restore, reset }) {
  const hint = document.createElement('div');
  hint.className = 'paper-guide';
  hint.id = 'paper-guide';
  hint.setAttribute('role', 'status');
  painting.parentElement.append(hint);
  const seenKey = 'luoye-first-stroke';
  let blank = true, previousId, started = false;
  try { started = localStorage.getItem(seenKey) === '1'; } catch {}

  function show(icon, message) {
    hint.innerHTML = playfulIcon(icon) + '<span>' + message + '</span>';
    hint.hidden = false;
    painting.setAttribute('aria-describedby', hint.id);
  }

  function hide() {
    hint.hidden = true;
    painting.removeAttribute('aria-describedby');
  }

  function firstStroke() {
    hide();
    if (started) return;
    started = true;
    try { localStorage.setItem(seenKey, '1'); } catch {}
  }

  function labelUndo(recover) {
    const label = recover ? '找回上一张' : '撤销';
    undo.querySelector('[data-i18n-compact]').textContent = recover ? '找回' : label;
    undo.title = label;
    undo.setAttribute('aria-label', label);
    undo.toggleAttribute('data-recover', recover);
  }

  function edited() {
    blank = false;
    if (!hint.hidden) hide();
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
      show('undo', '点「找回」，接着画上一张');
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

  if (!started) show('pencil', '选个颜色，在白纸上画一画');
  else hide();
  painting.addEventListener('pointerdown', firstStroke);
  document.addEventListener('toolchange', () => {
    if (painting.dataset.tool !== 'pen') hide();
  });
  return { edited, newPaper, recover, get canRecover() { return Boolean(previousId); } };
}
