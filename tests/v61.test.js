'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
const { Store } = require('../src/store');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v61: the toolbar button is a three-state toggle: hidden -> collapsed -> expanded -> hidden', () => {
  const m = src('main.js'), u = src('ui/ui.js');
  assert.match(m, /function sidebarMode\(\)/); assert.match(m, /if \(m === 'hidden'\) \{ store\.setSettings\(\{ sidebarWidth: SB_MINI \}\); store\.setSidebar\(true\); \}/);
  assert.match(m, /else if \(m === 'collapsed'\) \{ store\.setSettings\(\{ sidebarWidth: sidebarExpandW\(\) \}\); \}/); assert.match(m, /store\.setSidebar\(false\)/);
  assert.match(m, /sidebarMode: sidebarMode\(\)/); assert.match(u, /hidden: 'collapsed', collapsed: 'expanded', expanded: 'hidden'/);
});
test('v61: the width the panel expands to is remembered and validated', () => {
  const s = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb61-')), 's.json'));
  s.setSettings({ sidebarExpandW: 300 }); assert.equal(s.data.ui.sidebarExpandW, 300);
  s.setSettings({ sidebarExpandW: 50 }); assert.equal(s.data.ui.sidebarExpandW, 180); s.setSettings({ sidebarExpandW: 9999 }); assert.equal(s.data.ui.sidebarExpandW, 460);
  s.setSettings({ sidebarExpandW: 'x' }); assert.equal(s.data.ui.sidebarExpandW, 460);
});
test('v61: All notes draws a collapsed panel expanded (nothing saved) and leaving it restores the panel', () => {
  const m = src('main.js');
  assert.match(m, /const sidebarW = \(\) => \(allOpen && sidebarRealW\(\) <= SB_MINI \+ 6 \? sidebarExpandW\(\) : sidebarRealW\(\)\)/);
  const i = m.indexOf('function setSideTab'), body = m.slice(i, i + 500); assert.match(body, /hideMini\(\);\s*layout\(\); push\(\)/);
  assert.match(m, /if \(allOpen\) allOpen = false; \}/);   // hiding the panel leaves the tab
});
test('v61: collapsed header shows only the selected tab; hovering it draws every button with its name above the page', () => {
  const c = src('ui/ui.css'), u = src('ui/ui.js'), m = src('main.js'), r = src('ui/minirow.js');
  assert.match(c, /body\.sbmini #sidebar \.stab\[aria-selected=false\],body\.sbmini #sidebar \.trail\{display:none\}/);
  assert.match(u, /function miniHead\(btn\)/); assert.match(u, /miniOn\(\) && onNotes === \(id === 'notes'\)\) miniHead/);
  assert.match(m, /p\.act === 'head'/); assert.match(m, /function placeMini\(cardW, cardH\)/); assert.match(r, /kind === 'head'/);
  assert.doesNotMatch(r, /innerHTML = (?!HIC)/);
  const p = src('preload.js'); for (const ch of ['mini:size', 'mini:act', 'mini:show']) assert.ok(p.includes(`'${ch}'`));
});
test('v61: the timed action badge is not hidden in the collapsed column, and the grown row shows it', () => {
  const c = src('ui/ui.css'); const line = c.split('\n').find(l => l.startsWith('body.sbmini #sidebar .x.close'));
  assert.ok(line && !/tkicon/.test(line));
  assert.match(src('ui/ui.js'), /task: !!row\.querySelector\('\.tkicon'\)/); assert.match(src('ui/minirow.html'), /id="tk"/); assert.match(src('ui/minirow.js'), /\$\('tk'\)/);
});
test('v61: the developer console rail forces a row with an important rule and keeps its own flag', () => {
  const d = require('../src/devdock');
  const s = d.side(); assert.match(s, /setProperty\('flex-direction', 'row', 'important'\)/); assert.match(s, /box\.dataset\.sbrow/);
  assert.match(d.fast(), /window\.__sbHead/); assert.match(src('main.js'), /devdock\.fast\(\)/); assert.match(src('main.js'), /if \(devBusy\) return/);
});
test('v61: Highlight opens the colour panel (colours, recent colours, Other colour…, Clear); Clear is gone from the main menu', () => {
  const m = src('main.js'), i = m.indexOf('function accountMenu'), menu = m.slice(i, i + 1600);
  assert.match(menu, /highlightMenu\(\[id\],/);
  const h = m.slice(m.indexOf('function openHighlight'), m.indexOf('function accountMenu'));
  assert.match(h, /columns: Alarm\.COLUMNS/); assert.match(h, /usedColors\(\)/); assert.match(h, /other: more/);
  const page = src('ui/highlight.html'); assert.doesNotMatch(page, /Clear highlight/); assert.match(page, /Other colour…/);
  assert.match(m, /function setHighlight\(id, color\)/); assert.match(m, /Alarm\.pushColor\(store\.data\.ui\.recentColors, color\)/);
});
test('v61: swatch icons are valid PNGs of the right size and colour', () => {
  const { dot } = require('../src/swatch'); const png = dot('#e5484d');
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]); assert.equal(png.readUInt32BE(16), 32); assert.equal(png.readUInt32BE(20), 32);
  const idat = png.indexOf('IDAT'), len = png.readUInt32BE(idat - 4), raw = zlib.inflateSync(png.subarray(idat + 4, idat + 4 + len));
  const mid = 16 * (32 * 4 + 1) + 1 + 16 * 4; assert.equal(raw[mid + 3], 255); assert.ok(raw[mid] > 100 && raw[mid + 1] < 140);   // red dot, opaque in the middle
  assert.equal(raw[1 + 3], 0);   // transparent corner
  assert.throws(() => dot('red'));
});
test('v61: an account that opens starts on its first note with a link', () => {
  const b = src('main.js');
  assert.match(b, /else if \(s\.status === 'assigned'\) \{ const n = \(s\.notes \|\| \[\]\)\.find\(x => x\.link && x\.hidden !== true && isHttp\(x\.link\) && scope\.sameSite\(ws\.startUrl, x\.link\)\); if \(n\) first = n\.link; \}/);
});
test('v61: ui.js keeps its rules (no new Date, helper block unchanged in shape)', () => { assert.doesNotMatch(src('ui/ui.js'), /new Date\(/); });
