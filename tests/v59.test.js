'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v59: a developer console icon sits after Search in the toolbar, with an error badge', () => {
  const h = src('ui/index.html'); assert.ok(h.indexOf('id="searchbtn"') < h.indexOf('id="devbtn"') && h.indexOf('id="devbtn"') < h.indexOf('id="keys"'));
  assert.match(h, /id="devbadge"/); assert.match(src('ui/ui.js'), /\$\('#devbtn'\)\.onclick = \(\) => call\('dev:console'\)/);
  assert.match(src('ui/ui.js'), /n > 99 \? '99\+'/); assert.match(src('ui/ui.css'), /#devbtn \.badge\{/);
});
test('v59: the menu no longer lists the developer console (F12 and the icon still open it)', () => {
  assert.doesNotMatch(src('contextmenu.js'), /Developer console/); assert.match(src('ui/ui.js'), /e\.key === 'F12'/);
});
test('v59: errors are counted per page, reset on a new page load, and sent in the state', () => {
  const m = src('main.js');
  assert.match(m, /wc\.on\('console-message'/); assert.match(m, /did-start-navigation/); assert.match(m, /nav\.errors = cur \? \(errCount\.get\(cur\.id\) \|\| 0\) : 0/);
  assert.match(m, /devOpen: !!dev \|\|/); assert.match(m, /devtools-opened/);
});
