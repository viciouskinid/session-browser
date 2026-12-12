'use strict';
// Back and Forward through the selected accounts: one trail per website tab, like a browser's history.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Trails, MAX } = require('../src/trail');
const world = { alive: new Set(['a1', 'a2', 'a3', 'b1', 'b2']), ws: { a1: 'A', a2: 'A', a3: 'A', b1: 'B', b2: 'B' } };
const mk = () => new Trails((w, id) => world.alive.has(id) && world.ws[id] === w);
const sel = (t, w, id) => { t.record(w, id); };

test('nothing to go back or forward to until accounts have been selected', () => {
  const t = mk();
  assert.deepEqual(t.state('A'), { back: false, forward: false });
  sel(t, 'A', 'a1'); assert.deepEqual(t.state('A'), { back: false, forward: false });   // the first selection is the starting point
  assert.equal(t.step('A', -1), null); assert.equal(t.step('A', 1), null);
});

test('Back and Forward walk the accounts in the order they were selected', () => {
  const t = mk(); sel(t, 'A', 'a1'); sel(t, 'A', 'a2'); sel(t, 'A', 'a3');
  assert.deepEqual(t.state('A'), { back: true, forward: false });
  assert.equal(t.step('A', -1), 'a2'); assert.equal(t.step('A', -1), 'a1'); assert.equal(t.step('A', -1), null);
  assert.deepEqual(t.state('A'), { back: false, forward: true });
  assert.equal(t.step('A', 1), 'a2'); assert.equal(t.step('A', 1), 'a3'); assert.equal(t.step('A', 1), null);
});

test('selecting a new account after going back drops what was ahead, like a browser; re-selecting the current one adds nothing', () => {
  const t = mk(); sel(t, 'A', 'a1'); sel(t, 'A', 'a2'); sel(t, 'A', 'a3');
  t.step('A', -1); t.step('A', -1);            // now at a1
  sel(t, 'A', 'a1'); assert.deepEqual(t.state('A'), { back: false, forward: true });   // same account: unchanged, forward kept
  sel(t, 'A', 'a3');                            // a new place: a2 and the old a3 are gone from ahead
  assert.deepEqual(t.state('A'), { back: true, forward: false });
  assert.equal(t.step('A', -1), 'a1');
});

test('each website tab has its own trail', () => {
  const t = mk(); sel(t, 'A', 'a1'); sel(t, 'A', 'a2'); sel(t, 'B', 'b1'); sel(t, 'B', 'b2');
  assert.equal(t.step('B', -1), 'b1'); assert.equal(t.step('B', -1), null);
  assert.equal(t.step('A', -1), 'a1');         // A is untouched by B's steps
  t.drop('B'); assert.deepEqual(t.state('B'), { back: false, forward: false });
});

test('a removed account is skipped, and the buttons reflect what is left', () => {
  const t = mk(); sel(t, 'A', 'a1'); sel(t, 'A', 'a2'); sel(t, 'A', 'a3');
  world.alive.delete('a2');
  assert.equal(t.step('A', -1), 'a1');         // a2 is skipped
  assert.equal(t.step('A', 1), 'a3');
  world.alive.delete('a1'); world.alive.delete('a3');
  assert.deepEqual(t.state('A'), { back: false, forward: false });
  world.alive.add('a1'); world.alive.add('a2'); world.alive.add('a3');
});

test('an account that moved to another tab is not offered in the old tab\'s trail', () => {
  const t = mk(); sel(t, 'A', 'a1'); sel(t, 'A', 'a2');
  world.ws.a1 = 'B'; assert.equal(t.step('A', -1), null); world.ws.a1 = 'A';
});

test('the trail is capped, keeping the most recent places', () => {
  const t = mk(); for (let i = 0; i < MAX + 20; i++) sel(t, 'A', i % 2 ? 'a1' : 'a2');
  let n = 0; while (t.step('A', -1)) n++;
  assert.ok(n <= MAX - 1);
});
