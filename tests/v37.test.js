'use strict';
// v37: Open closed accounts (15 at a time, new name and icon), the && menu labels, spelling suggestions on hover.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('Open closed accounts: batches of 15, only accounts that are not open, new name, tooltip and icon', () => {
  const ui = read('src/ui/ui.js'), main = read('src/main.js');
  assert.ok(main.includes('const LOAD_BATCH = 15;') && main.includes('i += LOAD_BATCH') && main.includes('todo.slice(i, i + LOAD_BATCH)'), 'batches of 15');
  assert.ok(main.includes("s.status === 'assigned' && !views.has(s.id)"), 'accounts already open are left alone');
  assert.ok(main.includes('loadedAt.set(s.id, Date.now())'), 'counted as just used so memory freeing does not undo it');
  assert.ok(main.includes('Every account on this website is already open.') && main.includes('`Opened ${n} account'));
  assert.ok(ui.includes("title: S.loadAll ? 'Opening closed accounts…' : (closedCount ? 'Open closed accounts' :"), 'tooltip is exactly "Open closed accounts"');
  assert.ok(ui.includes("'aria-label': 'Open closed accounts'") && ui.includes("icon('openall', 16)") && !ui.includes('Load all accounts'));
  assert.ok(ui.includes("!x.open).length") && ui.includes('disabled: !!S.loadAll || !closedCount'), 'disabled when nothing is closed');
  assert.ok(ui.includes('openall:'), 'icon defined');
});

test('menu labels: a real & is written && so Windows does not treat it as a shortcut marker', () => {
  const main = read('src/main.js');
  assert.ok(main.includes("label: 'Alarm…'") && main.includes("label: 'Highlight', submenu") && main.includes("label: 'Clear alarm'") && main.includes("label: 'Clear highlight'"));
  assert.ok(!/label: '[^']*[^&]&[^&][^']*'/.test(main), 'no other menu label has a single &');
});

// The pure word rules of the hover list live in sitepreload.js between two markers (a sandboxed preload cannot require files), so they are run from there.
const pure = (() => {
  const src = read('src/sitepreload.js'), a = src.indexOf('// SPELLHOVER-PURE-START'), b = src.indexOf('// SPELLHOVER-PURE-END');
  assert.ok(a > 0 && b > a);
  return new Function(src.slice(a, b) + '; return { shWords, shWordAt };')();
})();

test('hover spelling: which words are offered', () => {
  const w = t => pure.shWords(t).map(x => x.word);
  assert.deepEqual(w('I will recieve teh book'), ['will', 'recieve', 'teh', 'book']);   // single letters are never offered
  assert.deepEqual(w("don't 'quoted' rock'n'roll"), ["don't", 'quoted', "rock'n'roll"]);
  assert.deepEqual(w('naïve café Ünder'), ['naïve', 'café', 'Ünder']);
  assert.deepEqual(w('mail user@example.com or see http://example.org/path_x now'), ['mail', 'or', 'see', 'now']);   // addresses and paths skipped
  assert.deepEqual(w('abc123 123abc ok'), ['ok']);
  assert.deepEqual(w('NASA uses camelCase and iPhone'), ['uses', 'and']);   // acronyms and camelCase names skipped
  assert.deepEqual(w('end. Next'), ['end', 'Next']);
  const t = 'hello recieve world';
  assert.equal(pure.shWordAt(t, 8).word, 'recieve'); assert.equal(pure.shWordAt(t, 6).start, 6); assert.equal(pure.shWordAt(t, 20), null);
  const x = pure.shWords(t)[1]; assert.equal(t.slice(x.start, x.end), 'recieve');
});

test('hover spelling: page side is guarded, the app side answers only account pages, the setting exists', () => {
  const pre = read('src/sitepreload.js'), main = read('src/main.js'), store = read('src/store.js'), set = read('src/ui/settings.js'), idx = read('src/ui/settingsindex.js');
  assert.ok(pre.includes("if (!e.isTrusted) return;") && pre.includes("e.isTrusted"), 'script-made events never open it or click it');
  assert.ok(pre.includes("mode: 'closed'") && pre.includes('adoptedStyleSheets'), 'closed shadow root with constructed styles (page CSP cannot block it)');
  assert.ok(pre.includes("webFrame.isWordMisspelled(hit.word)") && pre.includes("webFrame.getWordSuggestions(hit.word)"));
  assert.ok(pre.includes("document.execCommand('insertText'"), 'inserted like typing, so undo works');
  assert.ok(pre.includes('hit.field.value.slice(hit.start, hit.end) !== hit.word'), 'only replaces if the text is still the same word');
  assert.ok(main.includes("ipcMain.handle('spell:hover-on'") && main.includes("ipcMain.on('spell:add'") && main.includes('hoverSpellOk(e)'));
  assert.ok(main.includes("e.senderFrame === e.sender.mainFrame"), 'main frame of an account only');
  assert.ok(store.includes("typeof patch.hoverSpell === 'boolean'"));
  assert.ok(set.includes("radio('hoverSpell'") && idx.includes("id: 'hoverSpell'"));
  assert.ok(main.includes("store.data.ui.hoverSpell !== false"), 'on by default');
});
