'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const Tasks = require('../src/ui/tasks.js'), { Store } = require('../src/store');
const mk = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb40-')), 'm.json'));

test('v40: selected-account styles are a list of ticked options; bad ones are dropped', () => {
  const st = mk();
  st.setSettings({ selStyles: ['bar', 'outline', 'zigzag', 'bar', 'dot'] }); assert.deepEqual(st.data.ui.selStyles, ['bar', 'outline', 'dot']);
  st.setSettings({ selStyles: [] }); assert.deepEqual(st.data.ui.selStyles, []);
  st.setSettings({ selStyles: 'fill' }); assert.deepEqual(st.data.ui.selStyles, [], 'a non-list is ignored');
  const css = read('ui/ui.css'); for (const v of ['fill', 'bar', 'rbar', 'outline', 'bold', 'color', 'underline', 'dot', 'arrow', 'ring']) assert.ok(css.includes(`body[data-sel~="${v}"]`), v);
  const ui = read('ui/ui.js'); assert.match(ui, /document\.body\.dataset\.sel = selList\(S\.ui\)\.join/);
  assert.match(read('ui/settings.js'), /type: 'checkbox', value: v/);
});
test('v40: "Just run it" catch-up is saved and makes a very late run fire', () => {
  const st = mk(); st.setSettings({ taskCatchUp: 99999 }); assert.equal(st.data.ui.taskCatchUp, 99999);
  st.setSettings({ taskCatchUp: 500 }); assert.equal(st.data.ui.taskCatchUp, 99999, '500 minutes is not an allowed choice');
  const sc = Tasks.normalizeSchedule({ kind: 'daily', time: '07:00', enabled: true, lastKey: '' });
  const now = Tasks.scheduledAt(sc, Date.now()) + 20 * 3600000;   // twenty hours after the last 7:00
  assert.equal(Tasks.due(sc, now, { graceMin: 10 }).fire, false);
  const d = Tasks.due(sc, now, { graceMin: 99999 }); assert.equal(d.fire, true); assert.equal(d.catchUp, true);
  assert.match(read('ui/settings.js'), /99999, 'Just run it, however late'/);
});
test('v40: recording shows its steps live and has a pick mode that the website never sees', () => {
  const ui = read('ui/ui.js'), m = read('main.js'), pre = read('sitepreload.js'), ch = read('preload.js');
  assert.match(read('ui/recorder.html'), /id="steps"/); assert.ok(ui); assert.match(m, /recent: recorder\.steps\.slice\(-5\)/);   // v64: the live steps are in the recorder box
  assert.match(m, /handle\('task:recadd'/); assert.match(ch, /'task:recadd'/); assert.match(m, /task:recstart', \(id, pick\)/);
  assert.match(pre, /stopImmediatePropagation/); assert.match(pre, /'pointerdown'.*'click'/s);
  
});
test('v40: a small clock marks an account that has a timed action on', () => {
  assert.match(read('ui/ui.js'), /class: 'tkicon'/); assert.match(read('ui/ui.css'), /\.tkicon\{position:absolute;left:-5px;top:-5px/);
});
