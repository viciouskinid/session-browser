'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const Tasks = require('../src/ui/tasks');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const NOW = new Date(2026, 11, 13, 9, 0).getTime();   // Sun 13 Dec 2026

test('v56: dates in copied text', () => {
  const d = t => Tasks.dateIn(t, NOW);
  assert.equal(d('Due 2026-12-20 17:10'), '2026-12-20');
  assert.equal(d('Meeting on 14 Dec 2026 at 5pm'), '2026-12-14');
  assert.equal(d('Mon 14th December'), '2026-12-14');
  assert.equal(d('December 24, 2026'), '2026-12-24');
  assert.equal(d('Dec 5'), '2027-12-05');          // already passed this year: next time round
  assert.equal(d('Opens 3 Jan'), '2027-01-03');
  assert.equal(d('14/12/2026'), '2026-12-14');       // day first
  assert.equal(d('5/1/27 9am'), '2027-01-05');
  assert.equal(d('20.12.2026'), '2026-12-20');
  assert.equal(d('see you tomorrow at 5'), '2026-12-14');
  assert.equal(d('today 9pm'), '2026-12-13');
});
test('v56: things that are not dates', () => {
  const d = t => Tasks.dateIn(t, NOW);
  assert.equal(d('30 Feb 2026'), null); assert.equal(d('31/04/2026'), null);
  assert.equal(d('at 9.15 pm'), null); assert.equal(d('5:10 PM'), null); assert.equal(d('May I ask 5pm'), null);
  assert.equal(d('version 1.2.3'), null); assert.equal(d(''), null);
  assert.equal(d('call me in May 5pm'), null);
});
test('v56: dates and times together', () => {
  const t = '14 Dec 2026, 5:10 PM';
  assert.equal(Tasks.dateIn(t, NOW), '2026-12-14'); assert.equal(Tasks.timeIn(t), '17:10');
  assert.equal(Tasks.dateIn('2026-12-14 17:10', NOW), '2026-12-14'); assert.equal(Tasks.timeIn('2026-12-14 17:10'), '17:10');
});
test('v56: the card, the handler and the dialog are wired', () => {
  assert.ok(src('preload.js').includes("'task:when'")); assert.match(src('main.js'), /handle\('task:when'/);
  assert.match(src('main.js'), /const time = Tasks\.timeIn\(t\), date = Tasks\.dateIn\(t\)/);
  assert.match(src('main.js'), /setTaskWhen\(cur\.sid, \{ date: cur\.date, time: cur\.time, url: cur\.url \}\)/);
  assert.match(src('ui/taskdialog.js'), /function taskDialog\(s, recorded, prefillTime, prefillDate\)/);
  assert.doesNotMatch(src('ui/ui.js'), /new Date\(/);
});
test('v56: moving a timed action keeps its steps and log, becomes "once", and takes the page', () => {
  const os = require('os'), { Store } = require('../src/store');
  const s = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb56-')), 's.json'));
  const ws = s.addWorkspace('x', 'https://claude.ai/'), a = s.addSession(ws.id); s.assign(a.id, 'Me');
  const old = { steps: [{ type: 'wait', seconds: 1 }], schedule: { kind: 'daily', time: '09:00', enabled: true, lastKey: '' }, url: 'https://claude.ai/old', log: [] };
  s.setTask(a.id, Tasks.check(old).task);
  const sess = s.session(a.id);
  const r = Tasks.check({ ...sess.task, log: undefined, schedule: { kind: 'once', date: '2030-12-14', time: '17:10', enabled: true, lastKey: '' }, url: 'https://claude.ai/chat/abc' });
  assert.ok(r.ok, r.error);
  const t = s.setTask(a.id, { ...r.task, log: sess.task.log });
  assert.equal(t.schedule.kind, 'once'); assert.equal(t.schedule.date, '2030-12-14'); assert.equal(t.schedule.time, '17:10');
  assert.equal(t.url, 'https://claude.ai/chat/abc'); assert.equal(t.steps.length, 1);
});
