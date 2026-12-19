import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssetLists } from '../src/ui/asset-lists.js';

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
  const first = createAssetLists(catalog, 'gallery', storage);
  const second = createAssetLists(catalog, 'gallery', storage);
  first.setFavorite('item-2', true);
  second.setFavorite('item-2', true);
  first.setFavorite('item-4', true);
  for (const { id } of catalog) second.remember(id);
  second.remember('item-18');
  second.remember('item-18');
  assert.deepEqual(first.items('favorites'), [catalog[4], catalog[2]]);
  const saved = JSON.parse(storage.getItem('luoye-asset-lists-v1-gallery'));
  assert.deepEqual(saved.favorites, ['item-4', 'item-2']);
  assert.equal(saved.recent.length, 24);
  assert.equal(saved.recent[0], 'item-18');
  assert.equal(saved.recent[1], 'item-29');
  assert.equal(new Set(saved.recent).size, 24);
  assert.ok(saved.recent.every(id => typeof id === 'string'));
  const restored = createAssetLists(catalog, 'gallery', storage);
  assert.deepEqual(restored.items('recent').map(asset => asset.id), saved.recent);
  assert.equal(restored.isFavorite('item-2'), true);
  const stamps = createAssetLists(catalog, 'fairy', storage);
  assert.deepEqual(stamps.items('recent'), []);
  assert.deepEqual(stamps.items('favorites'), []);
});

test('bad snapshots, obsolete IDs and storage failures do not block collection', () => {
  const storage = memoryStorage('{"favorites":["item-1",null,"item-1","obsolete",{}],"recent":"item-2"}');
  const list = createAssetLists(catalog, 'gallery', storage);
  assert.deepEqual(list.items('favorites'), [catalog[1]]);
  assert.deepEqual(list.items('recent'), []);
  list.setFavorite('obsolete', true);
  list.remember('obsolete');
  assert.deepEqual(list.items('favorites'), [catalog[1]]);
  assert.deepEqual(list.items('recent'), []);
  const fail = () => { throw new Error('Storage unavailable'); };
  for (const backend of [memoryStorage('{'), { getItem: fail, setItem: fail }, { getItem: () => '{}', setItem: fail }]) {
    const local = createAssetLists(catalog, 'gallery', backend);
    local.setFavorite('item-1', true);
    local.remember('item-2');
    assert.deepEqual(local.items('favorites'), [catalog[1]]);
    assert.deepEqual(local.items('recent'), [catalog[2]]);
    local.setFavorite('item-1', false);
    assert.deepEqual(local.items('favorites'), []);
  }
});
