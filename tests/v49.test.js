'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const td = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'taskdialog.js'), 'utf8');
test('v49: Recent runs sits below the button row', () => {
  const b = td.indexOf("el('div', { class: 'buttons tkbuttons' }"), l = td.indexOf('\n    logEl);');
  assert.ok(b > 0 && l > b, 'logEl comes after the buttons'); assert.doesNotMatch(td.slice(0, b), /status, logEl/);
});
test('v49: the page address warning compares with the current page, rechecks every 2 s, and stops with the window', () => {
  assert.match(td, /Tasks\.samePage\(nowUrl, pageUrl\)/); assert.match(td, /Tasks\.sameSite\(nowUrl, pageUrl\)/);
  assert.match(td, /different website from the one this account is on now/); assert.match(td, /this account is on a different page now/);
  assert.match(td, /No page saved\. A run will use whatever page/); assert.match(td, /Matches the page this account is on/);
  assert.match(td, /setInterval\(.*2000\)/s); assert.match(td, /if \(tkTimer\) \{ clearInterval\(tkTimer\)/);
  assert.match(td, /Use this page/);
});
