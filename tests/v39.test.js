'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('v39: every Settings page draws (the Resources page broke once when a shared helper moved)', async t => {
  let draw; try { require('playwright'); draw = require('./helpers_settingsdraw'); } catch { t.skip('playwright not available'); return; }
  const out = await draw();
  for (const [cat, r] of Object.entries(out)) { assert.ok(!r.err, cat + ': ' + r.err); assert.ok(r.h, cat + ' drew no heading'); }
  assert.ok(out.resources.n >= 5, 'Resources shows its settings');
});
test('v39: the checkbox helper lives at the Settings dialog level', () => {
  const s = read('ui/settings.js'); const i = s.indexOf('const check = '), g = s.indexOf('function drawGeneral');
  assert.ok(i > 0 && i < g, 'check is defined before drawGeneral, outside it');
});
test('v39: Alarm & highlight starts on No time', () => {
  const s = read('ui/ui.js'); assert.match(s, /let mode = live \? 'at' : 'none'/);
});
test('v39: rows keep their size and the list scrolls; every style has CSS and an index entry', () => {
  const css = read('ui/ui.css'); assert.match(css, /\.acclist>\*\{flex:none\}/);
  for (const v of ['fill', 'bar', 'outline', 'bold', 'color']) assert.ok(css.includes(`body[data-sel~="${v}"]`), v);
  assert.match(read('ui/settingsindex.js'), /id: 'selStyle'/); assert.match(read('ui/settings.js'), /'data-sid': 'selStyle'/);
  assert.match(read('ui/ui.js'), /selList\(S\.ui\)/);
});
