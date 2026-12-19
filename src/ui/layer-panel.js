import { makeCanvas } from '../core/engine.js';
import { icon } from './icons.js';

function paintLayerThumbnail(thumb, layer) {
  const ctx = thumb.getContext('2d');
  const scale = Math.min(thumb.width / layer.width, thumb.height / layer.height);
  const width = layer.width * scale, height = layer.height * scale;
  const box = [(thumb.width - width) / 2, (thumb.height - height) / 2, width, height];
  ctx.clearRect(0, 0, thumb.width, thumb.height);
  ctx.drawImage(layer.canvas, ...box);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  if (layer.eraseMask) ctx.drawImage(layer.eraseMask, ...box);
  if (layer.spriteClip) ctx.drawImage(layer.spriteClip, ...box);
  ctx.restore();
}

function createLayerRow(layer, select, toggleVisibility) {
  const row = document.createElement('div');
  row.className = 'layer-row';
  const thumb = makeCanvas(64, 42, false);
  thumb.className = 'layer-thumb';
  const caption = document.createElement('span');
  caption.textContent = (layer.role === 'background' ? '画纸背景 · ' : '') + layer.name;
  const name = document.createElement('button');
  name.className = 'layer-name';
  name.append(thumb, caption);
  name.disabled = layer.role === 'scratch-base';
  name.onclick = () => select(layer);
  const eye = document.createElement('button');
  eye.className = 'eye-button';
  eye.disabled = layer.role === 'scratch' || layer.role === 'scratch-base';
  eye.onclick = () => toggleVisibility(layer);
  row.append(name, eye);

  let visible, selected;
  function update(active, repaint) {
    if (active !== selected) {
      selected = active;
      row.classList.toggle('active', active);
      name.setAttribute('aria-pressed', active);
    }
    if (repaint) paintLayerThumbnail(thumb, layer);
    if (visible === layer.visible) return;
    visible = layer.visible;
    const action = visible ? '藏起来' : '显示';
    eye.setAttribute('aria-label', action + '：' + layer.name);
    eye.innerHTML = icon(visible ? 'eye' : 'hidden');
    eye.append(action);
  }
  return { row, update };
}

export function mountLayerPanel({ engine, bind, run, isBusy }) {
  const el = id => document.getElementById(id);
  const dialog = el('layer-dialog'), list = el('layer-list');
  // Restoring a project can reuse IDs for different layer objects.
  const rows = new Map();
  function select(layer) {
    if (isBusy()) return;
    engine.activeId = layer.id;
    render(false);
    document.dispatchEvent(new Event('controlschange'));
  }
  function toggleVisibility(layer) {
    run(() => engine.setProperty(layer, 'visible', !layer.visible));
  }

  function renderList(repaint) {
    const { layers, active } = engine;
    el('current-layer-name').textContent = '正在调整：' + active.name;
    el('layer-opacity').value = active.opacity * 100;
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const retained = new Set(layers);
    for (const [layer, { row }] of rows) {
      if (retained.has(layer)) continue;
      row.remove();
      rows.delete(layer);
    }
    for (let index = 0; index < layers.length; index++) {
      const layer = layers[layers.length - 1 - index];
      const existing = rows.get(layer);
      const entry = existing || createLayerRow(layer, select, toggleVisibility);
      if (!existing) rows.set(layer, entry);
      entry.update(layer === active, repaint || !existing);
      const current = list.children[index];
      if (current !== entry.row) list.insertBefore(entry.row, current || null);
    }
    if (focused && focused !== document.activeElement && list.contains(focused)) focused.focus({ preventScroll: true });
  }

  function render(repaint = true) {
    const { layers, active } = engine;
    const count = el('layer-count');
    if (count.textContent !== String(layers.length)) count.textContent = layers.length;
    const locked = ['background', 'scratch', 'scratch-base'].includes(active.role);
    for (const id of ['smaller', 'bigger', 'rotate', 'mirror-x', 'mirror-y', 'move-selected-layer']) {
      el(id).disabled = locked;
    }
    const index = layers.indexOf(active);
    el('delete-layer').disabled = locked || layers.length < 2;
    el('layer-up').disabled = locked || index === layers.length - 1;
    el('layer-down').disabled = locked || index === 0 || ['background', 'scratch-base'].includes(layers[index - 1].role);
    if (dialog.open) renderList(repaint);
    document.dispatchEvent(new Event('objectchange'));
  }

  new MutationObserver(() => {
    if (dialog.open) renderList(true);
    else {
      rows.clear();
      list.replaceChildren();
    }
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });

  bind('add-layer', () => engine.addLayer(`画笔图层 ${engine.layers.length + 1}`));
  bind('delete-layer', () => engine.removeActive());
  bind('layer-up', () => engine.reorder(1));
  bind('layer-down', () => engine.reorder(-1));
  bind('rotate', () => engine.setProperty(engine.active, 'rotation', (engine.active.rotation + 15) % 360));
  bind('mirror-x', () => engine.setProperty(engine.active, 'flipX', !engine.active.flipX));
  bind('mirror-y', () => engine.setProperty(engine.active, 'flipY', !engine.active.flipY));
  bind('smaller', () => engine.resizeActiveObject(1 / 1.15));
  bind('bigger', () => engine.resizeActiveObject(1.15));
  render();
  return { render };
}
