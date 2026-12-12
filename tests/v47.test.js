'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const Tasks = require('../src/ui/tasks.js'), taskrun = require('../src/taskrun.js');

test('v47: the saved page address survives the Save button (Tasks.check keeps it)', () => {
  const r = Tasks.check({ steps: [{ type: 'key', key: 'Enter' }], url: 'https://claude.ai/new', base: { dialogs: [], limit: '' } });
  assert.equal(r.ok, true); assert.equal(r.task.url, 'https://claude.ai/new'); assert.deepEqual(r.task.base, { dialogs: [], limit: '' });
  assert.equal(Tasks.check({ steps: [{ type: 'key', key: 'Enter' }], url: 'javascript:1' }).task.url, null);
});
test('v47: samePage ignores # and a trailing slash, keeps path and query', () => {
  assert.equal(Tasks.samePage('https://a.test/new', 'https://a.test/new/'), true);
  assert.equal(Tasks.samePage('https://a.test/new#top', 'https://a.test/new'), true);
  assert.equal(Tasks.samePage('https://a.test/new?x=1', 'https://a.test/new'), false);
  assert.equal(Tasks.samePage('https://a.test/chat/1', 'https://a.test/new'), false);
  assert.equal(Tasks.samePage('nonsense', 'https://a.test/'), false);
});
test('v47: optional flag and the Close any dialog step are kept and described', () => {
  const c = Tasks.normalizeStep({ type: 'click', loc: { text: 'Close' }, optional: true }).step; assert.equal(c.optional, true); assert.match(Tasks.describe(c), /skip if not there/);
  assert.equal(Tasks.normalizeStep({ type: 'click', loc: { text: 'Close' } }).step.optional, undefined);
  assert.equal(Tasks.normalizeStep({ type: 'type', text: 'a', optional: true }).step.optional, undefined);   // no box named: nothing to skip
  assert.equal(Tasks.normalizeStep({ type: 'type', text: 'a', loc: { label: 'B' }, optional: true }).step.optional, true);
  assert.deepEqual(Tasks.normalizeStep({ type: 'closedialog' }).step, { type: 'closedialog' });
  assert.match(Tasks.describe({ type: 'closedialog' }), /Close any dialog/);
});
test('v47: diagnosis names what is new, what it covered and its buttons; known dialogs are ignored', () => {
  const base = { dialogs: [{ key: 'Cookies|dialog', label: 'Cookies', text: 'x', buttons: ['OK'] }], limit: '' };
  const now = { dialogs: [base.dialogs[0], { key: 'U|dialog', label: 'Upgrade to keep chatting', text: 'You hit your 5-hour message limit. Resets at 5:10 PM', buttons: ['Upgrade', 'Close'] }], limit: 'You hit your 5-hour message limit. Resets at 5:10 PM' };
  const d = Tasks.diagnose(base, now, 'Write your prompt');
  assert.match(d.text, /New: dialog ‘Upgrade to keep chatting’/); assert.match(d.text, /covering ‘Write your prompt’/); assert.match(d.text, /Buttons: Upgrade, Close/); assert.doesNotMatch(d.text, /Cookies/);
  assert.match(d.limit, /5-hour message limit/);
  assert.equal(Tasks.diagnose(base, { dialogs: base.dialogs, limit: '' }).text, '');
  assert.equal(Tasks.diagnose(null, null).text, '');
});
test('v47: the survey stored with an action is compact and bounded', () => {
  const big = { dialogs: Array.from({ length: 30 }, (_, i) => ({ key: 'k' + i, label: 'L'.repeat(500), text: 'T'.repeat(500), buttons: Array.from({ length: 20 }, () => 'B'.repeat(100)) })), limit: 'x'.repeat(900) };
  const n = Tasks.normalizeBase(big); assert.equal(n.dialogs.length, 10); assert.equal(n.dialogs[0].text.length, 160); assert.equal(n.dialogs[0].buttons.length, 8); assert.equal(n.dialogs[0].buttons[0].length, 40); assert.equal(n.limit.length, 160);
  assert.equal(Tasks.normalizeBase('x'), null);
});

// ---- runner against a fake page
const fake = (script) => {
  const sent = [], calls = [];
  const wc = { sendInputEvent: e => sent.push(e), getZoomFactor: () => 1, insertText() {} };
  const pageOp = async (_wc, op, arg) => { calls.push(op); return script(op, arg); };
  let t = 0; const sleep = async ms => { t += ms; }, now = () => t;
  return { wc, pageOp, sent, calls, sleep, now };
};
test('v47: a missing optional element is skipped after a short wait; a required one fails', async () => {
  const f = fake(op => (op === 'find' ? { ok: true, found: false } : { ok: true }));
  const opt = Tasks.normalizeStep({ type: 'click', loc: { text: 'Close' }, optional: true }).step, req = Tasks.normalizeStep({ type: 'click', loc: { text: 'Close' } }).step;
  const t0 = f.now(); const r = await taskrun.runSteps({ ...f, steps: [opt, { type: 'wait', seconds: 1 }] });
  assert.equal(r.ok, true); assert.ok(f.now() - t0 < 6000, 'about 3 s, not 10');
  const r2 = await taskrun.runSteps({ ...f, steps: [req] }); assert.equal(r2.ok, false);
});
test('v47: a covered optional element is skipped, and the failure for a required one says what covered it', async () => {
  const f = fake(op => (op === 'find' ? { ok: true, found: true, shown: true, covered: true, cover: 'Upgrade to keep chatting', x: 5, y: 5 } : { ok: true }));
  const loc = { text: 'Write your prompt' };
  assert.equal((await taskrun.runSteps({ ...f, steps: [{ type: 'click', loc, optional: true }] })).ok, true);
  const r = await taskrun.runSteps({ ...f, steps: [{ type: 'click', loc, timeout: 1 }] });
  assert.equal(r.ok, false); assert.match(r.message, /covering it \(Upgrade to keep chatting\)/); assert.equal(r.cover, 'Upgrade to keep chatting');
});
test('v47: Close any dialog clicks the close button, presses Escape when there is none, never fails, stops after 3 passes', async () => {
  let n = 0; const a = fake(op => (op === 'closebtn' ? (n++ < 1 ? { ok: true, dialog: true, found: true, x: 9, y: 9 } : { ok: true, dialog: false }) : { ok: true, hit: true }));
  assert.equal((await taskrun.runSteps({ ...a, steps: [{ type: 'closedialog' }] })).ok, true); assert.ok(a.sent.some(e => e.type === 'mouseDown'));
  const b = fake(op => (op === 'closebtn' ? { ok: true, dialog: true, found: false } : { ok: true }));
  assert.equal((await taskrun.runSteps({ ...b, steps: [{ type: 'closedialog' }] })).ok, true);
  assert.equal(b.calls.filter(c => c === 'closebtn').length, 3); assert.ok(b.sent.some(e => e.type === 'keyDown' && e.keyCode === 'Escape'));
  const c = fake(() => ({ ok: true, dialog: false })); assert.equal((await taskrun.runSteps({ ...c, steps: [{ type: 'closedialog' }] })).ok, true); assert.equal(c.sent.length, 0);
});
test('v47: a stop is honoured while waiting for an optional element', async () => {
  const f = fake(op => (op === 'find' ? { ok: true, found: false } : { ok: true })); let stop = false; f.sleep = async () => { stop = true; };
  const r = await taskrun.runSteps({ ...f, aborted: () => stop, steps: [{ type: 'click', loc: { text: 'x' }, optional: true }, { type: 'wait', seconds: 1 }] });
  assert.equal(r.ok, false); assert.equal(r.stopped, true);
});

// ---- wiring
test('v47: main loads the saved page first (no setting), diagnoses failures and does not retry a limit', () => {
  const m = read('main.js');
  assert.match(m, /task\.url && Tasks\.sameSite\(wc\.getURL\(\), task\.url\) && !Tasks\.samePage\(wc\.getURL\(\), task\.url\)/);
  assert.match(m, /Loaded the saved page first/); assert.match(m, /The saved page could not be loaded, so nothing was run\./);
  assert.match(m, /!\(diag && diag\.limit\)/); assert.match(m, /Limit reached: /); assert.match(m, /handle\('task:survey'/);
  assert.doesNotMatch(read('ui/settings.js'), /savedPageFirst|loadSaved/);
});
test('v47: new UI-to-main call is allowed, and page ops exist', () => {
  assert.match(read('preload.js'), /'task:survey'/);
  const p = read('sitepreload.js'); assert.match(p, /survey: \(\) =>/); assert.match(p, /closebtn: \(\) =>/); assert.match(p, /cover: covered \? coverOf\(top2\)/);
});
test('v47: the dialog offers the skip tick box and the Close any dialog step, and keeps the survey with the draft', () => {
  const d = read('ui/taskdialog.js'); assert.match(d, /Skip this step if it isn’t there/); assert.match(d, /\['closedialog', 'Close any dialog'\]/); assert.match(d, /closedialog: \(\) =>/);
  assert.match(d, /url: pageUrl, base/); assert.match(d, /task:survey/);
});
