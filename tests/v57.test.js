'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const { Store } = require('../src/store');
const dd = require('../src/devdock');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const mk = () => { const s = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb57-')), 's.json')); const ws = s.addWorkspace('x', 'https://claude.ai/'), a = s.addSession(ws.id); s.assign(a.id, 'Me'); return { s, id: a.id }; };

test('v57: new notes go to the top; old notes keep their order; undo of a delete still puts a note back where it was', () => {
  const { s, id } = mk();
  const a = s.addNote(id, 'first'), b = s.addNote(id, 'second'), c = s.addNote(id, 'third');
  assert.deepEqual(s.session(id).notes.map(n => n.text), ['third', 'second', 'first']);
  const r = s.removeNote(id, b.id); assert.equal(r.index, 1);
  s.restoreNote(id, r.note, r.index); assert.deepEqual(s.session(id).notes.map(n => n.text), ['third', 'second', 'first']);
  assert.ok(a && c);
});
test('v57: the notes window scrolls to the top after adding', () => {
  assert.match(src('ui/notes.js'), /list\.scrollTop = 0; list\.firstElementChild/);
});
test('v57: the icon column widens only while a button is hovered, and sits above the console', () => {
  const m = src('main.js'), p = src('preload.js');
  assert.match(m, /width: Math\.max\(DEV_RAIL, dev\.hover \|\| 0\)/); assert.match(m, /handle\('layout:devhover'/); assert.ok(p.includes("'layout:devhover'"));
  assert.match(m, /win\.contentView\.addChildView\(dev\.host\); win\.contentView\.addChildView\(dev\.rail\)/); assert.match(m, /setBackgroundColor\('#00000000'\)/);
  const j = src('ui/devrail.js'), c = src('ui/devrail.css');
  assert.match(j, /layout:devhover/); assert.match(j, /RailHover\.attach/); const rh = src('ui/railhover.js'); assert.match(rh, /pointerenter/); assert.match(rh, /focus/); assert.match(c, /\.ib\.ext:not\(:disabled\)\{z-index:5/); assert.match(rh, /classList\.add\('ext'\)/); assert.match(c, /#col\{[^}]*width:44px/);
  assert.match(c, /html,body\{[^}]*background:transparent/);
});
test('v57: the Elements sidebar rail script is valid and has an icon for each Elements tab', () => {
  assert.doesNotThrow(() => new Function('return ' + dd.side()));
  for (const id of ['styles', 'computed', 'elements.layout', 'elements.event-listeners', 'elements.dom-breakpoints', 'elements.dom-properties', 'accessibility.view']) assert.ok(dd.SIDE_ICONS[id], id);
  assert.match(src('main.js'), /devdock\.side\(\)/);
  assert.match(dd.side(), /unrecognised/);   // an unfamiliar layout is left alone
});
