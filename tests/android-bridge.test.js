import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createCloseFlow } from '../src/platform/close-flow.js';
import { documentHeader } from '../src/core/document.js';
import { projectFromFile } from '../src/core/storage-format.js';
import { validateProject } from '../src/core/core.js';

const source = await readFile(new URL('../public/android-bridge.js', import.meta.url), 'utf8');
const activity = await readFile(new URL('../android/app/src/main/java/cn/com/yebuluo/MainActivity.kt', import.meta.url), 'utf8');

test('Android bridge exposes the desktop-compatible channels and JSON payloads', () => {
  const messages = [];
  const context = { AndroidBridge: { post: (channel, payload) => messages.push({ channel, payload }) } };
  vm.runInNewContext(source, context);
  context.webkit.messageHandlers.files.postMessage({ id: 'x', name: '画.luoyex' });
  assert.deepEqual(messages, [{ channel: 'files', payload: '{"id":"x","name":"画.luoyex"}' }]);
  assert.deepEqual(Object.keys(context.webkit.messageHandlers).sort(), ['display', 'files', 'locale', 'music', 'ready']);
});

test('Android bridge does not replace an existing desktop or browser webkit object', () => {
  const existing = { messageHandlers: { ready: { postMessage() {} } } };
  const context = { AndroidBridge: { post() {} }, webkit: existing };
  vm.runInNewContext(source, context);
  assert.equal(context.webkit, existing);
});

test('Android Save & Exit selects the editable project from the close snapshot', async () => {
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const layer = { id: 'a', name: '画笔', image, width: 1, height: 1, x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, visible: true };
  const project = { ...documentHeader(1, 1), title: '小花', width: 1, height: 1, layers: [layer] };
  const close = createCloseFlow({
    hasChanges: () => true, ask: () => 'save',
    save: () => ({ sessionId: 'draft', revision: 5, project, png: image }),
  });
  const result = JSON.parse(JSON.stringify(await close()));
  assert.equal(result.action, 'save');
  // Check the Android extraction against the actual close result and reader.
  const save = activity.slice(activity.indexOf('fun handleCloseResult'), activity.indexOf('fun handleCloseError'));
  assert.match(save, /val project = value\.getJSONObject\("payload"\)\.getJSONObject\("project"\)\s*\.toString\(\)\.toByteArray\(StandardCharsets.UTF_8\)/);
  assert.match(save, /PendingSave\(null, "[^"]+\.luoyex", "application\/json", project, closeAfter = true\)/);
  const legacyFile = JSON.parse(JSON.stringify(result.payload));
  assert.deepEqual(validateProject(projectFromFile(legacyFile)), project);
  const bytes = Buffer.from(JSON.stringify(result.payload.project), 'utf8');
  assert.deepEqual(validateProject(JSON.parse(bytes.toString('utf8'))), project);
});

test('Android only flushes on backgrounding outside an approved exit or its save picker', () => {
  const pause = activity.slice(activity.indexOf('override fun onPause'), activity.indexOf('override fun onActivityResult'));
  assert.match(pause, /if \(::webView\.isInitialized && !isFinishing && pendingSave\?\.closeAfter != true\) \{\s*webView\.evaluateJavascript\(\s*"\(window\.LUOYEFlushBeforeClose/);
  assert.match(pause, /super\.onPause\(\)/);
  assert.doesNotMatch(pause, /!closeInFlight/);
});
