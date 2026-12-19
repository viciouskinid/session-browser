'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v63: the collapsed header card is one row of icon buttons (names are tooltips, no text)', () => {
  const c = src('ui/minirow.css'), j = src('ui/minirow.js');
  assert.match(c, /#head\{display:none;flex-direction:row;/); assert.match(c, /\.hrow:first-child\{width:64px\}/); assert.match(c, /\.ht\{display:none\}/);
  assert.match(j, /b\.title = it\.label \|\| ''/); assert.doesNotMatch(j, /className = 'ht'/);
});
test('v63: the wheel over a collapsed row scrolls the accounts list', () => {
  const j = src('ui/minirow.js'), m = src('main.js'), u = src('ui/ui.js'), p = src('preload.js');
  assert.match(j, /addEventListener\('wheel', wheelFwd, \{ passive: false \}\)/); assert.match(j, /act: 'wheel'/);
  assert.match(m, /p\.act === 'wheel'/); assert.match(m, /send\('rail-wheel'/); assert.ok(p.includes("'rail-wheel'"));
  assert.match(u, /sb\.on\('rail-wheel'/); assert.match(u, /list\.scrollTop \+= /); assert.match(u, /row\.dispatchEvent\(new MouseEvent\('mouseenter'\)\)/);
});
test('v63: Delete note slides out beside the page-note button, with Undo', () => {
  const h = src('ui/index.html'), c = src('ui/ui.css'), u = src('ui/ui.js'), m = src('main.js'), p = src('preload.js');
  assert.match(h, /id="pagenote" hidden><\/button>\s*<button type="button" id="pagenotedel" hidden>/);
  assert.match(c, /#toolbar #pagenotedel\{position:absolute;right:38px/); assert.match(c, /#toolbar #pagenote:hover:not\(\[data-state=none\]\)\+#pagenotedel/);
  assert.match(u, /d\.hidden = st === 'none'/); assert.match(u, /call\('note:deletepage'\)/); assert.match(u, /call\('note:undeletepage'\)/);
  for (const ch of ['note:deletepage', 'note:undeletepage']) { assert.ok(p.includes(`'${ch}'`)); assert.match(ch, /^[a-z]+:[A-Za-z]+$/); assert.ok(m.includes(`handle('${ch}'`)); }
});
test('v63: store.removeNote / restoreNote bring a page note back where it was', () => {
  const { Store } = require('../src/store'); const s = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb63-')), 's.json'));
  const ws = s.addWorkspace('x', 'https://x.test/'), sess = s.addSession(ws.id);
  s.assign(sess.id, 'A'); const a = s.addNote(sess.id, 'one'), b = s.addNote(sess.id, 'two'); s.setNoteLink(sess.id, a.id, 'https://x.test/p');
  const r = s.removeNote(sess.id, a.id); assert.equal(s.session(sess.id).notes.length, 1);
  s.restoreNote(sess.id, r.note, r.index); const ns = s.session(sess.id).notes; assert.equal(ns.length, 2); assert.equal(ns[r.index].id, a.id); assert.equal(ns[r.index].link, 'https://x.test/p');
});
test('v63: the toast keeps one line in the helper block (its lines 0-45 are sliced by tests and probes)', () => {
  const L = src('ui/ui.js').split('\n'); assert.match(L[44], /^function toast\(msg, undo\)/); assert.match(L[45], /^async function call\(/); assert.ok(!L.slice(0, 46).join('\n').includes('new Date('));
});
