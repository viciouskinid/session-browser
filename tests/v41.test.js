'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const Alarm = require('../src/ui/alarm.js'), { Store } = require('../src/store');
const mk = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb41-')), 'm.json'));

test('v41: recent colours keep only non-standard colours, newest first, no repeats, at most 8', () => {
  let l = [];
  for (const c of ['#e5484d', '#112233', '#445566', '#112233', 'red', '#abcdef']) l = Alarm.pushColor(l, c);
  assert.deepEqual(l, ['#abcdef', '#112233', '#445566']);
  let m = []; for (let i = 0; i < 12; i++) m = Alarm.pushColor(m, '#1000' + (10 + i));
  assert.equal(m.length, 8); assert.equal(m[0], '#100021');
});
test('v41: recent colours are saved and cleaned by the store', () => {
  const st = mk(); st.setSettings({ recentColors: ['#AABBCC', '#e5484d', 'nope', '#aabbcc'] });
  assert.deepEqual(st.data.ui.recentColors, ['#aabbcc']);
  assert.match(read('main.js'), /recentColors: Alarm\.pushColor/); assert.match(read('ui/ui.js'), /'Recent colours'/);
});
test('v41: the timed-action dialog starts on Once, has one Record button with a "no input to the website" box ticked by default', () => {
  const d = read('ui/taskdialog.js');
  assert.match(d, /\['once', 'Once'\], \['daily'/); assert.match(d, /'No schedule'/);
  assert.match(d, /const quiet = el\('input', \{ type: 'checkbox', checked: true/); assert.ok(!/Pick steps/.test(d));
  assert.match(d, /task:recstart', s\.id, pick\)/); assert.match(d, /const pick = quiet\.checked/);
});
test('v41: recording changes only the draft; Save sets it and Cancel sets nothing', () => {
  const m = read('main.js'), d = read('ui/taskdialog.js'), ui = read('ui/ui.js');
  const rs = m.slice(m.indexOf('async function recStop'), m.indexOf("ipcMain.on('task:recstep'"));
  assert.ok(!/setTask/.test(rs), 'recStop never writes to the account');
  assert.match(rs, /steps: save \? steps : \[\]/); assert.match(ui, /taskDialog\(s, Array\.isArray\(steps\)/);
  assert.match(d, /let tkDraft = null/); assert.match(d, /tkDraft = draft/);
  assert.match(d, /const done = fn => \{ tkDraft = null;/, 'Cancel and Save drop the draft');
});
test('v41: hidden weekday chips and time box really hide', () => { assert.match(read('ui/ui.css'), /\.tkdays\[hidden\]/); });
