'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const Tasks = require('../src/ui/tasks.js'), { Store } = require('../src/store');
const mk = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb43-')), 'm.json'));

test('v43: a time is found in pasted text, and dates are not mistaken for times', () => {
  const T = Tasks.timeIn;
  assert.equal(T('send at 9:15 pm please'), '21:15'); assert.equal(T('9am'), '09:00'); assert.equal(T('at 9.30am'), '09:30'); assert.equal(T('12 am'), '00:00'); assert.equal(T('12:05 PM'), '12:05');
  assert.equal(T('21:30'), '21:30'); assert.equal(T('Run at 7:05 tomorrow'), '07:05'); assert.equal(T('1:45 p.m.'), '13:45');
  assert.equal(T('2026-12-05'), null); assert.equal(T('call 0412 345 678'), null); assert.equal(T('25:00'), null); assert.equal(T('13 pm'), null); assert.equal(T(''), null); assert.equal(T('version 3.5'), null);
});
test('v43: pasting sets the time only outside text boxes', () => {
  const d = read('ui/taskdialog.js');
  assert.match(d, /textarea, input:not\(\[type=time\]\):not\(\[type=date\]\):not\(\[type=checkbox\]\), \[contenteditable=true\]'\)\) return/);
  assert.match(d, /Tasks\.timeIn\(text\)/); assert.match(d, /unhook\(\); scrim\.hidden = true/);
});
test('v43: the Record button closes the dialog before waiting for the website', () => {
  const d = read('ui/taskdialog.js'); const i = d.indexOf('const startRec'), body = d.slice(i, d.indexOf('const running', i));
  assert.ok(body.indexOf('scrim.hidden = true') < body.indexOf("await sb.invoke('task:recstart'"), 'closes first');
  assert.match(body, /taskDialog\(s, null\)/, 'comes back with the draft if it cannot start');
});
test('v43: pick mode records typing and keys itself and skips password boxes', () => {
  const p = read('sitepreload.js'); assert.match(p, /if \(t === 'keydown'\) pickKey\(e\)/); assert.match(p, /function pickKey/); assert.match(p, /pickSecret/);
});
test('v43: a "Once" action ends with its run or its miss: the time goes, steps and log stay', () => {
  const m = read('main.js'); assert.match(m, /function endOnce/); assert.match(m, /if \(how === 'schedule'\) endOnce\(id\)/); assert.match(m, /endOnce\(s\.id\); push\(\);/);
});
test('v43: removing the schedule keeps the steps and the log', () => {
  const st = mk();
  st.data.sessions.push({ id: 'a1', status: 'assigned', label: 'A', workspaceId: 'w' });
  const t = { steps: [{ type: 'key', key: 'Enter' }], schedule: { kind: 'once', date: '2099-01-01', time: '09:00', enabled: true }, show: null };
  st.setTask('a1', t, Date.now()); st.recordRun('a1', { at: Date.now(), ok: true, how: 'schedule', steps: 1, total: 1, message: '' });
  const cur = st.session('a1').task; st.setTask('a1', { ...cur, schedule: null }, Date.now());
  const after = st.session('a1').task; assert.equal(after.schedule, null); assert.equal(after.steps.length, 1); assert.equal(after.log.length, 1);
});
test('v43: the run log is in memory only, shown in Settings, and clearable', () => {
  const m = read('main.js'), s = read('ui/settings.js');
  assert.match(m, /const runLog = \[\]/); assert.match(m, /handle\('task:log'/); assert.match(m, /handle\('task:logclear'/);
  assert.ok(!/runLog/.test(read('store.js')), 'never written to disk');
  assert.match(read('preload.js'), /'task:log','task:logclear'/); assert.match(s, /'data-sid': 'taskLog'/); assert.match(read('ui/settingsindex.js'), /id: 'taskLog'/);
  assert.match(s, /window\.tkLogRefresh = null/); assert.match(read('ui/ui.js'), /window\.tkLogRefresh\(\)/);
});
test('v43: half-filled selected row: a 45 degree divider through the middle, left or right (colours: see v45)', () => {
  const css = read('ui/ui.css'); assert.match(css, /body\[data-sel~="half"\] \.item\.sel\{background:linear-gradient\(135deg,/); assert.match(css, /body\[data-sel~="halfr"\] \.item\.sel\{background:linear-gradient\(135deg,/);
  const st = mk(); st.setSettings({ selStyles: ['half', 'bar', 'halfr', 'nope'] }); assert.deepEqual(st.data.ui.selStyles, ['half', 'bar', 'halfr']);
});
