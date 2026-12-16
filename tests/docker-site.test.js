import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { attachOfflineSite } from '../tools/build-docker.mjs';
import { finalizeOfflineWeb } from '../tools/offline-web.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'luoye-docker-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const site = path.join(root, 'site'), offline = path.join(root, 'offline');
  for (const dir of [site, offline]) {
    await mkdir(path.join(dir, 'assets'), { recursive: true });
    await writeFile(path.join(dir, 'assets', '画 纸.png'), 'shared');
  }
  return { site, offline, served: path.join(site, 'offline') };
}

test('Docker shares identical files only, preserving offline URLs and every precache hash', async t => {
  const { site, offline, served } = await fixture(t);
  await writeFile(path.join(site, 'index.html'), 'online!');
  await writeFile(path.join(offline, 'index.html'), 'offline'); // Same size, different bytes.
  await writeFile(path.join(site, 'assets', 'web.png'), 'online only');
  await writeFile(path.join(offline, 'manifest.webmanifest'), '{}');
  await writeFile(path.join(offline, 'offline-worker.js'), 'const version = "__LUOYE_OFFLINE_VERSION__";');
  await finalizeOfflineWeb(offline);

  assert.deepEqual(await attachOfflineSite(site, offline), { shared: 1, bytes: 6 });
  const image = path.join('assets', '画 纸.png');
  assert.equal((await stat(path.join(site, image))).ino, (await stat(path.join(served, image))).ino);
  await assert.rejects(stat(path.join(served, 'assets', 'web.png')), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(site, 'index.html'), 'utf8'), 'online!');

  for (const name of ['offline-worker.js', 'offline-precache.json']) {
    assert.deepEqual(await readFile(path.join(served, name)), await readFile(path.join(offline, name)));
  }
  const manifest = JSON.parse(await readFile(path.join(offline, 'offline-precache.json'), 'utf8'));
  for (const url of manifest.files) {
    const data = await readFile(path.join(served, decodeURIComponent(url)));
    assert.equal(data.length, manifest.sizes[url]);
    assert.equal('sha256-' + createHash('sha256').update(data).digest('base64'), manifest.integrity[url]);
  }
});

test('Docker rejects symlinks before assembling the offline tree', { skip: process.platform === 'win32' }, async t => {
  const { site, offline, served } = await fixture(t);
  await symlink('../site', path.join(offline, 'outside'));
  await assert.rejects(attachOfflineSite(site, offline), /Unexpected non-file/);
  await assert.rejects(stat(served), { code: 'ENOENT' });
});
