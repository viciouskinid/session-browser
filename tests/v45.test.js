'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const Tasks = require('../src/ui/tasks.js'), { Store } = require('../src/store');
const mk = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb45-')), 'm.json'));
const st = (type, o = {}) => ({ type, ...o });

test('v45: a retry is safe only if nothing could have been sent before the failing step', () => {
  const click = st('click', { loc: { tag: 'button', text: 'x' } }), type = st('type', { text: 'hi' }), enter = st('key', { key: 'Enter' }), wait = st('wait', { seconds: 1 });
  assert.equal(Tasks.retrySafe([click, type, enter, click], 0), true);    // failed at the very first step
  assert.equal(Tasks.retrySafe([click, type, enter, click], 2), true);    // failed at the Enter step itself: not sent
  assert.equal(Tasks.retrySafe([click, type, enter, click], 3), false);   // Enter already pressed
  assert.equal(Tasks.retrySafe([click, type, click, click], 3), false);   // a click after typing may have sent it
  assert.equal(Tasks.retrySafe([click, click, wait, type], 3), true);     // only focusing clicks before any typing
  assert.equal(Tasks.retrySafe([], 0), true);
});
test('v45: the saved page address is kept with the action; junk is dropped', () => {
  const t = Tasks.normalizeTask({ steps: [{ type: 'key', key: 'Enter' }], url: 'https://claude.ai/new' }); assert.equal(t.url, 'https://claude.ai/new');
  assert.equal(Tasks.normalizeTask({ steps: [{ type: 'key', key: 'Enter' }], url: 'javascript:alert(1)' }).url, null);
  assert.equal(Tasks.normalizeTask({ steps: [{ type: 'key', key: 'Enter' }] }).url, null);
  const store = mk(); store.data.sessions.push({ id: 'a1', status: 'assigned', label: 'A', workspaceId: 'w' });
  store.setTask('a1', { steps: [{ type: 'key', key: 'Enter' }], url: 'https://x.test/a?b=1' }); assert.equal(store.session('a1').task.url, 'https://x.test/a?b=1');
});
test('v45: retry settings: once is the default, 0/1/2 are the choices, safe-only is on by default', () => {
  const m = read('main.js'); assert.match(m, /retries: \[0, 1, 2\]\.includes\(u\.taskRetry\) \? u\.taskRetry : 1, retrySafe: u\.taskRetrySafe !== false/);
  const s = mk(); s.setSettings({ taskRetry: 2 }); assert.equal(s.data.ui.taskRetry, 2); s.setSettings({ taskRetry: 5 }); assert.equal(s.data.ui.taskRetry, 2); s.setSettings({ taskRetry: 0 }); assert.equal(s.data.ui.taskRetry, 0);
  s.setSettings({ taskRetrySafe: false }); assert.equal(s.data.ui.taskRetrySafe, false);
  assert.match(read('ui/settings.js'), /radio\('taskRetry'/); assert.match(read('ui/settings.js'), /'data-sid': 'taskRetrySafe'/);
  assert.match(read('ui/settingsindex.js'), /id: 'taskRetry'/); assert.match(read('ui/settingsindex.js'), /id: 'taskRetrySafe'/);
});
test('v45: the run retries by loading the saved address, only for real failures', () => {
  const m = read('main.js'); const i = m.indexOf('let tries = 0;'), body = m.slice(i, i + 900);
  assert.match(body, /!result\.ok && !result\.stopped && !\(diag && diag\.limit\) && tries < cfg\.retries/); assert.match(body, /took too long/); assert.match(body, /Tasks\.retrySafe\(steps/);
  assert.match(m, /async function refreshForRetry\(wc, url, aborted\)/); assert.match(m, /Tasks\.sameSite\(wc\.getURL\(\), url\)/); assert.match(m, /reloadIgnoringCache/);
  assert.match(m, /handle\('task:pageurl'/); assert.match(read('preload.js'), /'task:pageurl'/);
});
test('v45: the dialog saves the page address when it opens, and shows it with Use this page / Clear', () => {
  const d = read('ui/taskdialog.js'); assert.match(d, /if \(!pageUrl\) grabUrl\(\)/); assert.match(d, /show, url: pageUrl/); assert.match(d, /'Use this page'/); assert.match(d, /url: pageUrl, base, steps:/);
  assert.ok(!/recstart[^\n]*url/.test(d), 'recording does not touch the address');
});
test('v45: an AM time pasted for today that has passed moves the date to tomorrow', () => {
  const d = read('ui/taskdialog.js'); assert.match(d, /Number\(hm\.slice\(0, 2\)\) < 12 && hm <= Tasks\.hm\(nowMs\)/); assert.match(d, /Tasks\.tomorrow\(nowMs\)/);
  assert.equal(Tasks.tomorrow(new Date(2026, 11, 31, 10).getTime()), '2027-01-01'); assert.equal(Tasks.tomorrow(new Date(2026, 9, 3, 23, 30).getTime()), '2026-10-04');
});
test('v45: half-filled row is the accent on one side and the account’s own colour on the other', () => {
  const css = read('ui/ui.css');
  assert.match(css, /body\[data-sel~="half"\] \.item\.sel\{background:linear-gradient\(135deg,var\(--selA,[^;]*\) 50%,var\(--abg,var\(--accent-bg\)\) 50%\)\}/);
  assert.match(css, /body\[data-sel~="halfr"\] \.item\.sel\{background:linear-gradient\(135deg,var\(--abg,var\(--accent-bg\)\) 50%,var\(--selA,[^;]*\) 50%\)\}/);
});
