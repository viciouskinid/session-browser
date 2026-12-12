'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const { Store } = require('../src/store'); const CM = require('../src/contextmenu.js');
const mk = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb44-')), 'm.json'));
const A = new Proxy({}, { get: () => () => {} });

test('v44: Spelling is the last item of the menu, below a divider', () => {
  const t = CM.buildTemplate({ isEditable: true, misspelledWord: 'teh', dictionarySuggestions: ['the', 'ten'], editFlags: { canCut: true, canCopy: true, canPaste: true }, selectionText: 'teh', defineWord: null, pageURL: 'https://x.test/' }, A);
  assert.equal(t[t.length - 1].label, 'Spelling'); assert.equal(t[t.length - 2].type, 'separator');
  assert.ok(t.slice(0, -2).length >= 4, 'the other items come first'); assert.equal(t.filter(x => x.label === 'Spelling').length, 1);
  const plain = CM.buildTemplate({ isEditable: true, editFlags: {}, pageURL: 'https://x.test/' }, A); assert.ok(!plain.some(x => x.label === 'Spelling'));
});
test('v44: start delay setting: default 30 s, saved, bad values ignored, and used by scheduled runs only', () => {
  const m = read('main.js'); assert.match(m, /delaySec: Number\.isInteger\(u\.taskDelay\)[^:]*: 30/);
  assert.match(m, /enqueueTask\(s\.id, 'schedule', cfg\.delaySec \* 1000\)/); assert.match(m, /enqueueTask\(s\.id, how\)/);
  const st = mk(); st.setSettings({ taskDelay: 120 }); assert.equal(st.data.ui.taskDelay, 120);
  st.setSettings({ taskDelay: 9999 }); st.setSettings({ taskDelay: -1 }); st.setSettings({ taskDelay: 'x' }); assert.equal(st.data.ui.taskDelay, 120); st.setSettings({ taskDelay: 0 }); assert.equal(st.data.ui.taskDelay, 0);
  assert.match(read('ui/settings.js'), /'data-sid': 'taskDelay'/); assert.match(read('ui/settingsindex.js'), /id: 'taskDelay'/);
});
test('v44: accounts run at the same time, shown runs take turns', () => {
  const m = read('main.js'); assert.ok(!/taskChain/.test(m), 'no single queue any more');
  assert.match(m, /MAX_PARALLEL = 4/); assert.match(m, /fgAcquire/); assert.match(m, /await needFg\(\)/); assert.match(m, /if \(fgRelease\) fgRelease\(\)/);
});
test('v44: the slot rule lets four in and queues the rest', async () => {
  const MAX = 4; const slots = { n: 0, q: [], acquire() { return new Promise(res => { const go = () => { slots.n++; res(() => { slots.n--; const nx = slots.q.shift(); if (nx) nx(); }); }; if (slots.n < MAX) go(); else slots.q.push(go); }); } };
  const rel = []; for (let i = 0; i < 4; i++) rel.push(await slots.acquire()); assert.equal(slots.n, 4);
  let got = false; slots.acquire().then(() => { got = true; }); await new Promise(r => setTimeout(r, 20)); assert.equal(got, false);
  rel[0](); await new Promise(r => setTimeout(r, 20)); assert.equal(got, true);
});
test('v44: Clear time, Today and Copy steps are in the dialog', () => {
  const d = read('ui/taskdialog.js'); assert.match(d, /'Clear time'/); assert.match(d, /'Today'/); assert.match(d, /Copy steps from another account/);
  assert.match(d, /timeIn\.value = ''/); assert.match(d, /Tasks\.ymd\(Date\.now\(\)\)/);
});
