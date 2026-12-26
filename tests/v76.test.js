'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test('v76: the avatar goes to the tab address, the rest of the row only shows the account', () => {
  const u = read('src/ui/ui.js'), m = read('src/main.js'), r = read('src/ui/minirow.js');
  assert.match(u, /class: 'av', title:[^\n]*e\.stopPropagation\(\);.*call\('sess:home', s\.id\)/);
  assert.match(u, /class: 'row'[^\n]*onclick: e => \{[^\n]*call\('sess:select', s\.id\)/);
  assert.ok(read('src/preload.js').includes("'sess:home'"));
  assert.match(m, /homeSession\(id\) \{[\s\S]{0,300}loadURL\(ws\.startUrl\)/);
  assert.match(m, /p\.act === 'home' && id\) return actions\.homeSession\(id\)/);
  assert.match(r, /closest\('#av'\) \? 'home' : 'select'/);
});
