'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const { Store } = require('../src/store');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const mk = () => { const s = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb53-')), 's.json')); return s; };
const withSession = () => {
  const s = mk(); const ws = s.data.workspaces[0] || s.addWorkspace('Site', 'https://example.com/');
  const sess = s.sessionsOf(ws.id)[0] || s.data.sessions[0]; return { s, ws, sess };
};

test('v53: Timed actions dialog has Steps and While it runs on the right, divided', () => {
  const j = src('ui/taskdialog.js'), c = src('ui/ui.css');
  assert.match(j, /tkcols/); assert.match(j, /tkright/); assert.match(c, /\.tkright\{[^}]*border-left/);
});
test('v53: the Alarm menu entries are hidden unless the setting is on', () => {
  const m = src('main.js'); assert.match(m, /showAlarmMenu === true \? \[\{ label: 'Alarm…'/);
  assert.match(src('ui/settings.js'), /'data-sid': 'taskAlarmMenu'/);
  const s = mk(); s.setSettings({ showAlarmMenu: true }); assert.equal(s.data.ui.showAlarmMenu, true);
});
test('v53: notes can be hidden, unhidden, and reordering leaves hidden notes in their slots', () => {
  const { s, sess } = withSession(); if (!sess) return;
  const a = s.addNote(sess.id, 'a'), b = s.addNote(sess.id, 'b'), c = s.addNote(sess.id, 'c');
  s.setNoteHidden(sess.id, b.id, true); assert.equal(s.notesOf(sess.id).find(n => n.id === b.id).hidden, true);
  s.reorderNotes(sess.id, [c.id, a.id]);
  assert.deepEqual(s.notesOf(sess.id).map(n => n.text), ['c', 'b', 'a']);
  s.setNoteHidden(sess.id, b.id, false); assert.ok(!s.notesOf(sess.id).find(n => n.id === b.id).hidden);
});
test('v53: noteForPage finds a note by its link, ignoring # and a trailing slash', () => {
  const { s, sess } = withSession(); if (!sess) return;
  const n = s.addNote(sess.id, 'page'); s.setNoteLink(sess.id, n.id, 'https://example.com/billing/');
  assert.equal(s.noteForPage(sess.id, 'https://example.com/billing#x').id, n.id);
  assert.equal(s.noteForPage(sess.id, 'https://example.com/other'), null);
});
test('v53: the save-page-as-note button is wired (html, calls, hide when a note exists)', () => {
  assert.match(src('ui/index.html'), /id="pagenote"/);
  const p = src('preload.js'); for (const ch of ['note:savepage', 'note:togglepage', 'watch:set', 'watch:clear', 'watch:get']) assert.ok(p.includes(`'${ch}'`), ch);
  const u = src('ui/ui.js'); assert.match(u, /Save this page as a note/); assert.match(u, /Hide this page/);
  const m = src('main.js'); assert.match(m, /handle\('note:savepage'/); assert.match(m, /noteHere/);
});
test('v53: a state change watch is validated and stored separately from the timed action', () => {
  const { s, sess } = withSession(); if (!sess) return;
  assert.throws(() => s.setWatch(sess.id, { kind: 'appears', loc: {}, message: true }), /which element/);
  assert.throws(() => s.setWatch(sess.id, { kind: 'appears', loc: { text: 'Done' }, message: false }), /at least one action/);
  assert.throws(() => s.setWatch(sess.id, { kind: 'appears', loc: { text: 'Done' }, run: true }), /no timed action steps/);
  const w = s.setWatch(sess.id, { kind: 'disappears', loc: { text: 'Loading', bogus: 'x' }, message: true, color: '#ABCDEF' });
  assert.equal(w.kind, 'disappears'); assert.deepEqual(w.loc, { text: 'Loading' }); assert.equal(w.color, '#abcdef'); assert.equal(w.on, true);
  assert.equal(s.session(sess.id).task, undefined);
  s.setWatch(sess.id, null); assert.equal(s.session(sess.id).watch, undefined);
});
test('v53: the watcher takes a baseline first, honours the cooldown, and never scrolls the page', () => {
  const m = src('main.js'), p = src('sitepreload.js');
  assert.match(m, /const first = m\.present === undefined/); assert.match(m, /WATCH_COOLDOWN = 60000/);
  assert.match(m, /if \(first\) continue/); assert.match(m, /w\.kind === 'appears' && !was && r\.present/);
  assert.match(p, /peek: a => \{\s*const r = find\(a\.loc, true\)/); assert.match(p, /if \(!quiet && !inView\(\)\)/);
});
test('v53: copied-time card checks only for a time, is on by default, and opens Timed actions with it', () => {
  const m = src('main.js'), u = src('ui/ui.js'), t = src('ui/taskdialog.js');
  assert.match(m, /Tasks\.timeIn\(t\)/); assert.match(m, /store\.data\.ui\.clipTime === false/); assert.ok(!/clipboard\.readText[^\n]*(log|store\.)/.test(m.split('function clipTick')[1].split('setInterval')[0]));
  assert.match(u, /sb\.on\('clip:edit'/); assert.match(u, /taskDialog\(s, null, p\.time, p\.date\)/); assert.match(t, /function taskDialog\(s, recorded, prefillTime(, prefillDate)?\)/);
  assert.match(src('preload.js'), /'clip:edit'/);
  const s = mk(); s.setSettings({ clipTime: false }); assert.equal(s.data.ui.clipTime, false);
});
test('v53: new settings rows have registry entries on the Timed actions page', () => {
  const SI = require('../src/ui/settingsindex'); for (const id of ['taskClipTime', 'taskAlarmMenu']) { const e = SI.REGISTRY.find(x => x.id === id); assert.ok(e && e.cat === 'tasks', id); assert.match(src('ui/settings.js'), new RegExp(`'data-sid': '${id}'`)); }
});
