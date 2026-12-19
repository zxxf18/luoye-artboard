import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountAssetLibrary } from '../src/ui/asset-library.js';
import { clearImageCache } from '../src/core/engine.js';

const root = new URL('../', import.meta.url);
const index = readFileSync(new URL('public/index.html', root), 'utf8');
const styles = readFileSync(new URL('public/styles.css', root), 'utf8');
const app = readFileSync(new URL('src/platform/app.js', root), 'utf8');

test('startup keeps the base shell hidden until the mounted UI is ready', () => {
  assert.match(index, /<body class="app-loading">/);
  assert.match(styles, /\.app-loading > \*\{visibility:hidden!important\}/);
  assert.match(app, /document\.body\.classList\.remove\('app-loading'\)/);
});

const catalog = JSON.parse(readFileSync(new URL('public/assets/catalog.json', root), 'utf8'));
const backgrounds = catalog.filter(asset => asset.category === 'background' && !asset.coloring);

function mountShelf(t, storage) {
  const sources = [];
  function element() {
    const attributes = new Map();
    return {
      dataset: {}, children: [], style: { setProperty() {} },
      setAttribute(key, value) { attributes.set(key, String(value)); },
      getAttribute(key) { return attributes.get(key); },
      focus() { document.activeElement = this; },
      querySelector(selector) { return this.children.find(node => '.' + node.className === selector); },
      append(...nodes) { this.children.push(...nodes); },
      replaceChildren(...nodes) { this.children = nodes; },
      set src(source) { sources.push({ source, loading: this.loading, decoding: this.decoding }); },
      click() { if (!this.disabled) return this.onclick(); },
    };
  }
  const grid = element(), groups = element(), categories = element(), controls = element();
  grid.querySelectorAll = selector => {
    assert.equal(selector, '[data-asset-id]');
    return grid.children.map(node => node.querySelector('.asset')).filter(Boolean);
  };
  const studio = { clientWidth: 354 };
  const nodes = {
    painting: element(),
    'asset-grid': grid, 'library-groups': groups, 'asset-count': element(), categories,
    '.classic-parameters': controls, '.studio': studio, '.classic-left>h2': element(),
  };
  const classes = new Set();
  const body = { dataset: {}, classList: { contains: name => classes.has(name) } };
  const originals = { document: globalThis.document, window: globalThis.window, Image: globalThis.Image };
  t.after(() => {
    clearImageCache();
    for (const [key, previous] of Object.entries(originals)) {
      if (previous === undefined) delete globalThis[key];
      else globalThis[key] = previous;
    }
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.document = Object.assign(new EventTarget(), {
    body, createElement: element, getElementById: id => nodes[id], querySelector: selector => nodes[selector],
  });
  globalThis.window = Object.assign(new EventTarget(), { innerWidth: 900 });
  globalThis.Image = class {
    width = 32;
    height = 32;
    set src(source) { this.path = source; this.onload(); }
  };
  const engine = {
    end() {},
    addAsset(asset) { this.added = asset; },
    setFairyGroups(decoded, mode, behavior) { this.stamp = { decoded, mode, behavior }; },
  };
  function setTool(tool) {
    engine.tool = tool;
    nodes.painting.dataset.tool = tool;
    document.dispatchEvent(new Event('toolchange'));
  }
  const library = mountAssetLibrary({ catalog, storage, engine, run: action => action(), setTool, toast() {} });
  return {
    grid, groups, categories, controls, studio, body, sources, engine, library, setTool,
    open(event = 'opengallery') {
      // classic-ui dispatches before toggling the class or moving controls on small screens.
      document.dispatchEvent(new Event(event));
      classes.add('library-open');
    },
    close() { classes.delete('library-open'); },
    pager() { return controls.children.find(node => node.id === 'library-pagination').children; },
    card(i) { return grid.children[i].querySelector('.asset'); },
    star(i) { return grid.children[i].querySelector('.asset-favorite'); },
    filter(name) { return this.pager().find(button => button.dataset.shelf === name); },
    visibleIds() { return grid.querySelectorAll('[data-asset-id]').map(node => node.dataset.assetId); },
  };
}

test('startup and hidden resizes bind no gallery images, then the gallery opens with only covers and the first background page', t => {
  const shelf = mountShelf(t);
  window.dispatchEvent(new Event('resize'));
  document.dispatchEvent(new Event('uisizechange'));
  t.mock.timers.tick(150);
  for (const box of [shelf.grid, shelf.groups, shelf.controls]) assert.equal(box.children.length, 0);
  assert.equal(shelf.sources.length, 0);

  shelf.open();
  const [background, sticker] = shelf.categories.children;
  assert.equal(background.dataset.category, 'background');
  assert.equal(sticker.dataset.category, 'sticker');
  assert.equal(background.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(shelf.visibleIds(), backgrounds.slice(0, 3).map(asset => asset.id));
  const covers = new Set(backgrounds.map(asset => asset.collection)).size + 1;
  assert.equal(shelf.groups.children.length, covers);
  assert.equal(shelf.sources.length, covers + 3);
  assert.ok(shelf.sources.every(({ loading, decoding }) => loading === 'lazy' && decoding === 'async'));
  const [previous, , next] = shelf.pager();
  assert.ok(previous.disabled && !next.disabled);
  next.click();
  assert.deepEqual(shelf.visibleIds(), backgrounds.slice(3, 6).map(asset => asset.id));
  assert.equal(shelf.sources.length, covers + 6, 'covers should be reused while paging');
  shelf.close();
  shelf.open();
  assert.equal(shelf.sources.length, covers + 6, 'unchanged pages reuse their cards when reopened');
  previous.click();
  assert.equal(previous.disabled, true);
});

test('stars work independently of drawing and favorites span gallery categories without losing the page', async t => {
  const shelf = mountShelf(t);
  shelf.open();
  const favorites = shelf.filter('favorites');
  favorites.click();
  assert.equal(favorites.getAttribute('aria-pressed'), 'true');
  assert.equal(shelf.grid.children[0].className, 'asset-empty');
  shelf.grid.children[0].click();
  shelf.groups.children.find(button => button.dataset.collection === 'bg-space').click();
  shelf.pager()[2].click();
  const page = shelf.visibleIds();
  const star = shelf.star(1);
  star.click();
  assert.equal(star.getAttribute('aria-pressed'), 'true');
  assert.equal(shelf.card(1).getAttribute('aria-pressed'), 'false');
  assert.equal(shelf.engine.added, undefined);
  shelf.categories.children[1].click();
  const sticker = shelf.visibleIds()[0];
  shelf.star(0).click();
  shelf.categories.children[0].click();
  favorites.click();
  assert.deepEqual(shelf.visibleIds(), [sticker, page[1]]);
  await shelf.card(0).click();
  assert.equal(shelf.engine.tool, 'move');
  await shelf.card(1).click();
  assert.equal(shelf.engine.tool, 'pen');
  favorites.click();
  assert.deepEqual(shelf.visibleIds(), page);
  assert.equal(shelf.star(1).getAttribute('aria-pressed'), 'true');
  assert.equal(shelf.card(1).getAttribute('aria-pressed'), 'true');
});

test('opening the gallery restores only available gallery IDs and does not record browsing', t => {
  const saved = backgrounds[0];
  const stamp = catalog.find(asset => asset.category === 'fairy');
  const writes = [];
  const shelf = mountShelf(t, {
    getItem: () => JSON.stringify({ favorites: [saved.id, saved.id, stamp.id, 'retired'], recent: [stamp.id] }),
    setItem: (key, value) => writes.push({ key, value }),
  });
  shelf.open();
  assert.equal(shelf.star(0).getAttribute('aria-pressed'), 'true');
  shelf.filter('favorites').click();
  assert.deepEqual(shelf.visibleIds(), [saved.id]);
  shelf.filter('recent').click();
  assert.deepEqual(shelf.visibleIds(), []);
  assert.equal(writes.length, 0);
});

test('removing the last favorite on a page clamps paging and restores keyboard focus', t => {
  const shelf = mountShelf(t);
  shelf.open();
  for (let i = 0; i < 3; i++) shelf.star(i).click();
  shelf.pager()[2].click();
  shelf.star(0).click();
  shelf.filter('favorites').click();
  shelf.pager()[2].click();
  assert.deepEqual(shelf.visibleIds(), [backgrounds[0].id]);
  shelf.star(0).focus();
  shelf.star(0).click();
  assert.equal(shelf.visibleIds().length, 3);
  assert.equal(document.activeElement, shelf.star(0));
  assert.ok(shelf.pager()[0].disabled && shelf.pager()[2].disabled);
  for (let i = 0; i < 3; i++) shelf.star(0).click();
  assert.equal(document.activeElement, shelf.grid.children[0]);
  assert.equal(shelf.grid.children[0].className, 'asset-empty');
});

test('recent cards stay still while choosing, resize around selection and exclude failures', async t => {
  const shelf = mountShelf(t);
  shelf.studio.clientWidth = 684;
  shelf.open();
  const recent = shelf.filter('recent');
  shelf.star(5).click();
  const add = shelf.engine.addAsset;
  shelf.engine.addAsset = () => { throw new Error('No image'); };
  await assert.rejects(shelf.card(5).click(), /No image/);
  recent.click();
  assert.deepEqual(shelf.visibleIds(), []);
  recent.click();
  shelf.engine.addAsset = add;
  for (const index of [0, 1, 2, 3, 4, 3]) await shelf.card(index).click();
  recent.click();
  const expected = [3, 4, 2, 1, 0].map(index => backgrounds[index].id);
  assert.deepEqual(shelf.visibleIds(), expected);
  await shelf.card(4).click();
  assert.deepEqual(shelf.visibleIds(), expected);
  shelf.studio.clientWidth = 354;
  window.dispatchEvent(new Event('resize'));
  t.mock.timers.tick(150);
  assert.deepEqual(shelf.visibleIds(), expected.slice(3));
  assert.equal(shelf.card(1).getAttribute('aria-pressed'), 'true');
  recent.click();
  recent.click();
  assert.deepEqual(shelf.visibleIds(), [expected[4], expected[0], expected[1]]);
});

test('opening recents during a pending gallery insert picks up the completed item only once', async t => {
  const shelf = mountShelf(t);
  shelf.open();
  const recent = shelf.filter('recent');
  let done;
  shelf.engine.addAsset = () => new Promise(resolve => { done = resolve; });
  const loading = shelf.card(1).click();
  recent.click();
  assert.equal(shelf.grid.children[0].className, 'asset-empty');
  done();
  await loading;
  assert.deepEqual(shelf.visibleIds(), [backgrounds[1].id]);
  assert.equal(shelf.card(0).getAttribute('aria-pressed'), 'true');
  recent.click();
  const retry = shelf.card(1).click();
  recent.click();
  const card = shelf.card(0);
  done();
  await retry;
  assert.equal(shelf.card(0), card, 'an existing card should not move or reload');
});

test('a different drawing window can change a mounted star without reloading pictures', t => {
  let value;
  const key = 'luoye-asset-lists-v1-gallery';
  const shelf = mountShelf(t, { getItem: () => value, setItem: (_, data) => { value = data; } });
  shelf.open();
  const star = shelf.star(0), count = shelf.sources.length;
  shelf.close();
  value = JSON.stringify({ favorites: [backgrounds[0].id] });
  window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  shelf.open();
  assert.equal(shelf.star(0), star);
  assert.equal(star.getAttribute('aria-pressed'), 'true');
  assert.equal(shelf.sources.length, count);
  shelf.filter('favorites').click();
  assert.deepEqual(shelf.visibleIds(), [backgrounds[0].id]);
  value = null;
  window.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
  assert.deepEqual(shelf.visibleIds(), []);
});

test('storage events cannot discard stars held in memory after a quota failure', t => {
  const shelf = mountShelf(t, { getItem: () => '{}', setItem: () => { throw new Error('quota'); } });
  shelf.open();
  shelf.star(1).click();
  window.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
  assert.equal(shelf.star(1).getAttribute('aria-pressed'), 'true');
  shelf.filter('favorites').click();
  assert.deepEqual(shelf.visibleIds(), [backgrounds[1].id]);
});

test('magic bag favorites span modes, and superseded loads never enter recents', async t => {
  const shelf = mountShelf(t);
  shelf.open('openfairy');
  const favorites = shelf.filter('favorites'), recent = shelf.filter('recent');
  const single = shelf.visibleIds()[0];
  shelf.star(0).click();
  shelf.groups.children[2].click();
  const dynamic = shelf.visibleIds()[0];
  shelf.star(0).click();
  const loading = shelf.card(0).click();
  recent.click();
  await loading;
  assert.equal(shelf.engine.stamp, undefined);
  favorites.click();
  assert.deepEqual(shelf.visibleIds(), [dynamic, single]);
  await shelf.card(1).click();
  assert.equal(shelf.engine.stamp.mode, 'single');
  assert.equal(shelf.body.dataset.fairyMode, 'single');
  recent.click();
  assert.deepEqual(shelf.visibleIds(), [single]);
  recent.click();
  assert.equal(shelf.groups.children[0].getAttribute('aria-pressed'), 'true');
  shelf.open();
  favorites.click();
  assert.deepEqual(shelf.visibleIds(), []);
  recent.click();
  assert.deepEqual(shelf.visibleIds(), []);
});

test('collections, coloring sheets, stickers and frames keep their selection and tool behavior', async t => {
  const shelf = mountShelf(t);
  shelf.open();
  shelf.groups.children.find(button => button.dataset.collection === 'bg-space').click();
  const space = backgrounds.filter(asset => asset.collection === 'bg-space');
  assert.deepEqual(shelf.visibleIds(), space.slice(0, 3).map(asset => asset.id));
  const first = shelf.card(0);
  await first.click();
  assert.equal(shelf.engine.added, space[0]);
  assert.equal(first.getAttribute('aria-pressed'), 'true');
  assert.equal(shelf.engine.tool, 'pen');
  shelf.library.clearSelection();
  assert.equal(first.getAttribute('aria-pressed'), 'false');

  for (const [name, tool] of [['coloring', 'pen'], ['sticker', 'move'], ['animation', 'move'], ['frame', 'pen'], ['paper', 'pen']]) {
    shelf.categories.children.find(button => button.dataset.category === name).click();
    await shelf.card(0).click();
    const asset = shelf.engine.added;
    if (name === 'coloring') assert.ok(asset.coloring);
    else assert.equal(asset.category, name);
    assert.equal(shelf.engine.tool, tool);
  }
});

test('opening the magic bag first skips background covers and preserves the separate gallery position', async t => {
  const shelf = mountShelf(t);
  shelf.open('openfairy');
  assert.equal(shelf.sources.length, shelf.grid.children.length);
  assert.equal(shelf.groups.children[0].dataset.fairyMode, 'single');
  shelf.open();
  shelf.groups.children.find(button => button.dataset.collection === 'bg-space').click();
  shelf.pager()[2].click();
  const secondPage = shelf.visibleIds();
  shelf.open('openfairy');
  shelf.groups.children.find(button => button.dataset.fairyMode === 'static').click();
  assert.equal(shelf.body.dataset.fairyMode, 'static');
  assert.equal(shelf.engine.tool, 'stamp');
  shelf.body.dataset.fairyMode = 'dynamic';
  document.dispatchEvent(new Event('fairymodechange'));
  const dynamic = catalog.find(asset => asset.fairyMode === 'dynamic');
  await shelf.card(0).click();
  const { stamp } = shelf.engine;
  assert.equal(stamp.mode, 'dynamic');
  assert.equal(stamp.behavior, dynamic.fairyBehavior);
  assert.deepEqual(stamp.decoded[0].frames.map(frame => frame.path), dynamic.fairyGroups[0].frames);
  await shelf.card(0).click();
  assert.equal(shelf.engine.stamp.decoded, stamp.decoded);
  shelf.open();
  assert.equal(shelf.body.dataset.librarySurface, 'gallery');
  assert.deepEqual(shelf.visibleIds(), secondPage);
  assert.equal(shelf.groups.children.find(button => button.dataset.collection === 'bg-space').getAttribute('aria-pressed'), 'true');
});

test('resize keeps a selected card visible and a pending resize does no work after closing', async t => {
  const shelf = mountShelf(t);
  shelf.studio.clientWidth = 684;
  shelf.open();
  assert.equal(shelf.grid.children.length, 6);
  await shelf.card(5).click();
  shelf.studio.clientWidth = 354;
  window.dispatchEvent(new Event('resize'));
  t.mock.timers.tick(150);
  assert.equal(shelf.grid.children.length, 3);
  assert.equal(shelf.visibleIds()[2], shelf.engine.added.id);
  assert.equal(shelf.card(2).getAttribute('aria-pressed'), 'true');
  const rendered = shelf.sources.length;
  shelf.studio.clientWidth = 684;
  document.dispatchEvent(new Event('uisizechange'));
  shelf.close();
  t.mock.timers.tick(150);
  assert.equal(shelf.sources.length, rendered);
  shelf.open();
  assert.equal(shelf.grid.children.length, 6);
  assert.equal(shelf.card(5).getAttribute('aria-pressed'), 'true');
});

test('switching categories and magic bag modes restores each page, even across a resize', async t => {
  const shelf = mountShelf(t);
  shelf.open();
  const [background, sticker] = shelf.categories.children;
  shelf.groups.children.find(button => button.dataset.collection === 'bg-space').click();
  shelf.pager()[2].click();
  const space = shelf.visibleIds();
  sticker.click();
  shelf.pager()[2].click();
  const friends = shelf.visibleIds();
  background.click();
  assert.deepEqual(shelf.visibleIds(), space);
  assert.equal(shelf.groups.children.find(button => button.dataset.collection === 'bg-space').getAttribute('aria-pressed'), 'true');
  sticker.click();
  assert.deepEqual(shelf.visibleIds(), friends);

  shelf.open('openfairy');
  const [single, combination] = shelf.groups.children;
  shelf.pager()[2].click();
  const patterns = shelf.visibleIds();
  combination.click();
  shelf.pager()[2].click();
  const combos = shelf.visibleIds();
  await shelf.card(2).click();
  single.click();
  assert.deepEqual(shelf.visibleIds(), patterns);
  shelf.close();
  shelf.studio.clientWidth = 464;
  shelf.body.dataset.fairyMode = 'static';
  document.dispatchEvent(new Event('fairymodechange'));
  assert.equal(shelf.visibleIds()[1], combos[2]);
  assert.equal(shelf.card(1).getAttribute('aria-pressed'), 'true');
});

test('a late magic bag decode cannot switch the brush after the child leaves that mode', async t => {
  const shelf = mountShelf(t);
  shelf.open('openfairy');
  const [single, , dynamic] = shelf.groups.children;
  dynamic.click();
  const loading = shelf.card(0).click();
  single.click();
  await loading;
  assert.equal(shelf.engine.stamp, undefined);
  assert.equal(single.getAttribute('aria-pressed'), 'true');
  dynamic.click();
  assert.equal(shelf.card(0).getAttribute('aria-pressed'), 'false');
  await shelf.card(0).click();
  assert.equal(shelf.engine.stamp.mode, 'dynamic');
});

test('returning to the same stamp mode does not reactivate an abandoned request', async t => {
  const shelf = mountShelf(t);
  shelf.open('openfairy');
  const [single, , dynamic] = shelf.groups.children;
  dynamic.click();
  const loading = shelf.card(0).click();
  single.click();
  dynamic.click();
  await loading;
  assert.equal(shelf.engine.stamp, undefined);
  assert.equal(shelf.card(0).getAttribute('aria-pressed'), 'false');
});

test('moving an object supersedes a pending stamp, but resizing the shelf does not', async t => {
  const shelf = mountShelf(t);
  shelf.open('openfairy');
  shelf.groups.children[2].click();
  const loading = shelf.card(0).click();
  shelf.close();
  shelf.setTool('move');
  await loading;
  assert.equal(shelf.engine.tool, 'move');
  assert.equal(shelf.engine.stamp, undefined);

  shelf.setTool('stamp');
  shelf.open('openfairy');
  const retry = shelf.card(0).click();
  shelf.studio.clientWidth = 684;
  window.dispatchEvent(new Event('resize'));
  t.mock.timers.tick(150);
  await retry;
  assert.equal(shelf.engine.stamp.mode, 'dynamic');
  assert.equal(shelf.card(0).getAttribute('aria-pressed'), 'true');
});
