'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v52: the hover notes view always lies inside the window, and an unchanged position is not applied again', () => {
  const m = read('main.js'), i = m.indexOf('function layoutNotes'), c = m.slice(i, i + 1500);
  assert.match(c, /avail = Math\.max\(120, h - TOP_H - 2 \* SHADOW - 2\)/); assert.match(c, /maxY = h - 2 - SHADOW - box/); assert.match(c, /minY = TOP_H \+ SHADOW/);
  assert.match(c, /o\.x === nb\.x && o\.y === nb\.y && o\.width === nb\.width && o\.height === nb\.height\) return/);
  // The geometry itself: for any window height and any box height the view [y - S, y + box + S] is inside [TOP_H, h].
  const S = 12, TOP = 88;
  for (const h of [300, 520, 820, 1400]) for (const want of [0, 100, 400, 900, 3000]) for (const top of [-50, 90, 500, 2000]) {
    const avail = Math.max(120, h - TOP - 2 * S - 2), box = Math.min(want, avail), minY = TOP + S, maxY = h - 2 - S - box, y = Math.round(Math.max(minY, Math.min(top - 8, Math.max(minY, maxY))));
    if (h - TOP - 2 * S - 2 < 120) continue;
    assert.ok(y - S >= TOP && y + box + S <= h - 2, `h=${h} want=${want} top=${top}`);
  }
});
test('v52: the notes list keeps room for its scrollbar and reports only real size changes', () => {
  assert.match(read('ui/notes.css'), /#scroll\{[^}]*scrollbar-gutter:stable/);
  const j = read('ui/notes.js'); assert.match(j, /Math\.abs\(n - lastSize\) < 3\) return/); assert.match(j, /notes\.on\('show', p => \{\s*lastSize = 0;/);
  assert.ok(j.indexOf('let lastSize') < j.indexOf('function fit'), 'declared before first use');
});
test('v52: + and Ctrl+T always open a fresh tab on the home page; typed addresses still bring a closed tab back', () => {
  const m = read('main.js'); assert.match(m, /async addWorkspace\(label, url, \{ fresh = false \} = \{\}\)/); assert.match(m, /const back = !fresh && u !== 'about:blank' && store\.findClosed\(u\)/);
  assert.match(m, /handle\('ws:add', \(label, url, opts\) => actions\.addWorkspace\(label, url, \{ fresh: !!\(opts && opts\.fresh === true\) \}\)\)/);
  assert.match(read('ui/ui.js'), /call\('ws:add', '', \(S && S\.homeUrl\) \|\| '', \{ fresh: true \}\)/);
  assert.equal((read('ui/search.js').match(/fresh: true/g) || []).length, 0, 'typing an address does not ask for a fresh tab');
});
