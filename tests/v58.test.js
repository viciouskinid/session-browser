'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v58: the copied time or date offer is a toast above the page, not a card under it', () => {
  const m = src('main.js'), u = src('ui/ui.js');
  assert.match(m, /showToast\(\{ kind: 'clip'/); assert.match(m, /cur\.kind === 'clip'/); assert.match(m, /action === 'update'/);
  assert.doesNotMatch(m, /send\('clip:time'/); assert.doesNotMatch(u, /#cliptime/); assert.doesNotMatch(src('ui/index.html'), /cliptime/);
  assert.match(m, /label: 'Update timed action', primary: true/);
});
test('v58: a time on its own can also update the timed action', () => {
  const m = src('main.js');
  assert.match(m, /function setTaskWhen\(id, w\)/); assert.match(m, /else if \(old && old\.kind !== 'once'\) schedule = \{ \.\.\.old, time:/);
  assert.match(m, /handle\('task:when', \(id, w\) => setTaskWhen\(id, w\)\)/);
});
