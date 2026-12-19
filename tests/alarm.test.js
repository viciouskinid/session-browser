'use strict';
// v35: account alarms and colours (src/ui/alarm.js), their storage, their wiring, and the header CPU/RAM checkboxes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const Alarm = require('../src/ui/alarm');
const { Store } = require('../src/store');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const NOW = new Date(2026, 10, 29, 18, 0, 0).getTime();   // local 18:00:00

test('make: minutes, clock time, colour and sound are each optional', () => {
  assert.deepEqual(Alarm.make({}, NOW), { ok: true, alarm: null });                                   // nothing chosen = no alarm
  assert.deepEqual(Alarm.make({ color: '#3E63DD' }, NOW).alarm, { at: null, color: '#3e63dd', sound: false });   // colour only
  assert.equal(Alarm.make({ minutes: '30' }, NOW).alarm.at, NOW + 30 * 60000);
  const c = Alarm.make({ clock: '18:30', color: '#e5484d', sound: true }, NOW).alarm;
  assert.equal(c.at, NOW + 30 * 60000); assert.equal(c.sound, true);
  assert.equal(new Date(Alarm.make({ clock: '09:15' }, NOW).alarm.at).getDate(), 30, 'a time that has passed today means tomorrow');
  assert.equal(new Date(Alarm.make({ clock: '9:05' }, NOW).alarm.at).getHours(), 9);
});
test('make: bad input is refused with a reason', () => {
  for (const bad of [{ minutes: '0' }, { minutes: '1.5' }, { minutes: 'abc' }, { minutes: String(Alarm.MAX_MINUTES + 1) }, { clock: '25:00' }, { clock: '7pm' }, { color: 'red' }, { color: '#12345' }, { minutes: '5', clock: '19:00' }, { sound: true }, { sound: true, color: '#e5484d' }]) {
    const r = Alarm.make(bad, NOW); assert.equal(r.ok, false, JSON.stringify(bad)); assert.ok(r.error);
  }
});
test('state: colour is shown until the time, then removed; the alarm rings until it is switched off', () => {
  const a = { at: NOW + 60000, color: '#3e63dd', sound: true };
  assert.equal(Alarm.state(a, NOW), 'pending'); assert.equal(Alarm.shownColor(a, NOW), '#3e63dd');
  assert.equal(Alarm.state(a, NOW + 60000), 'ringing'); assert.equal(Alarm.shownColor(a, NOW + 60000), null);
  const c = { at: null, color: '#3e63dd', sound: false };
  assert.equal(Alarm.state(c, NOW + 9e9), 'color'); assert.equal(Alarm.shownColor(c, NOW + 9e9), '#3e63dd');
  assert.equal(Alarm.state(null, NOW), 'none'); assert.equal(Alarm.shownColor({ at: NOW + 1, color: null, sound: false }, NOW), null);
});
test('next: minutes to the soonest alarm; a ringing one comes first; colours alone never count', () => {
  const S = [{ id: 'a', label: 'A', alarm: { at: NOW + 90 * 60000, color: null, sound: false } }, { id: 'b', label: 'B', alarm: { at: NOW + 10 * 60000 + 1, color: null, sound: false } },
    { id: 'c', label: 'C', alarm: { at: null, color: '#e5484d', sound: false } }, { id: 'd', label: 'D' }];
  assert.deepEqual(Alarm.next(S, NOW), { id: 'b', label: 'B', ringing: false, minutes: 11 });   // whole minutes, rounded up
  assert.equal(Alarm.next([S[0], { id: 'r', label: 'R', alarm: { at: NOW - 1, color: null, sound: true } }], NOW).ringing, true);
  assert.equal(Alarm.next([S[2], S[3]], NOW), null);
  assert.equal(Alarm.minutesLeft(NOW + 1000, NOW), 1, 'under a minute still says 1');
});
test('textOn picks readable text', () => { assert.equal(Alarm.textOn('#f2cf1d'), '#111111'); assert.equal(Alarm.textOn('#3e63dd'), '#ffffff'); assert.equal(Alarm.textOn('#f08a24'), '#111111'); assert.equal(Alarm.textOn('#30a46c'), '#111111'); assert.equal(Alarm.textOn('#8e4ec6'), '#ffffff'); });
test('normalize drops anything damaged', () => {
  assert.equal(Alarm.normalize({ at: 'x', color: 'red' }), null); assert.equal(Alarm.normalize(5), null);
  assert.deepEqual(Alarm.normalize({ at: null, color: '#ABCDEF', sound: true }), { at: null, color: '#abcdef', sound: false });   // a sound needs a time
});

test('the store keeps an alarm with its account, across a restart, and drops a damaged one', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-alarm-')), 'm.json');
  const a = new Store(f), ws = a.addWorkspace('Site', 'https://x.com/'), s = a.addSession(ws.id); a.assign(s.id, 'Work');
  a.setAlarm(s.id, { at: NOW + 5000, color: '#30a46c', sound: true });
  const b = new Store(f); assert.deepEqual(b.session(s.id).alarm, { at: NOW + 5000, color: '#30a46c', sound: true });
  b.setAlarm(s.id, null); assert.equal(new Store(f).session(s.id).alarm, undefined);
  const raw = JSON.parse(fs.readFileSync(f, 'utf8')); raw.sessions[0].alarm = { at: 'soon', color: 'x' }; fs.writeFileSync(f, JSON.stringify(raw));
  assert.equal(new Store(f).session(s.id).alarm, undefined);
  assert.throws(() => b.setAlarm('nope', null));
});

test('header readouts: CPU off and RAM on until chosen; only booleans are accepted', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-hdr-')), 'm.json'), a = new Store(f);
  assert.equal(a.data.ui.showCpu, undefined); assert.equal(a.data.ui.showRam, undefined);   // unset: the page shows RAM and hides CPU
  a.setSettings({ showCpu: true, showRam: false }); assert.equal(a.data.ui.showCpu, true); assert.equal(a.data.ui.showRam, false);
  a.setSettings({ showCpu: 'yes', showRam: 1 }); assert.equal(a.data.ui.showCpu, true); assert.equal(a.data.ui.showRam, false);
  const ui = read('src/ui/ui.js');
  assert.ok(ui.includes("S.ui.showCpu === true") && ui.includes("S.ui.showRam === false"), 'CPU needs an explicit true, RAM an explicit false');
  assert.ok(/#res\[hidden\][^}]*display:none/.test(read('src/ui/ui.css')), 'the hidden attribute must beat display:flex');
});

test('wiring: channels, menu, page touch, script order, settings rows', () => {
  const pre = read('src/preload.js'), main = read('src/main.js');
  for (const ch of ['alarm:set', 'alarm:clear', 'alarm:ack']) { assert.ok(pre.includes(`'${ch}'`), ch + ' allowed'); assert.ok(main.includes(`handle('${ch}'`), ch + ' handled'); }
  assert.ok(main.includes("ipcMain.on('alarm:page'") && read('src/sitepreload.js').includes("ipcRenderer.send('alarm:page')"));
  assert.ok(read('src/sitepreload.js').includes('e.isTrusted'), 'a page script cannot switch an alarm off');
  assert.ok(main.includes("'Alarm…'") && main.includes("label: 'Highlight', submenu") && main.includes("'Clear alarm'") && main.includes("'Clear highlight'"));
  const html = read('src/ui/index.html'); assert.ok(html.indexOf('alarm.js') > 0 && html.indexOf('alarm.js') < html.indexOf('ui.js"'));
  const idx = read('src/ui/settingsindex.js'); assert.ok(idx.includes("id: 'showCpu'") && idx.includes("id: 'showRam'"));
});
test('the row text is not shortened on hover (v35: a leftover rule reserved room for buttons that no longer exist)', () => {
  assert.ok(!/\.item:hover \.text[^{]*\{[^}]*padding-right/.test(read('src/ui/ui.css')));
});
test('a touch of the account row switches a ringing alarm off, but not for the account that is showing', () => {
  const ui = read('src/ui/ui.js');
  assert.ok(ui.includes('const viewing = isSel && live') && ui.includes('ringing && !viewing'));
  const main = read('src/main.js'); assert.ok(main.includes('ALARM_GRACE') && main.includes('function ackAlarm'));
});
