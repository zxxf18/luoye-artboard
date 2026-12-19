import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { storeArtJobs } from '../tools/assets/asset-distribution.mjs';
const plan=JSON.parse(await readFile(new URL('../tools/assets/manifests/store-refresh.json',import.meta.url)));
const catalog=JSON.parse(await readFile(new URL('../public/assets/catalog.json',import.meta.url)));

test('republishing old store sheets preserves later master and individual stamp replacements', () => {
  const jobs = new Set(storeArtJobs(plan, catalog).map(job => job.id));
  for (const id of ['girl-1-0', 'girl-1-1', 'girl-1-2', 'girl-2-2', 'bg178-parking-realistic'])
    assert.ok(!jobs.has(id), id);
  assert.ok(jobs.has('girl-2-17'), 'a metadata correction alone does not supersede a sheet');
  assert.ok(jobs.has('animation-0'));
  assert.throws(() => storeArtJobs([{ id: 'missing' }], catalog), /Unknown asset missing/);
});

test('numbered frames and repaired sheet cells match the recorded originals', async () => {
  const readManifest = async name => JSON.parse(await readFile(new URL(
    '../tools/assets/manifests/' + name + '.json', import.meta.url)));
  const hashAsset = async path => createHash('sha256')
    .update(await readFile(new URL('../public/' + path, import.meta.url))).digest('hex');
  const gallery = await readManifest('gallery-quality-provenance');
  const sheets = await readManifest('rights-redraw');
  const illustrations = new Map();
  for (const record of gallery.filter(entry => entry.spriteSha256)) {
    for (const { id, spriteSha256 } of [record, ...(record.aliases ?? [])]) {
      assert.ok(!illustrations.has(id), 'duplicate illustration credit for ' + id);
      const item = catalog.find(asset => asset.id === id);
      assert.equal(item.masterSource, 'local-only/gallery-quality/masters/' + record.id + '.png');
      assert.equal(spriteSha256, await hashAsset(item.src), id);
      illustrations.set(id, record);
    }
  }
  for (const item of catalog) {
    if (/^frame-\d+$/.test(item.id)) {
      assert.doesNotMatch(item.name, /^相框\d+$/);
      assert.ok(illustrations.has(item.id), item.id);
    }
    if (item.quality === 'original-imagegen-text-only' && item.masterSource?.startsWith('local-only/gallery-quality/')) {
      assert.ok(illustrations.has(item.id), item.id);
    }
    for (const repair of item.repairs ?? []) {
      if (!repair.masterSource) continue;
      const sheet = sheets.find(sheet => sheet.cells && sheet.ids.includes(item.id));
      const cell = sheet.cells[repair.cell];
      assert.equal(cell.id, item.id);
      assert.equal(cell.group, repair.group);
      assert.equal(cell.frame, repair.frame);
      const file = item.fairyGroups[cell.group].frames[cell.frame];
      assert.equal(cell.spriteSha256, await hashAsset(file), file);
    }
  }
});
test('all replacement assets preserve IDs, categories and animation contracts', async()=>{
 for(const spec of plan){
  const item=catalog.find(x=>x.id===spec.id);assert.ok(item,spec.id);
  assert.equal(item.category,spec.category,spec.id);assert.equal(item.collection,spec.collection,spec.id);
  assert.ok(item.src.startsWith(`assets/${item.category}/store/`),spec.id);
  if(spec.groups){assert.equal(item.fairyGroups.length,spec.groups.length,spec.id);for(let g=0;g<spec.groups.length;g++){assert.equal(item.fairyGroups[g].frames.length,spec.groups[g].frames,spec.id);assert.equal(item.fairyGroups[g].frameDuration,spec.groups[g].frameDuration,spec.id);}}
  if(spec.frameCount)assert.equal(item.frames.length,spec.frameCount,spec.id);
  for(const p of [item.src,item.thumbnail,...(item.frames||[]),...(item.fairyGroups||[]).flatMap(g=>g.frames)])await access(new URL('../public/'+p,import.meta.url));
 }
});
