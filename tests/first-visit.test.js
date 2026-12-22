import test from 'node:test';
import assert from 'node:assert/strict';
import { claimFirstVisit, visitPlacement } from '../src/ui/first-visit.js';

function storage(t, initial = {}) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'localStorage', prior);
    else delete globalThis.localStorage;
  });
  const data = new Map(Object.entries(initial));
  const store = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store });
  return store;
}

test('the first open counts even if the child skips or quits before drawing', t => {
  storage(t, { 'unrelated-app': '1' });
  assert.equal(claimFirstVisit(), true);
  assert.equal(claimFirstVisit(), false);
});

test('older sessions with and without a first stroke do not get a new tour', t => {
  const store = storage(t);
  store.setItem('luoye-first-stroke', '1');
  assert.equal(claimFirstVisit(), false);
  store.setItem('luoye-first-stroke', '');
  store.setItem('luoye-ui-size', 'auto');
  assert.equal(claimFirstVisit(), false);
});

test('blocked storage never traps the child in a repeating tour', t => {
  const store = storage(t);
  store.setItem = () => { throw Error('quota'); };
  assert.equal(claimFirstVisit(), false);
  store.getItem = () => { throw Error('access'); };
  assert.equal(claimFirstVisit(), false);
});

test('the mascot faces the brush box, leaving the tools clear', () => {
  const panel = { left: 18, top: 220, width: 200, height: 340 };
  const child = { width: 170, height: 176 };
  const result = visitPlacement(panel, { width: 1280, height: 720 }, child, { width: 280, height: 140 });
  assert.ok(result.right && !result.stacked);
  assert.ok(result.x > panel.left + panel.width);
  assert.ok(result.cardX >= result.x + child.width);
  assert.equal(result.y + child.height * .44, panel.top + panel.height / 2);
});

test('the raised brush points to Save from below without covering the header', () => {
  const save = { left: 878, top: 2, width: 74, height: 54 };
  const child = { width: 170, height: 176 };
  const result = visitPlacement(save, { width: 1280, height: 720 }, child, { width: 280, height: 140 });
  assert.ok(result.raised && !result.right);
  assert.ok(result.y > save.top + save.height && result.x + child.width < save.left);
  assert.ok(result.cardX + 280 <= result.x);
});

test('the phone layout keeps the bubble inside the screen and off the target', () => {
  for (const [width, height] of [[320, 240], [390, 844], [844, 390], [1024, 768]]) {
    const target = { left: 8, top: 60, width: 44, height: 44 };
    const size = Math.min(176, height * .29, width * .28);
    const card = { width: 266, height: 115 };
    const pos = visitPlacement(target, { width, height }, { width: size, height: size }, card);
    assert.ok(pos.cardX >= 0 && pos.cardX + card.width <= width);
    assert.ok(pos.cardY >= 0 && pos.cardY + card.height <= height);
    assert.ok(pos.cardX >= target.left + target.width || pos.cardY >= target.top + target.height);
  }
});
