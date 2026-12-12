'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v50: the clock icon is a button that opens the saved page, without selecting twice or breaking the row', () => {
  const u = read('ui/ui.js'); assert.match(u, /class: 'tkicon'.*role: 'button', tabindex: '0'/s); assert.match(u, /e\.stopPropagation\(\); openTaskPage\(s\.id\)/);
  assert.match(u, /e\.key === 'Enter' \|\| e\.key === ' '/); assert.doesNotMatch(u, /new Date\(/);
  assert.match(read('ui/ui.css'), /\.tkicon\{[^}]*pointer-events:auto;cursor:pointer/);
  assert.match(read('preload.js'), /'task:openpage'/);
});
test('v50: main selects the account, loads the saved page only on the same website and only when different', () => {
  const m = read('main.js'), i = m.indexOf("handle('task:openpage'"), c = m.slice(i, i + 1400);
  assert.match(c, /actions\.selectSession\(id\)/); assert.match(c, /Tasks\.samePage\(cur, url\)\) return 'there'/); assert.match(c, /!Tasks\.sameSite\(cur, url\)\) return 'othersite'/); assert.match(c, /loadURL\(url\)/); assert.match(c, /return 'nopage'/);
  const t = read('ui/taskdialog.js'); for (const k of ['nopage', 'othersite', 'loaded', 'there']) assert.ok(t.includes(k + ':'), k);
});
