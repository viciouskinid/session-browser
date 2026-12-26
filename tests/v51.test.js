'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const Alarm = require('../src/ui/alarm.js');
const NOW = new Date(2026, 11, 9, 10, 0, 0).getTime();

test('v51: make/normalize keep the alarm time exactly (at) and the keep-highlight flag only when it means something', () => {
  assert.deepEqual(Alarm.make({ at: NOW + 5000, color: '#3E63DD', sound: true, keep: true }, NOW).alarm, { at: NOW + 5000, color: '#3e63dd', sound: true, keep: true });
  assert.deepEqual(Alarm.make({ color: '#3e63dd', keep: true }, NOW).alarm, { at: null, color: '#3e63dd', sound: false });            // no time: nothing to keep past
  assert.deepEqual(Alarm.make({ at: NOW + 5000, keep: true }, NOW).alarm, { at: NOW + 5000, color: null, sound: false });            // no colour: nothing to keep
  assert.equal(Alarm.make({ at: NOW + 5000, minutes: 5 }, NOW).ok, false);
  assert.deepEqual(Alarm.normalize({ at: 5, color: '#abcdef', keep: true }), { at: 5, color: '#abcdef', sound: false, keep: true });
  assert.deepEqual(Alarm.normalize({ at: 5, color: '#abcdef' }), { at: 5, color: '#abcdef', sound: false });
});
test('v51: a kept highlight is only the colour once the alarm has been dealt with; otherwise the alarm is simply gone', () => {
  const m = read('main.js'), i = m.indexOf('function ackAlarm'), c = m.slice(i, i + 500);
  assert.match(c, /a && a\.keep && a\.color \? \{ color: a\.color \} : null/);
});
test('v51: two menu entries and two windows; each leaves the other half alone', () => {
  const m = read('main.js'), u = read('ui/ui.js');
  for (const l of ["label: 'Alarm…', click: () => send('alarm')", "label: 'Highlight', submenu: highlightMenu(id, s, () => send('highlight'))", "label: 'Clear alarm'", "label: 'Clear highlight'"]) assert.ok(m.includes(l), l);
  assert.match(u, /action === 'highlight'\) highlightDialog\(s(, ids)?\)/); assert.match(u, /function highlightDialog\(s(, ids)?\)/);
  const a = u.slice(u.indexOf('function alarmDialog'), u.indexOf('function highlightDialog')), h = u.slice(u.indexOf('function highlightDialog'), u.indexOf('// The sound: two soft tones'));
  assert.match(a, /`Alarm: \$\{s\.label\}`/); assert.doesNotMatch(a, /swatch|alarmcolor|Highlight colour/); assert.match(a, /color, keep/);
  assert.match(h, /`Highlight: \$\{s\.label\}`/); assert.match(h, /Remove the highlight when the alarm goes off/); assert.match(h, /at: cur\.at, sound: cur\.sound === true/);
  assert.match(h, /disabled: !hasTime/);
});
test('v51: choosing a colour already on the account does not reshuffle Recent colours', () => {
  assert.match(read('main.js'), /r\.alarm\.color !== prevColor/);
});
test('v51: Open closed accounts uses the timed action\'s saved page, on the same website only', () => {
  const m = read('main.js');
  assert.match(m, /function ensureView\(s, \{ taskPage = false \} = \{\}\)/);
  assert.match(m, /if \(taskPage && s\.task && s\.task\.url && isHttp\(first\) && Tasks\.sameSite\(first, s\.task\.url\)\) first = s\.task\.url;/);
  assert.match(m, /ensureView\(s, \{ taskPage: true \}\); loadedAt\.set/);
  assert.equal((m.match(/taskPage: true/g) || []).length, 1, 'only the Open closed accounts button asks for it');
});
