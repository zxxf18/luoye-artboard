import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawingSession } from '../src/platform/drawing-session.js';
import { createCloseFlow } from '../src/platform/close-flow.js';

function setup() {
  let title = '我的奇妙世界';
  const saves = [];
  const session = createDrawingSession({
    currentTitle: () => title,
    onEdit: () => saves.push(session.revision),
  });
  const close = createCloseFlow({ hasChanges: session.hasChanges, ask: async () => 'cancel' });
  session.changed(); // Initial blank canvas
  return { session, saves, close, rename: value => { title = value; } };
}

test('the first stroke while the old draft is being archived queues autosave and needs close confirmation', async () => {
  const { session, saves, close } = setup();
  const archive = Promise.withResolvers();
  const startup = session.initialize({ offlineWeb: false, preserveDraft: () => archive.promise });
  assert.deepEqual(saves, []);
  assert.deepEqual(await close(), { action: 'exit' });

  session.changed();
  assert.deepEqual(saves, [2]);
  assert.deepEqual(await close(), { action: 'cancel' });
  archive.resolve();
  await startup;
  assert.deepEqual(saves, [2]);
  assert.deepEqual(await close(), { action: 'cancel' });
});

test('startup cannot overwrite an explicit save or silently accept later edits on storage failure', async () => {
  const { session, saves, rename } = setup();
  const archive = Promise.withResolvers();
  const startup = session.initialize({ offlineWeb: false, preserveDraft: () => archive.promise });
  session.changed();
  const saved = session.revision;
  session.markSaved(saved, '我的奇妙世界');
  rename('晚霞');
  archive.reject(new Error('unavailable'));
  await assert.rejects(startup, /unavailable/);
  assert.equal(session.hasChanges(), true);
  rename('我的奇妙世界');
  assert.equal(session.hasChanges(), false);
  session.changed();
  session.markSaved(saved, '我的奇妙世界');
  assert.equal(session.hasChanges(), true);
  assert.deepEqual(saves, [2, 3]);
});

test('offline recovery establishes the clean baseline only after the restored title and layers are ready', async () => {
  const { session, saves, close, rename } = setup();
  await session.initialize({
    offlineWeb: true,
    async recoverOfflineDraft() {
      await Promise.resolve();
      session.changed();
      rename('恢复的画');
    },
  });
  assert.deepEqual(saves, []);
  assert.deepEqual(await close(), { action: 'exit' });
  session.changed();
  assert.deepEqual(saves, [3]);
  assert.deepEqual(await close(), { action: 'cancel' });
});

test('failed offline recovery still allows saving the next edit', async () => {
  const { session, saves } = setup();
  await assert.rejects(session.initialize({
    offlineWeb: true,
    async recoverOfflineDraft() { throw new Error('unavailable'); },
  }), /unavailable/);
  assert.equal(session.hasChanges(), false);
  session.changed();
  assert.deepEqual(saves, [2]);
  assert.equal(session.hasChanges(), true);
});
