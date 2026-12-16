import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloseFlow} from '../src/platform/close-flow.js';
test('close preserves work on cancel and save failure, and only discards explicitly',async()=>{
 let choice='cancel',dirty=true,saves=0,discards=0,asks=0;
 const close=createCloseFlow({hasChanges:()=>dirty,ask:async()=>{asks++;return choice;},save:async()=>{saves++;throw Error('disk full');},discard:async()=>{discards++;}});
 assert.deepEqual(await close(),{action:'cancel'});assert.equal(discards,0);
 choice='save';await assert.rejects(close(),/disk full/);assert.equal(discards,0);
 choice='discard';assert.deepEqual(await close(),{action:'exit'});assert.equal(discards,1);
 dirty=false;assert.deepEqual(await close(),{action:'exit'});assert.equal(asks,3);assert.equal(saves,1);
});
test('save returns the payload and repeated close requests share the same choice',async()=>{
 let choose,asks=0;const close=createCloseFlow({hasChanges:()=>true,ask:()=>{asks++;return new Promise(r=>choose=r);},save:async()=>({revision:7}),discard:async()=>{throw Error('unexpected');}});
 const first=close(),second=close();choose('save');
 assert.deepEqual(await first,{action:'save',payload:{revision:7}});assert.deepEqual(await second,await first);assert.equal(asks,1);
});

test('closing a clean drawing flushes recording edits and rechecks changes before exiting', async () => {
  const wait = Promise.withResolvers();
  let dirty = false, calls = 0, asks = 0;
  const close = createCloseFlow({
    hasChanges: () => dirty,
    ensureRecordingSaved: () => { calls++; return wait.promise; },
    ask: async () => { asks++; return 'cancel'; },
  });
  const first = close();
  assert.equal(first, close());
  dirty = true;
  wait.resolve(true);
  assert.deepEqual(await first, { action: 'cancel' });
  assert.equal(calls, 1);
  assert.equal(asks, 1);
});

test('going back to export always cancels this close before asking about the drawing', async () => {
  let dirty = false;
  const close = createCloseFlow({
    hasChanges: () => dirty,
    ensureRecordingSaved: async () => false,
    ask: () => assert.fail('drawing prompt shown before recording was resolved'),
  });
  assert.deepEqual(await close(), { action: 'cancel' });
  dirty = true;
  assert.deepEqual(await close(), { action: 'cancel' });
});

test('recording permission lasts for one close and preserves the drawing choice', async () => {
  let recordingChecks = 0, choice = 'cancel';
  const close = createCloseFlow({
    hasChanges: () => true,
    ensureRecordingSaved: async () => { recordingChecks++; return true; },
    ask: () => choice,
    save: async () => ({ revision: 3 }),
  });
  assert.deepEqual(await close(), { action: 'cancel' });
  choice = 'save';
  assert.deepEqual(await close(), { action: 'save', payload: { revision: 3 } });
  assert.equal(recordingChecks, 2);
});
