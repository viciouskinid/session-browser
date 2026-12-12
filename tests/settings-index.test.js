'use strict';
// The Settings search (header box): the matcher in src/ui/settingsindex.js, and a guard that the list of settings and the rows on the page agree.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const SI = require('../src/ui/settingsindex');
const Themes = require('../src/ui/themes');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ids = (q, ctx, themes) => SI.find(q, ctx, themes).flat.map(x => x.id);

test('every row on the Settings page is in the list, and every entry in the list has a row', () => {
  const src = read('src/ui/settings.js');
  const onPage = new Set([...src.matchAll(/'data-sid': '(\w+)'/g)].map(m => m[1]));
  for (const m of src.matchAll(/\bradio\('(\w+)'/g)) onPage.add(m[1]);   // radio() tags its own fieldset with its name
  const listed = new Set(SI.REGISTRY.map(e => e.id));
  assert.equal(listed.size, SI.REGISTRY.length, 'ids are unique');
  assert.deepEqual([...onPage].filter(i => !listed.has(i)), [], 'rows with no entry in the list');
  assert.deepEqual([...listed].filter(i => !onPage.has(i)), [], 'entries with no row on the page');
  for (const e of SI.REGISTRY) { assert.ok(SI.CATEGORIES.some(c => c[0] === e.cat), e.id + ' has a known category'); assert.ok(e.label && e.help, e.id + ' has a label and help'); }
});

test('the search box and the categories exist in the page, and the script is loaded before settings.js', () => {
  const html = read('src/ui/index.html');
  assert.ok(html.indexOf('settingsindex.js') > 0 && html.indexOf('settingsindex.js') < html.indexOf('settings.js"'));
  const src = read('src/ui/settings.js');
  for (const a of ["role: 'combobox'", "placeholder: 'Search settings'", "'aria-controls': 'set-results'", "role: 'listbox'", "role: 'status'"]) assert.ok(src.includes(a), a);
});

test('matching ignores case and accents, and every word must be found', () => {
  assert.ok(ids('SPELLING').includes('spellLanguage'));
  assert.deepEqual(SI.find('   ').flat, []);
  assert.ok(ids('dictionary').includes('dictionarySource'));
  assert.equal(SI.fold('Café Ünïcode'), 'cafe unicode');
  assert.ok(SI.find('cafe', {}, [{ id: 'x', name: 'Café Noir', mode: 'dark' }]).flat.some(x => x.themeId === 'x'), 'an accented name is found without the accent');
  assert.ok(ids('night').includes('mode'), 'a synonym finds Mode');
  assert.ok(ids('search engine').includes('engine'));
  assert.ok(!ids('search engine zzzz').length);
  assert.deepEqual(ids('qqqqqq'), []);
});

test('ranking: the whole label, then a label that starts with the words, then the label, keywords, options, category, help', () => {
  assert.equal(ids('mode')[0], 'mode');                          // exact label beats everything that merely mentions "mode"
  assert.equal(ids('download')[0] === 'downloadDir' || ids('download')[0] === 'peakSpeed', true);
  const r = ids('night');                                        // keyword only
  assert.equal(r[0], 'mode');
  assert.ok(SI.score({ label: 'Alpha', keywords: '', options: '', cat: 'general', section: '', help: 'beta' }, ['beta']) < SI.score({ label: 'Beta', keywords: '', options: '', cat: 'general', section: '', help: '' }, ['beta']));
  const opt = { label: 'x', keywords: '', options: 'zed', cat: 'general', section: '', help: '' }, kw = { label: 'x', keywords: 'zed', options: '', cat: 'general', section: '', help: '' }, hp = { label: 'x', keywords: '', options: '', cat: 'general', section: '', help: 'zed' };
  assert.ok(SI.score(kw, ['zed']) > SI.score(opt, ['zed']) && SI.score(opt, ['zed']) > SI.score(hp, ['zed']));
});

test('results are grouped by category, the category with the best hit first, with a count per category', () => {
  const r = SI.find('dark');
  assert.equal(r.groups[0].cat, 'appearance');
  assert.equal(r.flat.length, r.groups.reduce((n, g) => n + g.items.length, 0));
  assert.equal(r.counts.appearance, r.groups[0].items.length);
  const sorted = r.groups.map(g => g.items[0].score);
  assert.deepEqual(sorted, [...sorted].sort((a, b) => b - a));
});

test('unavailable settings are listed with the reason; nothing stored is ever indexed', () => {
  const off = SI.find('windows hello', { helloSupported: false }).flat.find(x => x.id === 'hello');
  assert.ok(off.disabled && /only available on Windows/.test(off.helpText));
  assert.ok(!SI.find('windows hello', { helloSupported: true }).flat.find(x => x.id === 'hello').disabled);
  assert.ok(SI.find('dictionary', { lookupOn: false }).flat.find(x => x.id === 'dictionarySource').disabled);
  assert.ok(SI.find('start freeing', { autoOn: false }).flat.find(x => x.id === 'autoFreePercent').disabled);
  const blob = JSON.stringify(SI.REGISTRY.map(e => [e.label, e.help, e.keywords, e.options]));
  assert.ok(!/https?:\/\//.test(blob), 'no addresses');
});

test('theme names are found (a handful, then a count of the rest), and choosing one never applies it', () => {
  const themes = Themes.BUILTIN.map(t => ({ id: t.id, name: t.name, mode: t.mode }));
  const name = themes[10].name, r = SI.find(name, {}, themes), hit = r.flat.find(x => x.kind === 'theme' && x.themeName === name);
  assert.ok(hit && hit.cat === 'appearance' && hit.themeId === themes[10].id);
  assert.match(hit.helpText, /without applying/);
  const many = SI.find('a', {}, themes);
  assert.ok(many.flat.filter(x => x.kind === 'theme').length <= SI.THEME_CAP);
  assert.ok(many.moreThemes > 0);
  const src = read('src/ui/settings.js'), jump = src.slice(src.indexOf('function jump(it)'), src.indexOf('queryIn.oninput'));
  assert.ok(!/save\(|pickTheme|sb\.invoke/.test(jump), 'jump() never saves or applies anything');
});

test('the matched words are marked in the label', () => {
  assert.deepEqual(SI.mark('Search engine', ['engine']), [{ t: 'Search ', m: false }, { t: 'engine', m: true }]);
  assert.deepEqual(SI.mark('Search engine', ['zzz']), [{ t: 'Search engine', m: false }]);
  assert.equal(SI.mark('Text size', ['text', 'size']).filter(p => p.m).map(p => p.t).join('|'), 'Text|size');
  assert.deepEqual(SI.mark('Café', ['cafe']), [{ t: 'Café', m: true }]);
});

test('the search box is in the header between the title and Close, with its keyboard behaviour', () => {
  const src = read('src/ui/settings.js'), css = read('src/ui/settings.css');
  assert.ok(/el\('h3', \{ id: 'set-title' \}[\s\S]{0,80}el\('div', \{ class: 'ssearch' \}[\s\S]{0,200}aria-label': 'Close settings'/.test(src));
  assert.ok(/e\.key === '\/'/.test(src) && /ArrowDown/.test(src) && /ArrowUp/.test(src) && /e\.key === 'Enter'/.test(src) && /Escape' && queryIn\.value/.test(src));
  assert.ok(/max-width:640px[\s\S]*"title close" "search search"/.test(css), 'full-width second row on a narrow window');
});
