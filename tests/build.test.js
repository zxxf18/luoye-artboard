import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, buildIndex } from '../tools/build.mjs';
import { version } from '../tools/release-paths.mjs';
import { addOfflineWebShell } from '../tools/offline-web.mjs';
import { copyWebIconAliases } from '../tools/assets/runtime-assets.mjs';

const index = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

test('website build keeps the optional remote tracker', () => {
  const output = buildIndex(index);
  assert.match(output, /https:\/\/yebuluo\.com\.cn\/stats\/tracker\.js/);
});

test('the offline privacy template is parsed before the editor starts', () => {
  const policy = '<section lang="en">Privacy Policy</section>';
  const html = buildIndex(index, { client: true, distribution: 'store', privacyPolicy: policy });
  const template = html.indexOf('<template id="bundled-privacy-policy">');
  assert.ok(template >= 0 && template < html.indexOf('<script src="app.js'));
  assert.ok(html.includes(policy));
  assert.doesNotMatch(buildIndex(index, { client: true }), /bundled-privacy-policy/);
});

test('client build removes the remote tracker and keeps local scripts', () => {
  const output = buildIndex(index, { client: true });
  assert.doesNotMatch(output, /https:\/\/yebuluo\.com\.cn/);
  assert.match(output, /<script src="android-bridge\.js"><\/script>/);
  assert.ok(output.includes('<script src="app.js?v=' + version + '"></script>'));
});

test('both web entrances advertise correctly sized home screen icons', async t => {
  const publicFile = name => readFile(new URL(`../public/${name}`, import.meta.url));
  const output = await mkdtemp(path.join(tmpdir(), 'luoye-web-icons-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  for (const src of ['apple-touch-icon.png', 'branding/apple-touch-icon-152.png', 'apple-touch-icon-167x167.png']) {
    await cp(new URL(`../public/${src}`, import.meta.url), path.join(output, src));
  }
  await copyWebIconAliases(output);
  const built = name => readFile(path.join(output, name));
  assert.deepEqual(await built('apple-touch-icon-precomposed.png'), await publicFile('apple-touch-icon.png'));
  const online = buildIndex(index);
  const offline = addOfflineWebShell(buildIndex(index, { client: true }));
  for (const html of [online, offline]) {
    assert.match(html, /rel="apple-touch-icon" href="apple-touch-icon\.png"/);
    assert.match(html, /rel="apple-touch-icon-precomposed" href="apple-touch-icon-precomposed\.png"/);
    for (const size of ['152x152', '167x167', '180x180']) {
      assert.ok(html.includes(`rel="apple-touch-icon" sizes="${size}" href="apple-touch-icon-${size}.png"`));
    }
    assert.match(html, /rel="icon" type="image\/png" sizes="192x192" href="branding\/web-app-icon-192\.png"/);
  }
  const manifest = JSON.parse(await publicFile('manifest.webmanifest'));
  assert.match(offline, /rel="manifest" href="manifest\.webmanifest"/);
  for (const [src, size] of [
    ['apple-touch-icon-152x152.png', '152x152'],
    ['apple-touch-icon-167x167.png', '167x167'],
    ['apple-touch-icon-180x180.png', '180x180'],
    ['apple-touch-icon.png', '180x180'],
    ...manifest.icons.map(icon => [icon.src, icon.sizes]),
  ]) {
    const png = await (src.startsWith('apple-touch-') ? built(src) : publicFile(src));
    assert.equal(png.toString('ascii', 12, 16), 'IHDR', src);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, size, src);
  }
});

test('native build entrypoints use separate client resource directories', async () => {
  const read = name => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  const [mac, windows, ios, android] = await Promise.all([
    read('tools/build-mac.mjs'),
    read('tools/build-windows.mjs'),
    read('tools/build-ios.mjs'),
    read('android/app/build.gradle'),
  ]);
  for (const source of [mac, windows, ios]) assert.match(source, /build\(\{ client: true\b/);
  for (const [source, platform] of [[mac, 'macos'], [windows, 'windows'], [ios, 'ios']]) {
    assert.ok(source.includes(`output: 'build/client/${platform}'`));
  }
  assert.match(android, /tools\/build-client\.mjs', "--output=/);
  assert.match(android, /sourceSets\.main\.assets\.srcDirs = \[webAssetsRoot\]/);
});

test('resource generation preserves files outside the generated resource directories', async t => {
  const output = await mkdtemp(path.join(tmpdir(), 'luoye-build-output-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  const marker = path.join(output, 'original.txt');
  await writeFile(marker, 'untouched');
  await assert.rejects(build({ output }), /资源输出必须位于/);
  assert.equal(await readFile(marker, 'utf8'), 'untouched');
});
