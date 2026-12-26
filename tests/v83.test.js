'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const Alarm = require('../src/ui/alarm');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v83: a Neon column as tall as More, with no colour repeated anywhere', () => {
  assert.deepStrictEqual(Alarm.COLUMNS.map(c => c[0]), ['Standard', 'Pastel', 'More', 'Neon']);
  assert.strictEqual(Alarm.COLUMNS[3][1].length, 14);
  const all = Alarm.COLUMNS.flatMap(c => c[1].map(x => x[1]));
  assert.strictEqual(new Set(all).size, all.length);
});
test('v83: Recent keeps the last 8 colours from any column, newest first, without repeats', () => {
  let l = []; for (const c of ['#e5484d', '#39ff14', '#E5484D', '#123456', 'junk']) l = Alarm.pushUsed(l, c);
  assert.deepStrictEqual(l, ['#123456', '#e5484d', '#39ff14']);
  for (let i = 0; i < 12; i++) l = Alarm.pushUsed(l, '#0000' + (16 + i).toString(16));
  assert.strictEqual(l.length, 8);
});
test('v83: Highlight is a submenu and the panel starts with Recent, without a Clear button', () => {
  const m = src('main.js'); assert.match(m, /label: 'Highlight', submenu:/); assert.doesNotMatch(m, /label: 'Highlight…'/);
  assert.doesNotMatch(src('ui/highlight.html'), /id="clear"/);
  assert.match(src('ui/highlight.js'), /column\('Recent', recent\), \.\.\.d\.columns/);
});
