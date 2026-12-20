import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecentAssets } from '../src/ui/asset-lists.js';

const catalog = Array.from({ length: 30 }, (_, i) => ({ id: 'item-' + i, name: 'Image ' + i }));

function memoryStorage(value) {
  const entries = new Map();
  return {
    getItem: key => entries.get(key) ?? value,
    setItem: (key, json) => entries.set(key, json),
  };
}

test('only IDs are stored, deduplicated and restored in order for each surface', () => {
  const storage = memoryStorage();
  const first = createRecentAssets(catalog, 'gallery', storage);
  const second = createRecentAssets(catalog, 'gallery', storage);
  for (const { id } of catalog) first.remember(id);
  second.remember('item-18');
  second.remember('item-18');
  const saved = JSON.parse(storage.getItem('luoye-asset-lists-v1-gallery'));
  assert.deepEqual(Object.keys(saved), ['recent']);
  assert.equal(saved.recent.length, 24);
  assert.equal(saved.recent[0], 'item-18');
  assert.equal(saved.recent[1], 'item-29');
  assert.equal(new Set(saved.recent).size, 24);
  assert.ok(saved.recent.every(id => typeof id === 'string'));
  const restored = createRecentAssets(catalog, 'gallery', storage);
  assert.deepEqual(restored.items().map(asset => asset.id), saved.recent);
  const stamps = createRecentAssets(catalog, 'fairy', storage);
  assert.deepEqual(stamps.items(), []);
});

test('updating recents preserves older fields without mixing them into the list', () => {
  const key = 'luoye-asset-lists-v1-gallery';
  const storage = memoryStorage('{"favorites":["item-1","obsolete"],"recent":["item-2"]}');
  const list = createRecentAssets(catalog, 'gallery', storage);
  assert.deepEqual(list.items(), [catalog[2]]);
  // An older app in another window can still update the same record.
  storage.setItem(key, '{"favorites":["item-3","obsolete"],"recent":["item-2"]}');
  list.remember('item-4');
  assert.deepEqual(JSON.parse(storage.getItem(key)), {
    favorites: ['item-3', 'obsolete'], recent: ['item-4', 'item-2'],
  });
});

test('bad snapshots, obsolete IDs and storage failures do not block recents', () => {
  const storage = memoryStorage('{"recent":"item-2"}');
  const list = createRecentAssets(catalog, 'gallery', storage);
  assert.deepEqual(list.items(), []);
  list.remember('obsolete');
  assert.deepEqual(list.items(), []);
  const fail = () => { throw new Error('Storage unavailable'); };
  for (const backend of [memoryStorage('{'), { getItem: fail, setItem: fail }, { getItem: () => '{}', setItem: fail }]) {
    const local = createRecentAssets(catalog, 'gallery', backend);
    local.remember('item-2');
    assert.deepEqual(local.items(), [catalog[2]]);
  }
});
