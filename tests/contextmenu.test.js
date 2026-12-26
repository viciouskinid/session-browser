'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildTemplate, buildMainMenu } = require('../src/contextmenu');
const { ICONS } = require('../src/menuicons');

const log = [];
const acts = new Proxy({ canGoBack: true, canGoForward: false, suggestLogins: null }, { get: (t, k) => k in t ? t[k] : (...args) => log.push([k, ...args]) });
const labels = t => t.filter(i => i.type !== 'separator').map(i => i.label);
const click = (t, label) => t.find(i => i.label === label).click();

test('a misspelled word offers ALL corrections in one Spelling submenu, with Add to dictionary at its bottom below a divider', () => {
  const t = buildTemplate({ isEditable: true, misspelledWord: 'recieve', dictionarySuggestions: ['receive', 'relieve', 'deceive'], editFlags: { canUndo: true, canCut: true, canCopy: true, canPaste: true, canSelectAll: true } }, acts);
  assert.equal(labels(t)[labels(t).length - 1], 'Spelling'); assert.ok(!labels(t).includes('Add to dictionary'));   // no longer a separate item of the main menu
  const sub = t[t.length - 1].submenu;   // the Spelling submenu is the last item (v44)
  assert.deepEqual(sub.map(i => i.type === 'separator' ? '-' : i.label), ['receive', 'relieve', 'deceive', '-', 'Add to dictionary']);
  assert.ok(labels(t).includes('Paste as plain text'));
  log.length = 0; sub[0].click(); sub[4].click();
  assert.deepEqual(log, [['replaceMisspelling', 'receive'], ['addToDictionary', 'recieve']]);
  assert.equal(t.find(i => i.label === 'Redo').enabled, false);
});

test('a misspelling with no suggestions still says so inside Spelling and offers the dictionary; non-editable text never shows spelling', () => {
  const t = buildTemplate({ isEditable: true, misspelledWord: 'zzxq', dictionarySuggestions: [], editFlags: {} }, acts);
  const sp = t[t.length - 1]; assert.equal(sp.label, 'Spelling');
  assert.deepEqual(sp.submenu.map(i => i.type === 'separator' ? '-' : i.label), ['No spelling suggestions', '-', 'Add to dictionary']);
  assert.equal(sp.submenu[0].enabled, false);
  assert.ok(!JSON.stringify(buildTemplate({ isEditable: false, misspelledWord: 'zzxq', selectionText: 'zzxq' }, acts)).includes('Add to dictionary'));
});

test('links, email links, images and media get their own items; no page navigation over them', () => {
  const l = buildTemplate({ linkURL: 'https://example.com/a?b=1', pageURL: 'https://x.test/' }, acts);
  assert.deepEqual(labels(l), ['Open link in new tab', 'Open link in system browser', 'Copy link address']);
  assert.deepEqual(labels(buildTemplate({ linkURL: 'mailto:dana@example.com?subject=hi' }, acts)), ['Copy email address']);
  log.length = 0; click(buildTemplate({ linkURL: 'mailto:dana@example.com?subject=hi' }, acts), 'Copy email address');
  assert.deepEqual(log, [['copyText', 'dana@example.com']]);
  assert.deepEqual(labels(buildTemplate({ linkURL: 'javascript:alert(1)' }, acts)), ['Copy link address']);   // never opened as a tab
  assert.deepEqual(labels(buildTemplate({ mediaType: 'image', srcURL: 'https://x.test/p.png', x: 5, y: 6 }, acts)), ['Open image in new tab', 'Copy image', 'Copy image address', 'Save image as…']);
  assert.deepEqual(labels(buildTemplate({ mediaType: 'image', srcURL: 'data:image/png;base64,AAAA' }, acts)), ['Copy image']);
  assert.deepEqual(labels(buildTemplate({ mediaType: 'video', srcURL: 'https://x.test/v.mp4' }, acts)), ['Copy video address', 'Save video as…']);
  assert.deepEqual(labels(buildTemplate({ mediaType: 'image', srcURL: 'https://x.test/p.png', linkURL: 'https://x.test/' }, acts)).slice(0, 3), ['Open link in new tab', 'Open link in system browser', 'Copy link address']);
});

test('selected text offers Copy and a web search; a password field never offers Cut or Copy', () => {
  const t = buildTemplate({ selectionText: '  how do tabs work in this browser, really?  ' }, acts);
  assert.equal(labels(t)[0], 'Copy'); assert.match(labels(t)[1], /^Search the web for “how do tabs work in this br…”$/);
  log.length = 0; click(t, labels(t)[1]); assert.deepEqual(log, [['search', 'how do tabs work in this browser, really?']]);
  const pw = labels(buildTemplate({ isEditable: true, inputFieldType: 'password', editFlags: { canPaste: true } }, acts));
  assert.ok(!pw.includes('Copy') && !pw.includes('Cut') && !pw.includes('Paste as plain text') && pw.includes('Paste'));
});

test('a plain page area shows navigation, with Forward disabled when there is nothing ahead', () => {
  const t = buildTemplate({ pageURL: 'https://x.test/' }, acts);
  assert.deepEqual(labels(t), ['Back', 'Forward', 'Reload', 'Copy page address', 'Print…', 'Select all']);
  assert.equal(t.find(i => i.label === 'Back').enabled, true); assert.equal(t.find(i => i.label === 'Forward').enabled, false);
  assert.ok(t[t.length - 1].type !== 'separator');
});

test('a long list of suggestions is still one submenu entry', () => {
  const many = Array.from({ length: 20 }, (_, i) => 'word' + i);
  const t = buildTemplate({ isEditable: true, misspelledWord: 'wrod', dictionarySuggestions: many, editFlags: {} }, acts);
  assert.equal(t.filter(i => i.submenu).length, 1); assert.equal(t[t.length - 1].submenu.length, 14);   // 12 suggestions, a divider, Add to dictionary
  assert.equal(labels(t).filter(l => /^word/.test(l)).length, 0);   // none leak into the top level
});

test('a link can be opened in the default browser, and only web links get that item', () => {
  const t = buildTemplate({ linkURL: 'https://example.com/a' }, acts);
  log.length = 0; click(t, 'Open link in system browser');
  assert.deepEqual(log, [['openExternal', 'https://example.com/a']]);
  assert.ok(!labels(buildTemplate({ linkURL: 'ftp://example.com/a' }, acts)).includes('Open link in system browser'));
  assert.ok(!labels(buildTemplate({ linkURL: 'mailto:a@b.test' }, acts)).includes('Open link in system browser'));
});

test('text boxes offer saved logins only when the page can supply them', () => {
  assert.ok(!labels(buildTemplate({ isEditable: true, editFlags: {} }, acts)).includes('Use a saved login…'));
  const t = buildTemplate({ isEditable: true, editFlags: {} }, new Proxy({ suggestLogins: () => log.push(['suggest']) }, { get: (o, k) => k in o ? o[k] : (...x) => log.push([k, ...x]) }));
  assert.equal(t[0].label, 'Use a saved login…');
  log.length = 0; t[0].click(); assert.deepEqual(log, [['suggest']]);
});

test('synonyms are offered for a word, replacing it in a text box and copying it elsewhere', () => {
  const run = (p) => { log.length = 0; const t = buildTemplate(p, new Proxy({ suggestLogins: null }, { get: (o, k) => k in o ? o[k] : (...x) => log.push([k, ...x]) })); return t.find(i => /^Synonyms/.test(i.label || '')); };
  const edit = run({ isEditable: true, editFlags: { canCut: true }, selectionText: 'quick', synonyms: ['fast', 'rapid'], synonymWord: 'quick' });
  assert.match(edit.label, /Synonyms for “quick”$/); edit.submenu[1].click(); assert.deepEqual(log, [['insertText', 'rapid']]);
  const miss = run({ isEditable: true, editFlags: {}, misspelledWord: 'quikc', dictionarySuggestions: [], synonyms: ['fast'], synonymWord: 'quikc' });
  miss.submenu[0].click(); assert.deepEqual(log, [['replaceMisspelling', 'fast']]);
  const page = run({ selectionText: 'quick', synonyms: ['fast'], synonymWord: 'quick' });
  assert.match(page.label, /click to copy/); page.submenu[0].click(); assert.deepEqual(log, [['copyText', 'fast']]);
  assert.equal(run({ selectionText: 'quick' }), undefined);
});

test('Define is offered for a single word, runs the lookup only when clicked, and sits before Synonyms', () => {
  const run = p => buildTemplate(p, new Proxy({ suggestLogins: null }, { get: (o, k) => k in o ? o[k] : (...x) => log.push([k, ...x]) }));
  const t = run({ selectionText: 'quick', defineWord: 'quick', synonyms: ['fast'], synonymWord: 'quick' });
  assert.deepEqual(labels(t).slice(0, 3), ['Define “quick”', 'Synonyms for “quick” (click to copy)', 'Copy']);
  log.length = 0; click(t, 'Define “quick”'); assert.deepEqual(log, [['define', 'quick']]);
  const noSyn = run({ selectionText: 'quick', defineWord: 'quick' });   // a divider still separates it from Copy
  assert.deepEqual(noSyn.map(i => i.type === 'separator' ? '-' : i.label).slice(0, 3), ['Define “quick”', '-', 'Copy']);
  // A misspelled word is never defined: the app passes defineWord only for a word the spell checker accepts, so a flagged word gets Spelling and Synonyms only.
  const edit = run({ isEditable: true, misspelledWord: 'quikc', dictionarySuggestions: ['quick'], synonyms: ['fast'], synonymWord: 'quikc', editFlags: {} });
  assert.equal(labels(edit)[labels(edit).length - 1], 'Spelling'); assert.equal(labels(edit)[0], 'Synonyms for “quikc”');
  assert.ok(!labels(edit).some(l => /^Define/.test(l)));
  assert.ok(!labels(run({ selectionText: 'quick' })).some(l => /^Define/.test(l)));        // not offered unless the app says the word may be looked up
  assert.match(labels(run({ selectionText: 'x', defineWord: 'supercalifragilisticexpialidocious' }))[0], /^Define “.{1,24}”$/);
});

test('every icon the menu names is drawn, and has a PNG for a light and a dark menu in both sizes', () => {
  const fs = require('fs'), path = require('path');
  const { ICONS } = require('../src/menuicons');
  const named = new Set();
  const walk = items => items.forEach(i => { if (i.icon) named.add(i.icon); if (i.submenu) walk(i.submenu); });
  const flags = { canUndo: true, canRedo: true, canCut: true, canCopy: true, canPaste: true, canSelectAll: true };
  const many = new Proxy({ canGoBack: true, canGoForward: true, suggestLogins: () => {}, openExternal: () => {} }, { get: (o, k) => k in o ? o[k] : () => {} });
  for (const p of [
    { isEditable: true, misspelledWord: 'x', dictionarySuggestions: ['y'], synonyms: ['z'], editFlags: flags },
    { isEditable: true, selectionText: 'word', defineWord: 'word', synonyms: ['z'], editFlags: flags },
    { linkURL: 'https://a.test/', pageURL: 'https://a.test/' }, { linkURL: 'mailto:a@b.test' },
    { mediaType: 'image', srcURL: 'https://a.test/p.png' }, { mediaType: 'video', srcURL: 'https://a.test/v.mp4' },
    { selectionText: 'some words' }, { pageURL: 'https://a.test/' }, { isEditable: true, editFlags: flags }]) walk(buildTemplate(p, many));
  walk(buildMainMenu({ hasPage: true, canSuggest: true, hasView: true }, many));
  assert.ok(named.size >= 18, [...named].join());
  for (const n of named) {
    assert.ok(ICONS[n], n + ' is drawn in menuicons.js');
    for (const set of ['light', 'dark']) for (const f of [n + '.png', n + '@2x.png']) assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'menu-icons', set, f)), `${set}/${f}`);
  }
  for (const n of Object.keys(ICONS)) assert.ok(named.has(n), n + ' is drawn but never used');
});

test('the three-dot menu: every item has a flat icon, and items are disabled where they cannot work', () => {
  const log = [], a = new Proxy({}, { get: (o, k) => () => log.push(k) });
  const on = buildMainMenu({ hasPage: true, canSuggest: true, hasView: true }, a), items = on.filter(i => i.type !== 'separator');
  assert.deepEqual(items.map(i => i.label), ['Settings', 'Use a saved login…', 'Open in system browser', 'Save this site\'s files', 'Record and save while I use the page', 'Record site traffic…', 'Site scripts…', 'Exit']);
  assert.ok(items.every(i => i.icon && ICONS[i.icon]), 'each item names a drawn icon');
  const off = buildMainMenu({ hasPage: false, canSuggest: true, hasView: false }, a).filter(i => i.type !== 'separator');
  assert.deepEqual(off.map(i => i.enabled === false), [false, true, true, true, true, true, false, false]);
  items.forEach(i => i.click()); assert.deepEqual(log, ['settings', 'suggestLogin', 'external', 'saveSite', 'saveLive', 'traffic', 'scripts', 'exit']);
});
