'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const AF = require('../src/autofree');
const { CpuMeter, cpuPercent, memPercent, cpuTimes } = require('../src/sysload');

const NOW = 10 * 3600 * 1000, ago = m => NOW - m * 60000;
const acct = (id, minsAgo, o = {}) => ({ id, open: true, assigned: true, current: false, busy: false, lastUsed: minsAgo == null ? 0 : ago(minsAgo), ...o });

test('the account used longest ago is unloaded first, then the next, and so on', () => {
  const list = [acct('b', 30), acct('a', 600), acct('c', 5)];
  assert.deepEqual(AF.order(list, NOW).map(a => a.id), ['a', 'b', 'c']);
  assert.equal(AF.pickNext(list, NOW).id, 'a');
});
test('an account with no recorded use counts as the longest ago', () => {
  assert.equal(AF.pickNext([acct('old', 600), acct('none', null)], NOW).id, 'none');
});
test('never the page in view, a busy one, a closed one, or one with nothing saved to come back to', () => {
  const list = [acct('cur', 900, { current: true }), acct('busy', 900, { busy: true }), acct('shut', 900, { open: false }), acct('new', 900, { assigned: false }), acct('ok', 50)];
  assert.deepEqual(AF.order(list, NOW).map(a => a.id), ['ok']);
  assert.equal(AF.pickNext(list.slice(0, 4), NOW), null);
});
test('an account used in the last two minutes is left alone', () => {
  assert.equal(AF.pickNext([acct('just', 1)], NOW), null);
  assert.equal(AF.pickNext([acct('edge', 3)], NOW).id, 'edge');
});
test('it runs only when on, at or over the limit, and after the cooldown', () => {
  const base = { on: true, usedPercent: 90, limit: 85, now: 100000, lastRunAt: 0 };
  assert.equal(AF.shouldRun(base), true);
  assert.equal(AF.shouldRun({ ...base, on: false }), false);
  assert.equal(AF.shouldRun({ ...base, usedPercent: 84.9 }), false);
  assert.equal(AF.shouldRun({ ...base, usedPercent: 85 }), true);
  assert.equal(AF.shouldRun({ ...base, lastRunAt: 100000 - 3000 }), false);
  assert.equal(AF.shouldRun({ ...base, lastRunAt: 100000 - AF.COOLDOWN_MS }), true);
});
test('the limit is kept between 50 and 95 percent, and falls back to 85 if it is not a number', () => {
  assert.equal(AF.clampPercent(10), 50); assert.equal(AF.clampPercent(99), 98); assert.equal(AF.clampPercent(97.5), 97.5); assert.equal(AF.clampPercent(97.3), 97.5); assert.equal(AF.clampPercent(95.2), 95); assert.equal(AF.clampPercent('70'), 70); assert.equal(AF.clampPercent('x'), 85); assert.equal(AF.clampPercent(undefined), 85);
});
test('whole-computer CPU and memory readings', () => {
  assert.equal(cpuPercent({ idle: 0, total: 0 }, { idle: 75, total: 100 }), 25);
  assert.equal(cpuPercent({ idle: 5, total: 10 }, { idle: 5, total: 10 }), 0);   // no time passed
  assert.equal(memPercent(1000, 250), 75); assert.equal(memPercent(0, 0), 0);
  assert.deepEqual(cpuTimes([{ times: { user: 1, nice: 0, sys: 2, idle: 7, irq: 0 } }, { times: { user: 1, sys: 1, idle: 3, irq: 1 } }]), { idle: 10, total: 16 });
  const readings = [{ idle: 0, total: 0 }, { idle: 50, total: 100 }, { idle: 50, total: 200 }]; let i = 0;
  const m = new CpuMeter(() => readings[i++]);
  assert.deepEqual([m.sample(), m.sample(), m.sample()], [0, 50, 100]);   // first call has nothing to compare with
});

test('the automatic-free settings are validated and kept', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { Store } = require('../src/store');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-af-')), 'm.json'), s = new Store(f);
  assert.notEqual(s.data.ui.autoFreeOn, true);                       // off until chosen
  s.setSettings({ autoFreeOn: true, autoFreePercent: 70 });
  assert.equal(new Store(f).data.ui.autoFreeOn, true); assert.equal(new Store(f).data.ui.autoFreePercent, 70);
  s.setSettings({ autoFreePercent: 5 }); assert.equal(s.data.ui.autoFreePercent, 50);
  s.setSettings({ autoFreePercent: 500 }); assert.equal(s.data.ui.autoFreePercent, 98);
  s.setSettings({ autoFreePercent: 97.5 }); assert.equal(s.data.ui.autoFreePercent, 97.5);
  s.setSettings({ autoFreePercent: 'junk', autoFreeOn: 'yes' }); assert.equal(s.data.ui.autoFreePercent, 97.5); assert.equal(s.data.ui.autoFreeOn, true);   // not a number / not a boolean: ignored
});

test('measuring is every second once memory use is at or above 90%, otherwise every 3 seconds', () => {
  assert.equal(AF.pollDelay(50), 3000); assert.equal(AF.pollDelay(89.9), 3000); assert.equal(AF.pollDelay(90), 1000); assert.equal(AF.pollDelay(97.5), 1000); assert.equal(AF.pollDelay(undefined), 3000);
});

test('freezing: only an open, signed-in, quiet account that has not been used for the chosen time, longest unused first', () => {
  const now = 10 * 3600000, m = 60000;
  const A = (id, o = {}) => ({ id, open: true, assigned: true, current: false, busy: false, frozen: false, lastUsed: now - 30 * m, ...o });
  const list = [A('old', { lastUsed: now - 50 * m }), A('mid'), A('recent', { lastUsed: now - 3 * m }), A('view', { current: true }), A('busy', { busy: true }), A('closed', { open: false }),
    A('unsigned', { assigned: false }), A('done', { frozen: true }), A('never', { lastUsed: 0 })];
  assert.deepEqual(AF.freezable(list, now, 5).map(a => a.id), ['old', 'mid']);                      // 'recent' was used 3 min ago; 'never' has no recorded use
  assert.deepEqual(AF.freezable(list, now, 2).map(a => a.id), ['old', 'mid', 'recent']);
  assert.deepEqual(AF.freezable(list, now, 60).map(a => a.id), []);
  assert.deepEqual(AF.freezable(list, now, 'junk').map(a => a.id), ['old', 'mid']);               // an unknown time falls back to the default (5 min)
  assert.equal(AF.freezeMinutes(15), 15); assert.equal(AF.freezeMinutes(7), 5);
});

test('freeze settings are validated and kept', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { Store } = require('../src/store');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-fz-')), 'm.json'), s = new Store(f);
  assert.notEqual(s.data.ui.freezeOn, true);                                                       // off until chosen
  s.setSettings({ freezeOn: true, freezeMinutes: 10, freezePurge: false, restoreOn: true });
  const u = new Store(f).data.ui; assert.equal(u.freezeOn, true); assert.equal(u.freezeMinutes, 10); assert.equal(u.freezePurge, false); assert.equal(u.restoreOn, true);
  s.setSettings({ freezeMinutes: 7, freezeOn: 'yes' }); assert.equal(s.data.ui.freezeMinutes, 10); assert.equal(s.data.ui.freezeOn, true);
});
