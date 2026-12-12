'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ActivityTracker } = require('../src/activity');

const open = (extra = {}) => ({ hasView: true, loading: false, audible: false, cpu: 0, viewed: false, ...extra });
const run = (t, id, n, r) => { let s; for (let i = 0; i < n; i++) s = t.update(id, r); return s; };

test('an account with no page is Inactive; an open quiet one is Idle', () => {
  const t = new ActivityTracker();
  assert.equal(t.state('a'), 'inactive');
  assert.equal(t.update('a', { hasView: false }), 'inactive');
  assert.equal(t.update('a', open()), 'idle');
  assert.equal(t.update('a', { hasView: false }), 'inactive');
});

test('loading is Working at once; busy CPU or sound needs two readings; it ends after two quiet readings', () => {
  const t = new ActivityTracker();
  assert.equal(t.update('a', open({ loading: true })), 'working');
  assert.equal(t.update('a', open()), 'working');                    // one quiet reading is not the end
  assert.equal(t.update('a', open()), 'idle');
  const seen = o => open({ viewed: true, ...o });                    // (watching it, so it never becomes Waiting here)
  assert.equal(t.update('a', seen({ cpu: 40 })), 'idle');            // one busy reading is a blip
  assert.equal(t.update('a', seen({ cpu: 40 })), 'working');
  assert.equal(t.update('a', seen({ audible: true })), 'working');
  assert.equal(t.update('a', seen({ cpu: 1 })), 'working'); assert.equal(t.update('a', seen({ cpu: 1 })), 'idle');
});

test('Waiting: real work finished while you were elsewhere; cleared when you view it', () => {
  const t = new ActivityTracker();
  run(t, 'a', 5, open({ cpu: 30 }));                                  // working in the background
  assert.equal(t.state('a'), 'working');
  assert.equal(run(t, 'a', 2, open()), 'waiting');                    // finished while not viewed
  assert.equal(run(t, 'a', 10, open()), 'waiting');                   // and stays so
  assert.equal(t.update('a', open({ viewed: true })), 'idle');        // you looked
  assert.equal(run(t, 'a', 5, open()), 'idle');
});

test('no Waiting when you were watching, or when it was only a page load', () => {
  const t = new ActivityTracker();
  run(t, 'a', 5, open({ cpu: 30, viewed: true })); assert.equal(run(t, 'a', 2, open({ viewed: true })), 'idle');
  run(t, 'b', 6, open({ loading: true })); assert.equal(run(t, 'b', 2, open()), 'idle');   // a background page that just loaded is not news
});

test('a title change while you are elsewhere is Waiting, unless the page is still settling', () => {
  const t = new ActivityTracker();
  t.update('a', open()); t.noteLoaded('a', 1000);
  t.noteTitle('a', false, 2000); assert.equal(t.update('a', open()), 'idle');       // 1 s after load: settling
  t.noteTitle('a', false, 9000); assert.equal(t.update('a', open()), 'waiting');
  t.update('a', open({ viewed: true })); t.noteTitle('a', true, 20000); assert.equal(t.update('a', open({ viewed: true })), 'idle');   // viewing it: not news
  t.noteTitle('x', false, 99999); assert.equal(t.state('x'), 'inactive');            // unknown or closed accounts are ignored
});

test('a page that says it is busy (a reply streaming in) counts as Working even with no CPU use or loading', () => {
  const { ActivityTracker } = require('../src/activity');
  const t = new ActivityTracker();
  const r = { hasView: true, loading: false, audible: false, cpu: 0, viewed: true, pageBusy: true };
  t.update('a', r); assert.equal(t.update('a', r), 'working');
  const q = { ...r, pageBusy: false };
  t.update('a', q); assert.equal(t.update('a', q), 'idle');
});
