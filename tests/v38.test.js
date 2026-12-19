'use strict';
// v38: timed actions. The pure rules (src/ui/tasks.js), the runner (src/taskrun.js, run against a fake page), storage, and the wiring.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const Tasks = require('../src/ui/tasks');
const taskrun = require('../src/taskrun');
const { Store } = require('../src/store');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const at = (y, mo, d, h, mi, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();   // local time, so the tests do not depend on the time zone

test('steps: each kind is checked, tidied and described', () => {
  const ok = s => { const r = Tasks.normalizeStep(s); assert.ok(r.ok, JSON.stringify(r)); return r.step; };
  const bad = s => { const r = Tasks.normalizeStep(s); assert.equal(r.ok, false); return r.error; };
  assert.deepEqual(ok({ type: 'click', loc: { tag: 'button', text: ' Send  now ', junk: 1 }, timeout: 500 }), { type: 'click', loc: { tag: 'button', text: 'Send now' }, timeout: 120 });
  assert.match(bad({ type: 'click', loc: {} }), /which element/);
  assert.match(bad({ type: 'click', loc: { tag: 'button' } }), /which element/);   // a tag alone names nothing
  assert.equal(ok({ type: 'type', text: 'a\r\nb' }).text, 'a\nb');
  assert.match(bad({ type: 'type', text: '' }), /enter the text/);
  assert.equal(ok({ type: 'type', text: 'x'.repeat(6000) }).text.length, Tasks.MAX_TEXT);
  assert.deepEqual(ok({ type: 'key', key: 'Enter', ctrl: 1 }), { type: 'key', key: 'Enter', ctrl: true });
  assert.match(bad({ type: 'key', key: 'F13' }), /Choose a key/);
  assert.equal(ok({ type: 'wait', seconds: '2.55' }).seconds, 2.6 > 2.55 ? 2.6 : 2.5);
  assert.match(bad({ type: 'wait', seconds: 0 }), /seconds/); assert.match(bad({ type: 'wait', seconds: 9999 }), /seconds/);
  assert.equal(ok({ type: 'goto', url: 'https://example.com/a b' }).url, 'https://example.com/a%20b');
  assert.match(bad({ type: 'goto', url: 'javascript:alert(1)' }), /http/); assert.match(bad({ type: 'goto', url: 'example.com' }), /full address/);
  assert.equal(ok({ type: 'scroll', dy: 99999 }).dy, 5000); assert.match(bad({ type: 'scroll', dy: 0 }), /pixels/);
  assert.match(bad({ type: 'eval', code: 'x' }), /Unknown/); assert.match(bad(null), /Unknown/);
  assert.equal(Tasks.describe(ok({ type: 'click', loc: { tag: 'button', label: 'Send message' } })), 'Click “Send message” (button)');
  assert.equal(Tasks.describe(ok({ type: 'key', key: 'Enter', shift: true, ctrl: true })), 'Press Ctrl+Shift+Enter');
  assert.equal(Tasks.describe(ok({ type: 'scroll', dy: -300 })), 'Scroll up 300 px');
});

test('keys: Enter and Space send the "char" event too; Ctrl combinations do not', () => {
  const names = e => e.map(x => x.type + ':' + x.keyCode + (x.modifiers.length ? '+' + x.modifiers.join('+') : '')).join(' ');
  assert.equal(names(Tasks.keyEvents({ key: 'Enter' })), 'keyDown:Enter char:\r keyUp:Enter');
  assert.equal(names(Tasks.keyEvents({ key: 'Enter', ctrl: true })), 'keyDown:Enter+control keyUp:Enter+control');
  assert.equal(names(Tasks.keyEvents({ key: 'Tab' })), 'keyDown:Tab keyUp:Tab');
  assert.equal(names(Tasks.keyEvents({ key: 'ArrowDown' })), 'keyDown:Down keyUp:Down');
  assert.equal(names(Tasks.keyEvents({ key: 'Space' })), 'keyDown:Space char:  keyUp:Space');
  assert.deepEqual(Tasks.keyEvents({ key: 'Nope' }), []);
});

test('websites: a go-to step stays on the account’s own site', () => {
  assert.ok(Tasks.sameSite('https://claude.ai/new', 'https://claude.ai/chat/1'));
  assert.ok(Tasks.sameSite('https://www.example.co.uk/', 'https://shop.example.co.uk/x'));
  assert.ok(!Tasks.sameSite('https://claude.ai/', 'https://evil.example/'));
  assert.ok(!Tasks.sameSite('https://example.co.uk/', 'https://other.co.uk/'));
  assert.ok(!Tasks.sameSite('not a url', 'https://claude.ai/'));
});

test('schedule: the most recent and the next moment, for every kind', () => {
  const daily = Tasks.normalizeSchedule({ kind: 'daily', time: '7:30' });
  assert.equal(daily.time, '07:30'); assert.equal(daily.enabled, true);
  assert.equal(Tasks.scheduledAt(daily, at(2026, 12, 2, 9, 0)), at(2026, 12, 2, 7, 30));
  assert.equal(Tasks.scheduledAt(daily, at(2026, 12, 2, 6, 0)), at(2026, 12, 1, 7, 30));   // not yet today: yesterday's
  assert.equal(Tasks.nextAt(daily, at(2026, 12, 2, 9, 0)), at(2026, 12, 3, 7, 30));
  assert.equal(Tasks.nextAt(daily, at(2026, 12, 2, 6, 0)), at(2026, 12, 2, 7, 30));
  // 2 December 2026 is a Wednesday (3); Mon-Fri
  const wk = Tasks.normalizeSchedule({ kind: 'days', time: '07:30', days: [1, 2, 3, 4, 5, 5, 9] });
  assert.deepEqual(wk.days, [1, 2, 3, 4, 5]);
  assert.equal(Tasks.nextAt(wk, at(2026, 12, 4, 9, 0)), at(2026, 12, 7, 7, 30));            // Friday morning done: next is Monday
  assert.equal(Tasks.scheduledAt(wk, at(2026, 12, 6, 12, 0)), at(2026, 12, 4, 7, 30));      // Sunday: the last was Friday
  const once = Tasks.normalizeSchedule({ kind: 'once', time: '18:00', date: '2026-12-05' });
  assert.equal(Tasks.nextAt(once, at(2026, 12, 4, 9, 0)), at(2026, 12, 5, 18, 0));
  assert.equal(Tasks.nextAt(once, at(2026, 12, 5, 19, 0)), null);
  assert.equal(Tasks.scheduledAt(once, at(2026, 12, 4, 9, 0)), null);
  assert.equal(Tasks.normalizeSchedule({ kind: 'days', time: '07:30', days: [] }), null);
  assert.equal(Tasks.normalizeSchedule({ kind: 'once', time: '07:30' }), null);
  assert.equal(Tasks.normalizeSchedule({ kind: 'daily', time: '25:00' }), null);
  assert.equal(Tasks.nextAt({ ...daily, enabled: false }, at(2026, 12, 2, 6, 0)), null);
});

test('due: on time runs, late runs only within the allowance, otherwise it is missed, and each moment is handled once', () => {
  const s0 = Tasks.normalizeSchedule({ kind: 'daily', time: '07:30' }), t = at(2026, 12, 2, 7, 30);
  assert.deepEqual(Tasks.due(s0, t + 3000, {}), { fire: true, key: String(t), late: 3000, catchUp: false });
  const s1 = { ...s0, lastKey: String(t) };
  assert.deepEqual(Tasks.due(s1, t + 3000, {}), { fire: false });                       // already handled
  const late = Tasks.due(s0, t + 8 * 60000, { graceMin: 10 }); assert.equal(late.fire, true); assert.equal(late.catchUp, true);
  const missed = Tasks.due(s0, t + 12 * 60000, { graceMin: 10 }); assert.equal(missed.fire, false); assert.equal(missed.missed, true); assert.equal(missed.key, String(t));
  assert.equal(Tasks.due(s0, t + 8 * 60000, { graceMin: 0 }).missed, true);               // no catch-up allowed
  assert.deepEqual(Tasks.due({ ...s0, enabled: false }, t + 1000, {}), { fire: false });
  // setting a schedule at 18:00 for 07:30 must not run (or report "missed") the 07:30 that already passed
  const now = at(2026, 12, 2, 18, 0), armed = Tasks.arm(s0, now);
  assert.deepEqual(Tasks.due(armed, now + 1000, { graceMin: 600 }), { fire: false });
  assert.equal(Tasks.due(armed, at(2026, 12, 3, 7, 30, 4), {}).fire, true);                // tomorrow it does
});

test('check and normalizeTask: the Save button’s checks, and what is kept', () => {
  const now = at(2026, 12, 2, 9, 0), step = { type: 'key', key: 'Enter' };
  assert.equal(Tasks.check({ steps: [step], schedule: null }, now).ok, true);
  assert.match(Tasks.check({ steps: [{ type: 'wait', seconds: 0 }] }, now).error, /^Step 1: /);
  assert.match(Tasks.check({ steps: [], schedule: { kind: 'daily', time: '07:30', enabled: true } }, now).error, /at least one step/);
  assert.match(Tasks.check({ steps: [step], schedule: { kind: 'days', time: '07:30', days: [] } }, now).error, /at least one day/);
  assert.match(Tasks.check({ steps: [step], schedule: { kind: 'once', time: '07:30', date: '2026-12-01' } }, now).error, /already passed/);
  assert.match(Tasks.check({ steps: [step], schedule: { kind: 'once', time: '07:30' } }, now).error, /date/);
  assert.match(Tasks.check({ steps: Array(61).fill(step) }, now).error, /At most 60/);
  assert.equal(Tasks.normalizeTask({ steps: [], schedule: null }), null);                  // nothing to keep
  const t = Tasks.normalizeTask({ steps: [step, { type: 'bogus' }], schedule: null, show: 'x', log: [{ at: 5, ok: 1, how: 'manual', steps: 1, total: 2, message: 'm' }] });
  assert.equal(t.steps.length, 1); assert.equal(t.show, null); assert.equal(t.log.length, 1);
  assert.equal(Tasks.normalizeTask({ steps: [step], show: true }).show, true);
});

test('log: twenty kept, newest first, readable', () => {
  let log = [];
  for (let i = 0; i < 25; i++) log = Tasks.pushLog(log, { at: 1000 + i, ok: i % 2 === 0, how: 'schedule', steps: 3, total: 3, message: '' });
  assert.equal(log.length, 20); assert.equal(log[0].at, 1024);
  const line = Tasks.describeRun({ at: at(2026, 12, 2, 7, 30), ok: false, how: 'missed', steps: 0, total: 4, message: 'skipped' }, false);
  assert.equal(line, '2026-12-02 07:30 · missed · stopped (0/4 steps) · skipped');
  assert.equal(Tasks.fmtTime('15:05', true), '3:05 pm'); assert.equal(Tasks.fmtTime('00:05', true), '12:05 am');
  assert.equal(Tasks.dayWord(at(2026, 12, 3, 7, 0), at(2026, 12, 2, 23, 0)), 'tomorrow');
});

test('store: a task is kept, armed, and bad data is dropped on load', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-task-')), 'm.json'), a = new Store(f);
  const ws = a.addWorkspace('Site', 'https://x.com/'), s = a.addSession(ws.id); a.assign(s.id, 'Work');
  const now = at(2026, 12, 2, 18, 0);
  a.setTask(s.id, { steps: [{ type: 'key', key: 'Enter' }], schedule: { kind: 'daily', time: '07:30', enabled: true } }, now);
  assert.equal(a.session(s.id).task.schedule.lastKey, String(at(2026, 12, 2, 7, 30)));       // the 07:30 already passed counts as handled
  a.setTask(s.id, { steps: [{ type: 'key', key: 'Enter' }, { type: 'wait', seconds: 2 }], schedule: { kind: 'daily', time: '07:30', enabled: true, lastKey: 'ignored' } }, now + 5000);
  assert.equal(a.session(s.id).task.schedule.lastKey, String(at(2026, 12, 2, 7, 30)), 'an unchanged schedule keeps its marker (saving the dialog again does not re-arm it)');
  a.setTask(s.id, { steps: [{ type: 'key', key: 'Enter' }], schedule: { kind: 'daily', time: '08:00', enabled: true } }, now + 6000);
  assert.equal(a.session(s.id).task.schedule.lastKey, String(at(2026, 12, 2, 8, 0) > now ? at(2026, 12, 1, 8, 0) : at(2026, 12, 2, 8, 0)), 'a changed schedule is armed again');
  a.recordRun(s.id, { at: now, ok: true, how: 'manual', steps: 2, total: 2, message: '' });
  assert.equal(new Store(f).session(s.id).task.log.length, 1);
  a.setScheduleKey(s.id, '123'); assert.equal(new Store(f).session(s.id).task.schedule.lastKey, '123');
  const raw = JSON.parse(fs.readFileSync(f, 'utf8')); raw.sessions.find(x => x.id === s.id).task = { steps: [{ type: 'eval', code: 'x' }] };
  fs.writeFileSync(f, JSON.stringify(raw)); assert.equal(new Store(f).session(s.id).task, undefined, 'invalid data is dropped');
  a.setTask(s.id, null); assert.equal(a.session(s.id).task, undefined);
});

// ---- The runner, against a fake page
function fakePage(over = {}) {
  const sent = [], ops = [], wc = {
    sent, getZoomFactor: () => 1, getURL: () => 'https://claude.ai/new', isLoading: () => false, loadURL: async u => { sent.push(['loadURL', u]); },
    sendInputEvent: e => sent.push(['input', e.type, e.keyCode || (e.x + ',' + e.y)]), insertText: t => sent.push(['insertText', t]) };
  let clicks = 0;
  const pageOp = async (_wc, op, arg) => {
    ops.push(op);
    if (over[op]) return over[op](arg, ops);
    switch (op) {
      case 'find': return { ok: true, found: true, shown: true, covered: false, disabled: false, x: 100, y: 50 };
      case 'probe': return { ok: true, hit: arg && arg.arm ? false : true };
      case 'active': return { ok: true, editable: true };
      case 'typed': return { ok: true, typed: true };
      default: return { ok: true };
    }
  };
  return { wc, pageOp, ops, sent };
}
let clock = 0; const fastCtx = p => ({ wc: p.wc, pageOp: p.pageOp, sleep: async ms => { clock += ms; }, now: () => clock });
const norm = steps => steps.map(s => Tasks.normalizeStep(s).step);

test('runner: a message is typed and sent with real input, in order', async () => {
  const p = fakePage();
  const steps = norm([{ type: 'click', loc: { tag: 'div', label: 'Message' } }, { type: 'type', text: 'Hello' }, { type: 'key', key: 'Enter' }]);
  const r = await taskrun.runSteps({ ...fastCtx(p), steps });
  assert.deepEqual([r.ok, r.done], [true, 3]);
  const kinds = p.sent.map(e => e[0] + ':' + e[1]).join(' ');
  assert.match(kinds, /input:mouseMove input:mouseDown input:mouseUp insertText:Hello input:keyDown input:char input:keyUp/);
  assert.deepEqual(p.sent.find(e => e[1] === 'mouseDown'), ['input', 'mouseDown', '100,50']);
});

test('runner: the zoom factor is applied to click positions', async () => {
  const p = fakePage(); p.wc.getZoomFactor = () => 1.5;
  await taskrun.runSteps({ ...fastCtx(p), steps: norm([{ type: 'click', loc: { text: 'Go' } }]) });
  assert.deepEqual(p.sent.find(e => e[1] === 'mouseDown'), ['input', 'mouseDown', '150,75']);
});

test('runner: a step that cannot find its element stops the run and says which', async () => {
  const p = fakePage({ find: () => ({ ok: true, found: false }) });
  const r = await taskrun.runSteps({ ...fastCtx(p), steps: norm([{ type: 'key', key: 'Tab' }, { type: 'click', loc: { tag: 'button', text: 'Send' }, timeout: 2 }, { type: 'key', key: 'Enter' }]) });
  assert.equal(r.ok, false); assert.equal(r.done, 1);
  assert.match(r.message, /^Step 2 \(Click “Send” \(button\)\): could not use “Send”: it was not found on the page\.$/);
  assert.equal(p.sent.filter(e => e[1] === 'char').length, 0, 'nothing after the failed step ran');
  const cov = await taskrun.runSteps({ ...fastCtx(fakePage({ find: () => ({ ok: true, found: true, covered: true, x: 1, y: 1 }) })), steps: norm([{ type: 'click', loc: { text: 'Go' }, timeout: 1 }]) });
  assert.match(cov.message, /something else is covering it/);
});

test('runner: typing is checked, retried the editor’s way once, then reported', async () => {
  const first = fakePage({ typed: (a, ops) => ({ ok: true, typed: ops.includes('insert') }) });
  const r1 = await taskrun.runSteps({ ...fastCtx(first), steps: norm([{ type: 'type', text: 'Hi' }]) });
  assert.equal(r1.ok, true); assert.ok(first.ops.includes('insert'));
  const never = fakePage({ typed: () => ({ ok: true, typed: false }) });
  const r2 = await taskrun.runSteps({ ...fastCtx(never), steps: norm([{ type: 'type', text: 'Hi' }]) });
  assert.match(r2.message, /the text did not appear in the box/);
  const nobox = fakePage({ active: () => ({ ok: true, editable: false }) });
  assert.match((await taskrun.runSteps({ ...fastCtx(nobox), steps: norm([{ type: 'type', text: 'Hi' }]) })).message, /no box has the cursor/);
  const clr = fakePage(); await taskrun.runSteps({ ...fastCtx(clr), steps: norm([{ type: 'type', text: 'Hi', clear: true }]) }); assert.ok(clr.ops.includes('selectall'));
});

test('runner: a page that takes no input out of view is reported, and is safe to retry only before anything was done', async () => {
  const noInput = () => fakePage({ probe: () => ({ ok: true, hit: false }) });
  const early = await taskrun.runSteps({ ...fastCtx(noInput()), steps: norm([{ type: 'wait', seconds: 1 }, { type: 'click', loc: { text: 'Go' } }]) });
  assert.equal(early.blocked, true); assert.equal(early.retrySafe, true); assert.match(early.message, /Show the account while it runs/);
  const late = await taskrun.runSteps({ ...fastCtx(noInput()), steps: norm([{ type: 'key', key: 'Tab' }, { type: 'click', loc: { text: 'Go' } }]) });
  assert.equal(late.blocked, true); assert.equal(late.retrySafe, false);
});

test('runner: Stop, the time limit, go-to on another website, wait and scroll', async () => {
  let stop = false; const p = fakePage();
  const r = await taskrun.runSteps({ ...fastCtx(p), steps: norm([{ type: 'wait', seconds: 5 }, { type: 'key', key: 'Enter' }]), aborted: () => stop, report: i => { if (i === 0) setTimeout(() => {}, 0); } , sleep: async ms => { clock += ms; if (clock > 0) stop = true; } });
  assert.equal(r.stopped, true); assert.equal(r.message, 'Stopped.'); assert.equal(p.sent.filter(e => e[1] === 'keyDown').length, 0);
  clock = 0; const slow = await taskrun.runSteps({ ...fastCtx(fakePage()), steps: norm([{ type: 'wait', seconds: 30 }, { type: 'key', key: 'Tab' }]), maxMs: 10000 });
  assert.match(slow.message, /took too long/);
  const away = fakePage(); const g = await taskrun.runSteps({ ...fastCtx(away), steps: norm([{ type: 'goto', url: 'https://evil.example/' }]) });
  assert.match(g.message, /only addresses on this account’s own website/); assert.equal(away.sent.filter(e => e[0] === 'loadURL').length, 0);
  const home = fakePage(); await taskrun.runSteps({ ...fastCtx(home), steps: norm([{ type: 'goto', url: 'https://claude.ai/chats' }]) }); assert.deepEqual(home.sent.find(e => e[0] === 'loadURL'), ['loadURL', 'https://claude.ai/chats']);
  const sc = fakePage(); await taskrun.runSteps({ ...fastCtx(sc), steps: norm([{ type: 'scroll', dy: 400 }]) }); assert.ok(sc.ops.includes('scroll'));
});

test('runner: waiting for an element succeeds when it shows up late', async () => {
  let n = 0; const p = fakePage({ find: () => (++n < 4 ? { ok: true, found: false } : { ok: true, found: true, covered: true, x: 1, y: 1 }) });
  const r = await taskrun.runSteps({ ...fastCtx(p), steps: norm([{ type: 'waitfor', loc: { text: 'Ready' }, timeout: 30 }]) });
  assert.equal(r.ok, true); assert.equal(n, 4);   // a covered element still counts as "there"
});

// ---- Wiring
test('wiring: channels, guards, settings, menu, recording rules', () => {
  const main = read('src/main.js'), pre = read('src/preload.js'), site = read('src/sitepreload.js'), ui = read('src/ui/ui.js'), idx = read('src/ui/index.html'), st = read('src/store.js'), set = read('src/ui/settings.js'), si = read('src/ui/settingsindex.js');
  for (const ch of ['task:set', 'task:clear', 'task:run', 'task:stop', 'task:stopall', 'task:recstart', 'task:recstop']) { assert.ok(pre.includes(`'${ch}'`), ch + ' allowed'); assert.ok(main.includes(`handle('${ch}'`), ch + ' handled'); }
  assert.ok(!/handle\('task:recstep'/.test(main) && main.includes("ipcMain.on('task:recstep'"), 'the page-to-app channel is not callable by the UI');
  assert.ok(main.includes("e.sender.id !== recorder.wcId") && main.includes('e.senderFrame !== e.sender.mainFrame'), 'only the recorded account’s main frame is believed');
  assert.ok(read('src/taskrun.js').includes('w.id !== e.sender.id') && read('src/taskrun.js').includes('e.senderFrame !== e.sender.mainFrame'), 'replies from a page are checked');
  assert.ok(main.includes('taskRunning.has(s.id) || pageBusy.has(s.id)'), 'a running account is not unloaded or frozen');
  assert.ok(main.includes("label: 'Timed actions…'") && main.includes("label: 'Stop timed action'"));
  assert.ok(main.includes('await wakeView(id)') && main.includes('retrySafe'), 'background pages are woken, and retried in view when they take no input');
  assert.ok(main.includes('taskTell(s, how, entry, cfg)') && main.includes("how === 'manual' || how === 'test'"), 'a run you start is always reported');
  assert.ok(main.includes('powerSaveBlocker') && main.includes('cfg.keepAwake'), 'keep awake is a setting');
  assert.ok(idx.includes('tasks.js') && idx.includes('taskdialog.js') && idx.indexOf('tasks.js') < idx.indexOf('ui.js') && idx.indexOf('taskdialog.js') > idx.indexOf('ui.js'));
  assert.ok(ui.includes("action === 'tasks') taskDialog(s,") && ui.includes('S.recording') && read('src/ui/recorder.js').includes("call('task:recstop', false)"));   // v64: Stop and Discard are in the recorder box
  assert.ok(st.includes("['hidden', 'shown'].includes(patch.taskShow)"));
  for (const id of ['taskShow', 'taskNotify', 'taskCatchUp', 'taskAutoOpen', 'taskKeepAwake', 'taskPause', 'taskStop']) assert.ok(si.includes(`id: '${id}'`) && set.includes(`'${id}'`), id + ' in Settings and its index');
  // Recording: trusted events only, and a password or card box is never recorded
  const rec = site.slice(site.indexOf('// ---- Recording'));
  assert.ok((rec.match(/e\.isTrusted/g) || []).length >= 4, 'recording ignores script-made events');
  assert.ok(rec.includes('secret(e.target)') && /password\|passwd\|pwd\|one-time-code\|cc-/.test(site), 'password, one-time code and card boxes are skipped');
  assert.ok(!/ipcRenderer\.send\('task:recstep', \{ t: Date\.now\(\), step: \{ type: 'type', text: [^}]*value/.test(site), 'no field value is read by the recorder');
  assert.ok(site.includes("ipcRenderer.on('task:op'") && site.includes('hasOwnProperty.call(ops, op)'), 'only known requests are answered');
});
