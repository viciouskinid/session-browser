'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const { Store } = require('../src/store');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v60: the console no longer gets a second window (the request for it is refused, nothing is hidden)', () => {
  const m = src('main.js');
  assert.match(m, /dev\.host\.webContents\.setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
  assert.doesNotMatch(m, /hideDevStrays|setOpacity\(0\)|device_mode_emulation/);
});
test('v60: the unassigned avatar is styled like the account avatars', () => {
  const c = src('ui/ui.css');
  assert.match(c, /\.item\[data-sid\] \.avatar,\.item\.un \.avatar\{width:34px;height:34px/); assert.match(c, /\.item\[data-sid\] \.row,\.item\.un \.row\{/);
});
test('v60: the accounts panel can be 64 wide (avatar column); narrower than 140 snaps to it, 140 and up is at least 180', () => {
  const s = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb60-')), 's.json'));
  s.setSettings({ sidebarWidth: 64 }); assert.equal(s.data.ui.sidebarWidth, 64);
  s.setSettings({ sidebarWidth: 10 }); assert.equal(s.data.ui.sidebarWidth, 64); s.setSettings({ sidebarWidth: 9999 }); assert.equal(s.data.ui.sidebarWidth, 460);
  assert.match(src('main.js'), /Number\(wd\) < 140 \? SB_MINI : Math\.max\(180, Number\(wd\)\)/);
  assert.match(src('ui/ui.js'), /w < 140 \? MINI : Math\.max\(FULL_MIN, Math\.min\(MAX, w\)\)/);
});
test('v60: the collapsed column is drawn by a window above the page, with the channels allowed and the page CSP-clean', () => {
  const m = src('main.js'), p = src('preload.js');
  for (const c of ['mini:show', 'mini:size', 'mini:hide', 'mini:act']) { assert.ok(p.includes(`'${c}'`), c); assert.ok(m.includes(`handle('${c}'`), c); }
  assert.ok(p.includes("'mini-row'")); assert.match(m, /screen\.getCursorScreenPoint\(\)/); assert.match(m, /mini\.view\.webContents/);
  const h = src('ui/minirow.html'); assert.doesNotMatch(h, /<script>|style=/); assert.match(h, /script-src 'self'/);
  assert.doesNotMatch(src('ui/minirow.js'), /innerHTML(?! = HIC)|new Date\(/);   // v61: the header card's icons are fixed strings in the file (HIC)
});
test('v60: collapsed rows show on hover or focus, keep names for screen readers, and notes follow the overlay', () => {
  const u = src('ui/ui.js'), c = src('ui/ui.css'), m = src('main.js');
  assert.match(u, /onmouseenter: e => miniOn\(\) \? miniShow\(e\.currentTarget, s, ws\.id\)/); assert.match(u, /onfocusin: e => miniOn\(\) \? miniShow/);
  assert.match(c, /body\.sbmini #sidebar \.text\{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect/);
  assert.match(m, /Math\.max\(sidebarOpen\(\) \? sidebarW\(\) : 0, mini && mini\.right \|\| 0\) \+ 6/); assert.match(m, /function notesHover\(id, rect\)/);
});
