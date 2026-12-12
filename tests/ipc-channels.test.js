'use strict';
// The page can only call the channels listed in src/preload.js; anything else is rejected with "bad channel" and the button that made the call
// silently does nothing. This checks that every channel the pages call is listed and has a handler in the main process.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'src');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const allowed = new Set([...read('preload.js').matchAll(/'([a-z]+:[A-Za-z]+)'/g)].map(m => m[1]));
const handled = new Set([...read('main.js').matchAll(/(?:handle|ipcMain\.handle)\('([^']+)'/g)].map(m => m[1]));
const pages = fs.readdirSync(path.join(root, 'ui')).filter(f => f.endsWith('.js') && f !== 'build.js');

test('every channel a page invokes is allowed by the preload', () => {
  const missing = [];
  for (const f of pages) for (const m of read('ui/' + f).matchAll(/\bsb\.invoke\(\s*'([^']+)'/g)) if (!allowed.has(m[1])) missing.push(`${m[1]} (ui/${f})`);
  assert.deepEqual(missing, []);
});

test('every channel a page invokes has a handler in the main process', () => {
  const missing = [];
  for (const f of pages) for (const m of read('ui/' + f).matchAll(/\bsb\.invoke\(\s*'([^']+)'/g)) if (!handled.has(m[1])) missing.push(`${m[1]} (ui/${f})`);
  assert.deepEqual(missing, []);
});

test('Free memory uses a channel that is both allowed and handled', () => {
  assert.ok(allowed.has('res:free') && handled.has('res:free'));
});

// Electron refuses to start ("Attempted to register a second handler") when two handlers share a name.
test('no channel has two handlers', () => {
  const all = [...read('main.js').matchAll(/(?:handle|ipcMain\.handle|\bh)\('([a-z]+:[A-Za-z:]+)'/g)].map(m => m[1]);
  const dup = all.filter((c, i) => all.indexOf(c) !== i);
  assert.deepEqual([...new Set(dup)], []);
});

test('every channel a page calls through call() is allowed and handled too', () => {
  const missing = [];
  for (const f of pages) for (const m of read('ui/' + f).matchAll(/\bcall\(\s*'([a-z]+:[A-Za-z]+)'/g)) if (!allowed.has(m[1]) || !handled.has(m[1])) missing.push(`${m[1]} (ui/${f})`);
  assert.deepEqual(missing, []);
});
