import assert from 'node:assert/strict';
import test from 'node:test';
import { History } from '../src/core/core.js';
import { PaintEngine } from '../src/core/engine.js';
import { mountLayerPanel } from '../src/ui/layer-panel.js';
import { CanvasDouble } from './helpers/canvas-double.js';

function layerPanelFixture(t) {
  const globals = { document: globalThis.document, MutationObserver: globalThis.MutationObserver };
  t.after(() => {
    for (const [key, value] of Object.entries(globals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const controls = new Map(), draws = [];
  function element(tag) {
    if (tag === 'canvas') {
      const canvas = new CanvasDouble();
      canvas.context.drawImage = source => draws.push(source);
      return canvas;
    }
    return {
      children: [], classList: { toggle() {} },
      setAttribute(key, value) { this[key] = String(value); },
      append(...nodes) { this.children.push(...nodes); },
      contains(node) { return this === node || this.children.some(child => child.contains?.(node)); },
      focus() { document.activeElement = this; },
      click() { if (!this.disabled) this.onclick(); },
    };
  }
  function el(id) {
    if (!controls.has(id)) controls.set(id, element());
    return controls.get(id);
  }
  const list = el('layer-list');
  list.replaceChildren = () => { list.children = []; };
  list.insertBefore = (row, next) => {
    row.remove?.();
    list.children.splice(next ? list.children.indexOf(next) : list.children.length, 0, row);
    row.remove = () => {
      if (row.contains(document.activeElement)) document.activeElement = null;
      list.children.splice(list.children.indexOf(row), 1);
    };
  };
  globalThis.document = Object.assign(new EventTarget(), { createElement: element, getElementById: el });
  globalThis.MutationObserver = class {
    constructor(callback) { this.notify = callback; }
    observe(target) { target.setOpen = open => { target.open = open; this.notify(); }; }
  };
  const engine = Object.assign(Object.create(PaintEngine.prototype), {
    layers: [], history: new History(), width: 100, height: 100, render() {},
  });
  const add = (name, role) => engine.addLayer(name, new CanvasDouble(), false, { role });
  const background = add('天空', 'background'), ink = add('画笔'), top = add('小树');
  const panel = mountLayerPanel({
    engine, run: action => action(), isBusy: () => false,
    bind: (id, action) => { el(id).onclick = action; },
  });
  engine.onChange = panel.render;
  return { engine, el, draws, list, add, background, ink, top };
}

test('opening the panel creates previews on demand and selection preserves focus without repainting', t => {
  const { engine, el, draws, list, background, ink, top } = layerPanelFixture(t);
  assert.equal(draws.length, 0);
  ink.eraseMask = new CanvasDouble();
  ink.spriteClip = new CanvasDouble();
  el('layer-dialog').setOpen(true);
  assert.deepEqual(draws, [top.canvas, ink.canvas, ink.eraseMask, ink.spriteClip, background.canvas]);
  const [name, eye] = list.children[1].children;
  name.focus();
  name.click();
  assert.equal(engine.active, ink);
  assert.equal(document.activeElement, name);
  assert.equal(name['aria-pressed'], 'true');
  assert.equal(draws.length, 5);
  assert.equal(el('layer-down').disabled, true, 'the background stays behind the artwork');
  eye.focus();
  eye.click();
  assert.equal(ink.visible, false);
  assert.equal(eye['aria-label'], '显示：画笔');
  assert.equal(document.activeElement, eye);
  el('layer-up').click();
  assert.equal(list.children[0].children[1], eye);
  assert.equal(document.activeElement, eye);
  engine.undo();
  engine.undo();
  assert.equal(list.children[1].children[1], eye);
  assert.equal(eye['aria-label'], '藏起来：画笔');
  el('layer-dialog').setOpen(false);
  assert.equal(list.children.length, 0);
});

test('protected layers stay locked and restored layers cannot inherit stale row callbacks', t => {
  const { engine, el, list, top, add } = layerPanelFixture(t);
  el('layer-dialog').setOpen(true);
  list.children.at(-1).children[0].click();
  for (const id of ['move-selected-layer', 'mirror-x', 'rotate', 'smaller', 'layer-up', 'delete-layer']) {
    assert.equal(el(id).disabled, true, id);
  }
  const restored = { ...top, name: '小花' };
  engine.restoreLayerStack([restored], restored.id);
  engine.changed();
  assert.equal(list.children.length, 1);
  list.children[0].children[1].click();
  assert.equal(restored.visible, false);
  assert.equal(top.visible, true);
  assert.equal(el('delete-layer').disabled, true);
  add('底色', 'scratch-base');
  add('刮刮画', 'scratch');
  assert.equal(el('delete-layer').disabled, true);
  assert.equal(list.children[0].children[1].disabled, true);
  assert.equal(list.children[1].children[0].disabled, true);
});
