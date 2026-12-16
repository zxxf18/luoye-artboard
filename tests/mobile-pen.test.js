import test from 'node:test';
import assert from 'node:assert/strict';
import { mountMobileShelf } from '../src/ui/classic-mobile.js';

function mobileShelf(t) {
  function node() {
    const attributes = new Map();
    return {
      dataset: {}, children: [],
      append(child) { this.children.push(child); },
      click() { this.onclick(); },
      setAttribute(key, value) { attributes.set(key, value); },
      hasAttribute(key) { return attributes.has(key); },
      removeAttribute(key) { attributes.delete(key); },
    };
  }
  const originals = { document: globalThis.document, window: globalThis.window, matchMedia: globalThis.matchMedia };
  t.after(() => {
    for (const [key, previous] of Object.entries(originals)) {
      if (previous === undefined) delete globalThis[key];
      else globalThis[key] = previous;
    }
  });
  const body = node(), topbar = node(), painting = node();
  let libraryOpen = false;
  body.classList = { contains: name => name === 'library-open' && libraryOpen };
  function choose(tool) {
    painting.dataset.tool = tool;
    document.dispatchEvent(new Event('toolchange'));
  }
  const nodes = {
    painting, '.canvas-topbar': topbar, '.tool-rail': node(),
    'mode-board': { click() { choose('pen'); } },
    'mode-library': { click() { libraryOpen = true; } },
  };
  globalThis.document = Object.assign(new EventTarget(), {
    body, createElement: node, getElementById: id => nodes[id], querySelector: key => nodes[key],
  });
  globalThis.window = new EventTarget();
  globalThis.matchMedia = () => ({ matches: true });
  choose('pen');
  mountMobileShelf({ left: node(), dock: node(), closeLibrary() { libraryOpen = false; } });
  const buttons = Object.fromEntries(topbar.children[0].children.map(b => [b.dataset.mobilePanel, b]));
  return { buttons, body, painting, choose, isOpen: () => libraryOpen };
}

test('印章或素材移入画布后，关闭抽屉保留当前工具，再明确点回画笔才切换', t => {
  const { buttons, body, painting, choose, isOpen } = mobileShelf(t);
  for (const tool of ['stamp', 'move']) {
    buttons.library.click();
    choose(tool);
    assert.equal(buttons.focus.textContent, '画布');
    buttons.focus.click();
    assert.equal(isOpen(), false);
    assert.equal(body.dataset.mobilePanel, 'focus');
    assert.equal(painting.dataset.tool, tool);
    assert.equal(buttons.focus.textContent, '回画笔');
    assert.equal(buttons.focus.hasAttribute('aria-pressed'), false);
    buttons.focus.click();
    assert.equal(painting.dataset.tool, 'pen');
    assert.equal(buttons.focus.textContent, '画布');
  }
});

test('橡皮可重复进入子工具抽屉，收起后不误切笔，繁忙时不响应回画笔', t => {
  const { buttons, body, painting, choose } = mobileShelf(t);
  choose('eraser');
  assert.equal(buttons.brushes.textContent, '子工具');
  buttons.brushes.click();
  assert.equal(body.dataset.mobilePanel, 'brushes');
  buttons.brushes.click();
  assert.equal(painting.dataset.tool, 'eraser');
  body.setAttribute('aria-busy', 'true');
  buttons.focus.click();
  assert.equal(painting.dataset.tool, 'eraser');
  body.removeAttribute('aria-busy');
  buttons.focus.click();
  assert.equal(painting.dataset.tool, 'pen');
  assert.equal(buttons.brushes.textContent, '画笔');
});
