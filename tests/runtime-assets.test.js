import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { copyRuntimeAssets, runtimeAssetPaths, includeAsset } from '../tools/assets/runtime-assets.mjs';
test('packaging keeps runtime frames but excludes old brand images and source masters',()=>{
 const paths=runtimeAssetPaths([{src:'assets/new.webp',thumbnail:'assets/thumb.webp',frames:['assets/a.webp'],fairyGroups:[{frames:['assets/b.webp']}],masterSource:'assets/masters/old.webp'}]);
 for(const p of ['assets/new.webp','assets/thumb.webp','assets/a.webp','assets/b.webp','assets/catalog.js','assets/grain-0.png','assets/grain-1.png','branding/logo.png'])assert.equal(includeAsset(p,paths),true);
 for(const p of ['assets/masters/old.webp','assets/old-tesla.webp'])assert.equal(includeAsset(p,paths),false);
});

test('copy only indexed artwork and fail on a missing frame', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'luoye-assets-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = path.join(dir, 'build');
  const catalog = [{ src: 'assets/frame/lake.webp', thumbnail: 'assets/thumb.webp' }];
  const paths = runtimeAssetPaths(catalog);
  await mkdir(path.join(dir, 'assets/frame'), { recursive: true });
  for (const file of [...paths, 'assets/README.md', 'assets/backup.psd', 'assets/frame/old.json'])
    await writeFile(path.join(dir, file), file);
  await copyRuntimeAssets(dir, output, catalog);
  assert.deepEqual(await readdir(path.join(output, 'assets/frame')), ['lake.webp']);
  for (const file of [...paths, 'assets/README.md'])
    assert.equal(await readFile(path.join(output, file), 'utf8'), file);
  assert.equal(includeAsset('assets/backup.psd', paths), false);
  assert.equal(includeAsset('assets/frame/old.json', paths), false);
  catalog[0].fairyGroups = [{ frames: ['assets/frame/missing.webp'] }];
  await assert.rejects(copyRuntimeAssets(dir, output, catalog), /missing\.webp/);
});

test('an invalid catalog path cannot copy files outside public assets', () => {
  for (const src of ['assets/../hidden.png', '/private/image.png', 'assets/bad\\path.png', 'assets/a//b.webp', ['assets/a.webp']]) {
    assert.throws(() => runtimeAssetPaths([{ src, thumbnail: 'assets/a.webp' }]), /Invalid asset path/);
  }
});
