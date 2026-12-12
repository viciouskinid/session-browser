'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const Tasks = require('../src/ui/tasks.js'), taskrun = require('../src/taskrun.js'), { Store } = require('../src/store');
const mk = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb48-')), 'm.json'));

test('v48: the spelling correction log keeps from/to/how/account, newest first, bounded, and survives a reload', () => {
  const s = mk();
  s.logSpell({ at: 1000, from: 'recieve', to: 'receive', how: 'double-click', account: 'Work' });
  s.logSpell({ at: 2000, from: 'teh', to: 'the', how: 'menu', account: '' });
  assert.deepEqual(s.spellLogList().map(e => e.from), ['teh', 'recieve']);
  assert.equal(s.logSpell({ at: 3, from: '', to: 'x', how: 'menu' }), null);
  assert.equal(s.spellLogList()[1].how, 'double-click');
  assert.equal(s.logSpell({ at: 4, from: 'a'.repeat(200), to: 'b', how: 'weird' }).from.length, 60);
  assert.equal(s.spellLogList()[0].how, 'menu');
  for (let i = 0; i < 1100; i++) s.logSpell({ at: 10 + i, from: 'x' + i, to: 'y', how: 'hover' });
  assert.equal(s.spellLogList().length, 1000);
  const again = new Store(s.file); assert.equal(again.spellLogList().length, 1000);
  s.clearSpellLog(); assert.equal(s.spellLogList().length, 0);
});
test('v48: settings dblSpell and taskShots are booleans, on unless switched off', () => {
  const s = mk(); s.setSettings({ dblSpell: false, taskShots: false }); assert.equal(s.data.ui.dblSpell, false); assert.equal(s.data.ui.taskShots, false);
  s.setSettings({ dblSpell: 'no', taskShots: 3 }); assert.equal(s.data.ui.dblSpell, false); s.setSettings({ dblSpell: true }); assert.equal(s.data.ui.dblSpell, true);
  const m = read('main.js'); assert.match(m, /shots: u\.taskShots !== false/); assert.match(m, /store\.data\.ui\.dblSpell !== false/);
});
test('v48: a run log entry may carry a screenshot id (and nothing else odd)', () => {
  const l = Tasks.normalizeLog([{ at: 1, ok: false, how: 'manual', steps: 0, total: 2, message: 'x', rid: 'abc123' }, { at: 2, ok: false, how: 'manual', steps: 0, total: 2, message: 'y', rid: '../../etc' }]);
  assert.equal(l[0].rid, 'abc123'); assert.equal(l[1].rid, undefined);
  assert.equal(Tasks.normalizeLog([{ at: 1, ok: true, how: 'manual', steps: 1, total: 1, message: 'z'.repeat(900) }])[0].message.length, 600);
});
test('v48: the runner calls the screenshot hook after every step, including the failing one, and a hook error never fails the run', async () => {
  let t = 0; const seen = [];
  const wc = { sendInputEvent() {}, getZoomFactor: () => 1 };
  const pageOp = async (_w, op) => (op === 'find' ? { ok: true, found: false } : { ok: true });
  const base = { wc, pageOp, sleep: async ms => { t += ms; }, now: () => t };
  const ok = await taskrun.runSteps({ ...base, steps: [{ type: 'wait', seconds: 1 }, { type: 'wait', seconds: 1 }], shot: async (i, good) => { seen.push([i, good]); throw new Error('no picture'); } });
  assert.equal(ok.ok, true); assert.deepEqual(seen, [[0, true], [1, true]]);
  seen.length = 0;
  const bad = await taskrun.runSteps({ ...base, steps: [{ type: 'wait', seconds: 1 }, { type: 'click', loc: { text: 'x' }, timeout: 1 }], shot: async (i, good) => { seen.push([i, good]); } });
  assert.equal(bad.ok, false); assert.deepEqual(seen, [[0, true], [1, false]]);
});
test('v48: main keeps pictures only for failed runs, last 10, in memory; a hidden account is woken for each picture', () => {
  const m = read('main.js');
  assert.match(m, /if \(!result\.ok && !result\.stopped && frames\.length\) \{ entry\.rid = keepShots/);
  assert.match(m, /while \(runShots\.size > 10\)/); assert.match(m, /await wakeView\(id, async \(\) => \{ jpeg = await grab\(\); \}\)/);
  assert.match(m, /async function wakeView\(id, during\)/); assert.match(m, /handle\('task:shots'/); assert.match(m, /handle\('task:shotsave'/);
  assert.doesNotMatch(read('store.js'), /jpeg|frames/);
});
test('v48: the diagnosis names the step\'s target, not the dialog, as what was covered', () => {
  const m = read('main.js'); assert.match(m, /Tasks\.locName\(st\.loc\)/);
  const d = Tasks.diagnose({ dialogs: [] }, { dialogs: [{ key: 'k', label: 'Upgrade', text: 'You hit your 5-hour message limit', buttons: ['Close'] }], limit: 'You hit your 5-hour message limit' }, 'Write your prompt');
  assert.match(d.text, /covering ‘Write your prompt’/); assert.doesNotMatch(d.text, /5-hour/);
});
test('v48: double-click corrects with the first suggestion, only a flagged word, and logs it', () => {
  const p = read('sitepreload.js');
  assert.match(p, /addEventListener\('dblclick'/); assert.match(p, /getWordSuggestions\(hit\.word\)\[0\]/); assert.match(p, /spell:dbl-on/); assert.match(p, /'spell:fixed', hit\.word, to, 'double-click'/);
  assert.match(p, /'spell:fixed', hit\.word, s, 'hover'/);
  const m = read('main.js'); assert.match(m, /ipcMain\.handle\('spell:dbl-on'/); assert.match(m, /logSpell\(wc, from, w, 'menu'\)/);
  assert.match(m, /Press Ctrl\+Z to undo/);
});
test('v48: the CSV export is Excel-safe: header, quoting and formula-guard', () => {
  const m = read('main.js'), i = m.indexOf('const csvCell'), j = m.indexOf("ipcMain.on('spell:reply'");
  const code = m.slice(i, j); const f = new Function(code + '; return { csvCell, spellCsv };')(); 
  assert.equal(f.csvCell('=1+1'), "'=1+1"); assert.equal(f.csvCell('a,b'), '"a,b"'); assert.equal(f.csvCell('say "hi"'), '"say ""hi"""');
  const csv = f.spellCsv([{ at: new Date(2026, 11, 7, 17, 45, 9).getTime(), from: 'recieve', to: 'receive', how: 'double-click', account: 'Work, home' }]);
  assert.ok(csv.startsWith('﻿Date,Time,Misspelt,Changed to,How,Account\r\n')); assert.ok(csv.includes('2026-12-07,17:45:09,recieve,receive,Double-click,"Work, home"'));
});
test('v48: UI-to-main calls are allowed and settings rows are registered', () => {
  const pre = read('preload.js'); for (const c of ['task:shotlist', 'task:shots', 'task:shotsave', 'spell:log', 'spell:logclear', 'spell:logexport']) assert.ok(pre.includes(`'${c}'`), c);
  const st = read('ui/settings.js'), ix = read('ui/settingsindex.js');
  for (const id of ['taskShots', 'dblSpell', 'spellLog']) { assert.ok(st.includes(`'data-sid': '${id}'`) || st.includes(`radio('${id}'`), id); assert.ok(ix.includes(`id: '${id}'`), id); }
  assert.match(st, /takeIds\(k, \['spellLanguage', 'customWords', 'hoverSpell', 'dblSpell', 'spellLog'/);
  const td = read('ui/taskdialog.js'); assert.match(td, /function openShots/); assert.match(td, /addShotLink\(li, e\.rid/); assert.match(st, /addShotLink\(li, e\.rid/);
});
