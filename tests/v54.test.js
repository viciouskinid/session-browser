'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const sc = require('../src/sitescope');
const { Store } = require('../src/store');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('v54: claude.com is the same website as claude.ai and anthropic.com', () => {
  assert.equal(sc.sameSite('https://claude.com/', 'https://claude.ai/chat/abc'), true);
  assert.equal(sc.sameSite('https://claude.com/', 'https://www.anthropic.com/x'), true);
  assert.equal(sc.sameSite('https://claude.com/', 'https://example.com/'), false);
});
test('v54: a note on a claude.ai page can be saved in a tab that started on claude.com', () => {
  const s = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb54-')), 's.json'));
  const ws = s.addWorkspace('claude', 'https://claude.com/');
  const a = s.addSession(ws.id); s.assign(a.id, 'Me');
  const n = s.addNote(a.id, 'x'); s.setNoteLink(a.id, n.id, 'https://claude.ai/chat/abc');
  assert.equal(s.noteForPage(a.id, 'https://claude.ai/chat/abc').id, n.id);
  assert.throws(() => s.setNoteLink(a.id, n.id, 'https://example.com/'));
});
test('v54: right-clicking a website tab offers Change start address (channels, handler, dialog)', () => {
  const p = src('preload.js'), m = src('main.js'), u = src('ui/ui.js');
  assert.match(p, /'ctx:site'/); assert.match(p, /'ws:starturl'/);
  assert.match(m, /handle\('ctx:site'/); assert.match(m, /Change start address…/); assert.match(m, /handle\('ws:starturl'/);
  assert.match(u, /oncontextmenu: e => \{ e\.preventDefault\(\); call\('ctx:site', ws\.id\)/);
  assert.match(u, /action === 'starturl'/);
});
test('v54: a tab with accounts may only change its start address within the same website', () => {
  const m = src('main.js');
  assert.match(m, /wsLocked\(w\) && !scope\.sameSite\(w\.startUrl, u\)/);
});
