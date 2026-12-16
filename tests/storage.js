import { createRecordingDrafts, discardRecordingDraft } from '../src/platform/recording-drafts.js';
import { createWindowDrafts } from '../src/platform/window-drafts.js';
import { finishTransaction, openStudioDatabase } from '../src/platform/storage.js';

const fixtures = [
  { id: 'drawing', project: { title: '旧作品', layers: [] }, updatedAt: 20, deletedAt: null },
  { id: 'trashed', project: { title: '回收站作品', layers: [] }, updatedAt: 10, deletedAt: 30 },
];

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function checkExistingGallery(version) {
  const name = `test-gallery-index-${crypto.randomUUID()}`;
  let database;
  try {
    const create = indexedDB.open(name, version);
    create.onupgradeneeded = () => {
      const { result } = create;
      result.createObjectStore('drafts');
      const gallery = result.createObjectStore('gallery');
      for (const item of fixtures) gallery.put(item, item.id);
      if (version === 3) {
        result.createObjectStore('galleryMeta').put({ id: 'drawing', title: '旧作品' }, 'drawing');
      }
    };
    database = await requestResult(create);
    database.close();

    for (let open = 0; open < 2; open++) {
      database = await openStudioDatabase(name);
      const transaction = database.transaction(['gallery', 'galleryMeta']);
      const [metadata, drawings] = await Promise.all([
        requestResult(transaction.objectStore('galleryMeta').getAll()),
        requestResult(transaction.objectStore('gallery').getAll()),
      ]);
      if (database.version !== 3 || metadata.length !== fixtures.length) throw new Error('画夹索引不完整');
      for (const item of fixtures) {
        const row = metadata.find(entry => entry.id === item.id);
        const original = drawings.find(entry => entry.id === item.id);
        if (!row || row.title !== item.project.title || row.deletedAt !== item.deletedAt || 'project' in row) {
          throw new Error(`作品 ${item.id} 的画夹索引错误`);
        }
        if (JSON.stringify(original) !== JSON.stringify(item)) throw new Error('原有作品被改写');
      }
      database.close();
    }
  } finally {
    database?.close();
    await requestResult(indexedDB.deleteDatabase(name));
  }
}

async function checkRecordingDrafts(database, page) {
  const recorder = sessionId => createRecordingDrafts({
    sessionId, openDatabase: () => database, finish: finishTransaction,
  });
  const a = recorder('a'), b = recorder('b');
  const legacy = { format: 'luoye-recording', version: 1, slots: Array(5).fill(null) };
  database.transaction('drafts', 'readwrite').objectStore('drafts').put(legacy, 'recording');
  await page('a').discardCurrentDraft();
  const original = await a.readRecordingDraft();
  if (original.revision !== null || original.recording?.format !== legacy.format) throw new Error('旧录像无法保留或读取');

  const [first, second] = await Promise.all([
    a.writeRecordingDraft({ ...legacy, title: 'A' }, original.revision),
    b.writeRecordingDraft({ ...legacy, title: 'B' }, original.revision),
  ]);
  if (!!first.conflict === !!second.conflict) throw new Error('录像并发写入未正确检测冲突');
  const [winner, loser, revision] = first.conflict ? ['b', 'a', second.revision] : ['a', 'b', first.revision];
  await page(loser).discardCurrentDraft();
  const stored = await a.readRecordingDraft();
  if (stored.recording?.title !== winner.toUpperCase() || stored.revision !== revision) throw new Error('其他窗口覆盖或清除了录像');

  const latest = await recorder(loser).writeRecordingDraft(legacy, revision);
  await page(winner).discardCurrentDraft();
  if (!latest.revision || latest.revision === revision || (await b.readRecordingDraft()).revision !== latest.revision) {
    throw new Error('录像交接后版本错误');
  }
  await page(loser).discardCurrentDraft();
  const cleared = await b.readRecordingDraft();
  if (cleared.recording || cleared.revision !== null) throw new Error('本窗口的录像未清理');
}

async function checkDraftWindows() {
  const name = `test-windows-${crypto.randomUUID()}`;
  const database = await openStudioDatabase(name);
  const held = new Set();
  const locks = {
    query: async () => ({ held: Array.from(held, name => ({ name })) }),
    request: async (id, use) => { held.add(id); await use(); held.delete(id); },
  };
  const page = (sessionId, api = locks) => createWindowDrafts({
    sessionId, openDatabase: () => database, locks: api,
    finish: finishTransaction, discardRecording: discardRecordingDraft,
  });
  async function check(page, ...expected) {
    const titles = (await page.readDraftsForRecovery({ includeActive: true })).map(entry => entry.title);
    if (JSON.stringify(titles) !== JSON.stringify(expected)) throw new Error(`草稿错位 ${titles} / ${expected}`);
  }
  const gallery = () => requestResult(database.transaction('galleryMeta').objectStore('galleryMeta').getAll());
  try {
    await checkRecordingDrafts(database, page);
    const store = database.transaction('drafts', 'readwrite').objectStore('drafts');
    store.put({ id: 'legacy', project: { title: '旧作' } }, 'current');
    store.put({ project: { title: '更早' } }, 'previous');
    const a = page('a'), b = page('b');
    await check(a, '旧作', '更早');
    await a.writeDraft({ title: 'A1' }, { revision: 1 });
    await b.writeDraft({ title: 'B1' }, { revision: 1 });
    await check(a, 'A1');
    await check(b, 'B1');
    await Promise.all([
      a.writeDraft({ title: 'A2' }, { revision: 2 }),
      b.writeDraft({ title: 'B2' }, { revision: 2 }),
    ]);
    await a.writeDraft({ title: '重复' }, { revision: 2 });
    await a.writeDraft({ title: '过期' }, { revision: 1 });
    await check(a, 'A2', 'A1');
    await check(b, 'B2', 'B1');
    await a.discardCurrentDraft();
    await check(page('fresh'), 'B2', 'B1');
    if ((await page('fresh').readDraftsForRecovery()).length) throw new Error('其他窗口正在画的作品不应弹出恢复框');
    if ((await gallery()).length !== 1) throw new Error('活跃窗口草稿被归档');
    held.clear(); // simulate closing B without another write
    await Promise.all([page('c').preserveDraft(), page('d').preserveDraft()]);
    await check(page('fresh'));
    const titles = (await gallery()).map(entry => entry.title).sort();
    if (titles.join() !== 'B2,旧作') throw new Error('旧画作未保留或重复归档');
    const archived = (await gallery()).find(row => row.title === 'B2');
    const fallback = await requestResult(database.transaction('drafts').objectStore('drafts').get(archived.fallbackKey));
    if (fallback.title !== 'B1') throw new Error('画夹中的旧草稿缺少回退副本');
    const offline = page('offline', null);
    await offline.writeDraft({ title: '离线' }, { revision: 1 });
    await page('fallback', null).preserveDraft();
    await check(offline, '离线');
    if ((await page('fallback', null).readDraftsForRecovery()).length) throw new Error('已经归档的草稿不应反复弹出恢复框');
    if (!(await gallery()).some(row => row.title === '离线')) throw new Error('无法使用页面锁时未保留已有草稿');
  } finally {
    database.close();
    await requestResult(indexedDB.deleteDatabase(name));
  }
}

const checks = [];
try {
  await checkDraftWindows();
  checks.push({ name: '不同窗口的画作和录像保留、恢复、归档和放弃互不覆盖', passed: true });
} catch (error) {
  checks.push({ name: '多窗口草稿', passed: false, error: error.message });
}
for (const [version, name] of [[2, '从 v2 升级时找回画夹作品'], [3, '修复已有 v3 画夹索引并可重复打开']]) {
  try {
    await checkExistingGallery(version);
    checks.push({ name, passed: true });
  } catch (error) {
    checks.push({ name, passed: false, error: error.message });
  }
}
document.querySelector('#result').textContent = JSON.stringify({ checks }, null, 2);
