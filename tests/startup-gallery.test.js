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

function mountShelf(t) {
  const sources = [];
  function element() {
    const attributes = new Map();
    return {
      dataset: {}, children: [], style: { setProperty() {} },
      setAttribute(key, value) { attributes.set(key, String(value)); },
      getAttribute(key) { return attributes.get(key); },
      append(...nodes) { this.children.push(...nodes); },
      replaceChildren(...nodes) { this.children = nodes; },
      set src(source) { sources.push({ source, loading: this.loading, decoding: this.decoding }); },
      click() { if (!this.disabled) return this.onclick(); },
    };
  }
  const grid = element(), groups = element(), categories = element(), controls = element();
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
  const library = mountAssetLibrary({ catalog, engine, run: action => action(), setTool, toast() {} });
  return {
    grid, groups, categories, controls, studio, body, sources, engine, library, setTool,
    open(event = 'opengallery') {
      // classic-ui dispatches before toggling the class or moving controls on small screens.
      document.dispatchEvent(new Event(event));
      classes.add('library-open');
    },
    close() { classes.delete('library-open'); },
    pager() { return controls.children.find(node => node.id === 'library-pagination').children; },
    visibleIds() { return grid.children.map(node => node.dataset.assetId); },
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

test('collections, coloring sheets, stickers and frames keep their selection and tool behavior', async t => {
  const shelf = mountShelf(t);
  shelf.open();
  shelf.groups.children.find(button => button.dataset.collection === 'bg-space').click();
  const space = backgrounds.filter(asset => asset.collection === 'bg-space');
  assert.deepEqual(shelf.visibleIds(), space.slice(0, 3).map(asset => asset.id));
  const first = shelf.grid.children[0];
  await first.click();
  assert.equal(shelf.engine.added, space[0]);
  assert.equal(first.getAttribute('aria-pressed'), 'true');
  assert.equal(shelf.engine.tool, 'pen');
  shelf.library.clearSelection();
  assert.equal(first.getAttribute('aria-pressed'), 'false');

  for (const [name, tool] of [['coloring', 'pen'], ['sticker', 'move'], ['animation', 'move'], ['frame', 'pen'], ['paper', 'pen']]) {
    shelf.categories.children.find(button => button.dataset.category === name).click();
    await shelf.grid.children[0].click();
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
  await shelf.grid.children[0].click();
  const { stamp } = shelf.engine;
  assert.equal(stamp.mode, 'dynamic');
  assert.equal(stamp.behavior, dynamic.fairyBehavior);
  assert.deepEqual(stamp.decoded[0].frames.map(frame => frame.path), dynamic.fairyGroups[0].frames);
  await shelf.grid.children[0].click();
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
  await shelf.grid.children[5].click();
  shelf.studio.clientWidth = 354;
  window.dispatchEvent(new Event('resize'));
  t.mock.timers.tick(150);
  assert.equal(shelf.grid.children.length, 3);
  assert.equal(shelf.visibleIds()[2], shelf.engine.added.id);
  assert.equal(shelf.grid.children[2].getAttribute('aria-pressed'), 'true');
  const rendered = shelf.sources.length;
  shelf.studio.clientWidth = 684;
  document.dispatchEvent(new Event('uisizechange'));
  shelf.close();
  t.mock.timers.tick(150);
  assert.equal(shelf.sources.length, rendered);
  shelf.open();
  assert.equal(shelf.grid.children.length, 6);
  assert.equal(shelf.grid.children[5].getAttribute('aria-pressed'), 'true');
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
  await shelf.grid.children[2].click();
  single.click();
  assert.deepEqual(shelf.visibleIds(), patterns);
  shelf.close();
  shelf.studio.clientWidth = 464;
  shelf.body.dataset.fairyMode = 'static';
  document.dispatchEvent(new Event('fairymodechange'));
  assert.equal(shelf.visibleIds()[1], combos[2]);
  assert.equal(shelf.grid.children[1].getAttribute('aria-pressed'), 'true');
});

test('a late magic bag decode cannot switch the brush after the child leaves that mode', async t => {
  const shelf = mountShelf(t);
  shelf.open('openfairy');
  const [single, , dynamic] = shelf.groups.children;
  dynamic.click();
  const loading = shelf.grid.children[0].click();
  single.click();
  await loading;
  assert.equal(shelf.engine.stamp, undefined);
  assert.equal(single.getAttribute('aria-pressed'), 'true');
  dynamic.click();
  assert.equal(shelf.grid.children[0].getAttribute('aria-pressed'), 'false');
  await shelf.grid.children[0].click();
  assert.equal(shelf.engine.stamp.mode, 'dynamic');
});

test('returning to the same stamp mode does not reactivate an abandoned request', async t => {
  const shelf = mountShelf(t);
  shelf.open('openfairy');
  const [single, , dynamic] = shelf.groups.children;
  dynamic.click();
  const loading = shelf.grid.children[0].click();
  single.click();
  dynamic.click();
  await loading;
  assert.equal(shelf.engine.stamp, undefined);
  assert.equal(shelf.grid.children[0].getAttribute('aria-pressed'), 'false');
});

test('moving an object supersedes a pending stamp, but resizing the shelf does not', async t => {
  const shelf = mountShelf(t);
  shelf.open('openfairy');
  shelf.groups.children[2].click();
  const loading = shelf.grid.children[0].click();
  shelf.close();
  shelf.setTool('move');
  await loading;
  assert.equal(shelf.engine.tool, 'move');
  assert.equal(shelf.engine.stamp, undefined);

  shelf.setTool('stamp');
  shelf.open('openfairy');
  const retry = shelf.grid.children[0].click();
  shelf.studio.clientWidth = 684;
  window.dispatchEvent(new Event('resize'));
  t.mock.timers.tick(150);
  await retry;
  assert.equal(shelf.engine.stamp.mode, 'dynamic');
  assert.equal(shelf.grid.children[0].getAttribute('aria-pressed'), 'true');
});
