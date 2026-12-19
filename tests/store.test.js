'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store, normalizeUrl, persistedUrl } = require('../src/store');

test('normalizeUrl', () => {
  assert.equal(normalizeUrl('mail.google.com', { strict: true }), 'https://mail.google.com/');
  assert.equal(normalizeUrl('localhost:3000'), 'http://localhost:3000/');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(normalizeUrl('file:///etc/passwd'), null);
  assert.equal(normalizeUrl('hello world', { strict: true }), null);
  assert.match(normalizeUrl('hello world'), /^https:\/\/duckduckgo\.com\/\?q=hello%20world$/);
});
test('persistedUrl drops query and fragment', () => {
  assert.equal(persistedUrl('https://a.com/x/y?token=1#frag'), 'https://a.com/x/y');
  assert.equal(persistedUrl('data:text/html,hi'), null);
});

test('accounts panel preference is remembered', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-store-')), 'm.json');
  const a = new Store(f);
  assert.notEqual(a.data.ui.sidebarOpen, false);          // open by default
  a.setSidebar(false);
  assert.equal(new Store(f).data.ui.sidebarOpen, false);
});

test('moveWorkspace reorders tabs and persists the order', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-')), 'm.json');
  const st = new Store(file);
  const [a, b, c] = ['a.example', 'b.example', 'c.example'].map(h => st.addWorkspace(h, 'https://' + h));
  assert.ok(st.moveWorkspace(c.id, 0));
  assert.deepEqual(st.workspaces.map(w => w.id), [c.id, a.id, b.id]);
  assert.ok(st.moveWorkspace(c.id, 2));
  assert.deepEqual(st.workspaces.map(w => w.id), [a.id, b.id, c.id]);
  assert.equal(st.moveWorkspace(a.id, 0), null);                       // no-op
  assert.deepEqual(new Store(file).workspaces.map(w => w.id), [a.id, b.id, c.id]);   // survives a restart
});

test('recent pages are kept per account, de-duplicated, capped, removable and switchable off', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-hist-')), 'm.json');
  const st = new Store(file), w = st.addWorkspace('a', 'https://a.example');
  const a = st.addSession(w.id), b = st.addSession(w.id);
  st.touchHistory(a.id, 'https://a.example/x', 'X page'); st.touchHistory(b.id, 'https://a.example/x', 'X page');
  st.touchHistory(a.id, 'https://a.example/y', 'Y'); st.touchHistory(a.id, 'https://a.example/x', 'X page renamed');
  assert.deepEqual(st.data.history.map(h => [h.sessionId === a.id ? 'a' : 'b', h.url, h.title]), [['a', 'https://a.example/x', 'X page renamed'], ['a', 'https://a.example/y', 'Y'], ['b', 'https://a.example/x', 'X page']]);
  assert.equal(st.touchHistory(a.id, 'javascript:alert(1)', 't'), null);
  assert.equal(new Store(file).data.history.length, 3);                       // survives a restart
  st.removeSession(b.id); assert.equal(st.data.history.filter(h => h.sessionId === b.id).length, 0);
  st.setSettings({ saveHistory: false }); assert.equal(st.touchHistory(a.id, 'https://a.example/z', 'Z'), null);
  st.setSettings({ saveHistory: true }); for (let i = 0; i < 1020; i++) st.touchHistory(a.id, 'https://a.example/p' + i, 'P');
  assert.equal(st.data.history.length, 1000);
  st.clearHistory(); assert.equal(st.data.history.length, 0);
});

test('Windows Hello requirement cannot be switched by an ordinary settings save', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const st = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-hello-')), 'm.json'));
  st.setSettings({ requireHello: true, helloMinutes: 15 });
  assert.notEqual(st.data.ui.requireHello, true); assert.equal(st.data.ui.helloMinutes, 15);
  st.setSettings({ helloMinutes: 7 }); assert.equal(st.data.ui.helloMinutes, 15);   // only the offered choices
  st.setHello(true); assert.equal(st.data.ui.requireHello, true); st.setHello(false); assert.equal(st.data.ui.requireHello, false);
});

test('appearance settings are validated before they are stored', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const st = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-set-')), 'm.json'));
  st.setSettings({ theme: 'nord', accent: '#AABBCC', density: 'compact', radius: 'rounded', fontScale: 'large', motion: 'reduced', recentThemes: ['nord', 'bad id!', 'dark'] });
  const ui = st.data.ui;
  assert.deepEqual([ui.theme, ui.accent, ui.density, ui.radius, ui.fontScale, ui.motion], ['nord', '#aabbcc', 'compact', 'rounded', 'large', 'reduced']);
  assert.deepEqual(ui.recentThemes, ['nord', 'dark']);
  st.setSettings({ theme: 'x; y', accent: 'red', density: 'huge', radius: '99px', fontScale: 3, motion: 'sometimes', customThemes: [{ id: 'custom-abc', name: 'A', mode: 'dark', bg: '#000000', panel: '#111111', ink: '#ffffff', accent: '#ff0000' }, { id: 'bad' }] });
  assert.deepEqual([ui.theme, ui.accent, ui.density, ui.radius, ui.fontScale, ui.motion], ['nord', '#aabbcc', 'compact', 'rounded', 'large', 'reduced']);   // bad values ignored
  assert.equal(ui.customThemes.length, 1);
  st.setSettings({ accent: null }); assert.equal(ui.accent, null);
  const abs = path.join(os.tmpdir(), 'dl');
  st.setSettings({ downloadDir: abs }); assert.equal(ui.downloadDir, abs);
  st.setSettings({ downloadDir: 'relative/dir' }); assert.equal(ui.downloadDir, abs);   // only absolute paths
  st.setSettings({ downloadDir: null }); assert.equal(ui.downloadDir, null);               // back to the default folder
});

test('moveSessionTo reorders accounts by drag and drop and persists', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ms-')), 'm.json');
  const st = new Store(file), w = st.addWorkspace('a', 'https://a.example');
  const ids = ['x', 'y', 'z'].map(n => { const s = st.addSession(w.id); st.updateSession(s.id, { status: 'assigned', label: n }); return s.id; });
  const order = () => st.sessionsOf(w.id).filter(x => x.status === 'assigned').map(x => x.label);
  assert.ok(st.moveSessionTo(ids[2], 0)); assert.deepEqual(order(), ['z', 'x', 'y']);
  assert.ok(st.moveSessionTo(ids[2], 2)); assert.deepEqual(order(), ['x', 'y', 'z']);
  assert.equal(st.moveSessionTo(ids[0], 0), null);
  assert.equal(st.addGoogle('G').provider, 'google'); assert.equal(st.addGoogle('F', null, 'facebook').provider, 'facebook');
});

test('typed words go to the chosen search engine, and a custom engine is validated', () => {
  const E = require('../src/ui/engines.js');
  assert.equal(normalizeUrl('two words', { searchUrl: E.byId('google').url }), 'https://www.google.com/search?q=two%20words');
  assert.equal(normalizeUrl('a&b=c', { searchUrl: 'https://x.example/s?q=%s&hl=en' }), 'https://x.example/s?q=a%26b%3Dc&hl=en');
  assert.equal(normalizeUrl('mail.google.com', { searchUrl: E.byId('bing').url }), 'https://mail.google.com/');   // an address is still an address
  for (const bad of ['', 'https://x.example/', 'ftp://x.example/?q=%s', 'javascript:%s', 'https://u:p@x.example/?q=%s', 'not a url %s'])
    assert.equal(E.checkTemplate(bad).ok, false, bad);
  assert.equal(E.template({ searchEngine: 'custom', searchCustom: 'https://x.example/?q=%s' }), 'https://x.example/?q=%s');
  assert.equal(E.template({ searchEngine: 'custom', searchCustom: 'oops' }), E.byId(E.DEFAULT_ID).url);        // a bad custom value falls back
  assert.equal(E.template({ searchEngine: 'nope' }), E.byId(E.DEFAULT_ID).url);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-eng-')), st = new Store(path.join(dir, 'm.json'));
  st.setSettings({ searchEngine: 'brave' }); assert.equal(st.data.ui.searchEngine, 'brave');
  st.setSettings({ searchEngine: 'evil' }); assert.equal(st.data.ui.searchEngine, 'brave');                   // unknown ids are ignored
  st.setSettings({ searchCustom: 'javascript:%s' }); assert.equal(st.data.ui.searchCustom, undefined);
  st.setSettings({ searchEngine: 'custom', searchCustom: 'https://x.example/?q=%s' }); assert.equal(E.template(st.data.ui), 'https://x.example/?q=%s');
});

test('the peak download speed is a record: it only goes up, survives a restart, and can only be cleared', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-max-')), file = path.join(dir, 'm.json'), st = new Store(file);
  assert.equal(st.noteMaxSpeed(1000, 'a.zip', 5), true);
  assert.equal(st.noteMaxSpeed(900, 'b.zip', 6), false);
  assert.equal(st.noteMaxSpeed(NaN, 'c.zip', 7), false);
  assert.equal(st.noteMaxSpeed(2500.4, 'd.zip', 8), true);
  assert.deepEqual(new Store(file).data.ui.maxDownloadSpeed, { bps: 2500, at: 8, name: 'd.zip' });
  st.setSettings({ maxDownloadSpeed: 99999999 });                                                              // cannot be set from settings
  assert.equal(st.data.ui.maxDownloadSpeed.bps, 2500);
  st.setSettings({ maxDownloadSpeed: null }); assert.equal(st.data.ui.maxDownloadSpeed, undefined);
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ui: { maxDownloadSpeed: { bps: 'fast' } } }));
  assert.equal(new Store(file).data.ui.maxDownloadSpeed, undefined);                                            // a damaged record is dropped
});

test('history keeps visits from tabs without an account; removing an account still removes its pages', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-hist-')), st = new Store(path.join(dir, 'm.json'));
  const ws = st.addWorkspace('Site', 'https://a.example/'), acct = st.addSession(ws.id), waiting = st.addSession(ws.id);
  st.assign(acct.id, 'Me');
  st.touchHistory(acct.id, 'https://a.example/mine', 'Mine');
  st.touchHistory(waiting.id, 'https://other.example/seen', 'Seen');           // a tab with no account, on another site
  assert.equal(st.data.history.length, 2);
  st.removeSession(waiting.id);
  assert.deepEqual(st.data.history.map(h => h.url).sort(), ['https://a.example/mine', 'https://other.example/seen']);   // kept, detached
  assert.equal(st.data.history.find(h => h.url.endsWith('/seen')).sessionId, null);
  st.removeWorkspace(ws.id);
  assert.deepEqual(st.data.history.map(h => h.url), ['https://other.example/seen']);                                    // the account's pages went with it
});

test('the spelling language is a saved setting and only accepts a language code', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-spell-')), st = new Store(path.join(dir, 'm.json'));
  assert.equal(st.data.ui.spellLanguage, undefined);                       // unset: the app uses Australian English
  st.setSettings({ spellLanguage: 'en-GB' }); assert.equal(st.data.ui.spellLanguage, 'en-GB');
  for (const bad of ['', 'English', 'en_AU', '../x', 'en-AU; drop', 42]) { st.setSettings({ spellLanguage: bad }); assert.equal(st.data.ui.spellLanguage, 'en-GB', String(bad)); }
});

test('the dictionary is a saved setting and only accepts one of the four known sources', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-syn-')), file = path.join(dir, 'm.json'), st = new Store(file);
  assert.equal(st.data.ui.dictionarySource, undefined);                       // unset: the app uses Datamuse
  for (const ok of ['freedict', 'wiktionary', 'offline', 'datamuse']) { st.setSettings({ dictionarySource: ok }); assert.equal(st.data.ui.dictionarySource, ok); }
  for (const bad of ['', 'google', 'OFFLINE', '../x', 42, null]) { st.setSettings({ dictionarySource: bad }); assert.equal(st.data.ui.dictionarySource, 'datamuse', String(bad)); }
  st.setSettings({ dictionarySource: 'offline' });
  assert.equal(new Store(file).data.ui.dictionarySource, 'offline');          // survives a restart
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')); raw.ui.dictionarySource = 'bogus'; fs.writeFileSync(file, JSON.stringify(raw));
  assert.equal(new Store(file).data.ui.dictionarySource, undefined);          // a damaged file falls back to the default
  raw.ui = { synonymSource: 'wiktionary' }; fs.writeFileSync(file, JSON.stringify(raw));
  const old = new Store(file).data.ui; assert.equal(old.dictionarySource, 'wiktionary'); assert.equal(old.synonymSource, undefined);   // the setting's name in v27
});

test('notes: the old single note becomes the first note, and a list can be added to, edited, reordered, deleted and restored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-notes-')), file = path.join(dir, 'm.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, workspaces: [{ id: 'w', label: 'W', startUrl: 'https://a.example/', lastSessionId: 's1', sortOrder: 1 }],
    sessions: [{ id: 's1', workspaceId: 'w', status: 'assigned', label: 'Old', partition: 'p1', createdAt: 5, note: 'Renew in March' }, { id: 's2', workspaceId: 'w', status: 'assigned', label: 'None', partition: 'p2', createdAt: 6 }],
    googleAccounts: [], downloads: [], history: [], ui: {} }));
  const st = new Store(file);
  assert.deepEqual(st.notesOf('s1').map(n => n.text), ['Renew in March']);          // kept
  assert.equal(st.notesOf('s1')[0].at, 5); assert.deepEqual(st.notesOf('s2'), []);
  st.addNote('s1', '  Second  '); st.addNote('s1', 'Third\n\n\n\nline');
  assert.deepEqual(st.notesOf('s1').map(n => n.text), ['Third\n\nline', 'Second', 'Renew in March']);   // newest first (v57)
  assert.throws(() => st.addNote('s1', '   '), /Type a note/); assert.throws(() => st.addNote('nope', 'x'), /no longer exists/);
  const [a, b, c] = st.notesOf('s1');
  st.editNote('s1', b.id, 'Second (edited)'); assert.equal(st.notesOf('s1')[1].text, 'Second (edited)');
  assert.throws(() => st.editNote('s1', b.id, ''), /cannot be empty/);
  st.reorderNotes('s1', [c.id, a.id, b.id]); assert.deepEqual(st.notesOf('s1').map(n => n.id), [c.id, a.id, b.id]);
  for (const bad of [[a.id, b.id], [a.id, a.id, b.id], [a.id, b.id, 'x'], 'no']) assert.throws(() => st.reorderNotes('s1', bad), /changed/);
  const gone = st.removeNote('s1', a.id); assert.equal(gone.index, 1); assert.deepEqual(st.notesOf('s1').map(n => n.id), [c.id, b.id]);
  st.restoreNote('s1', gone.note, gone.index); assert.deepEqual(st.notesOf('s1').map(n => n.id), [c.id, a.id, b.id]);
  assert.throws(() => st.restoreNote('s1', gone.note, 0), /cannot be restored/);     // not twice
  const again = new Store(file);                                                      // saved, and the migration does not repeat
  assert.deepEqual(again.notesOf('s1').map(n => n.text), ['Renew in March', 'Third\n\nline', 'Second (edited)']);
  for (let i = 0; i < 250; i++) try { st.addNote('s2', 'n' + i); } catch { break; }
  assert.equal(st.notesOf('s2').length, 200);
  assert.equal(st.addSession('w').notes.length, 0);
});

test('the same-site new window choice is a saved setting with three values only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ss-')), st = new Store(path.join(dir, 'm.json'));
  assert.equal(st.data.ui.sameSiteOpen, undefined);                          // unset: ask
  for (const v of ['here', 'tab', 'ask']) { st.setSettings({ sameSiteOpen: v }); assert.equal(st.data.ui.sameSiteOpen, v); }
  for (const bad of ['', 'window', 'HERE', 5, null]) { st.setSettings({ sameSiteOpen: bad }); assert.equal(st.data.ui.sameSiteOpen, 'ask', String(bad)); }
});

test('a note link is kept only for the account\'s own website, and survives edit, undo and reload', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-nl-')), 'm.json');
  const st = new Store(file);
  const ws = st.addWorkspace('Shop', 'https://www.shop.example/home');
  const s = st.addSession(ws.id); st.assign(s.id, 'Work');
  const n = st.addNote(s.id, 'billing page');
  assert.equal(st.notesOf(s.id)[0].link, undefined);
  assert.equal(st.setNoteLink(s.id, n.id, 'https://shop.example/billing?x=1').link, 'https://shop.example/billing?x=1');
  assert.equal(st.setNoteLink(s.id, n.id, '/orders').link, 'https://www.shop.example/orders');          // a path means this website
  assert.equal(st.setNoteLink(s.id, n.id, 'https://pay.shop.example/a').link, 'https://pay.shop.example/a'); // another host of the same site
  assert.throws(() => st.setNoteLink(s.id, n.id, 'https://evil.example/shop.example'), /must be on shop\.example/);
  assert.throws(() => st.setNoteLink(s.id, n.id, 'javascript:alert(1)'), /web address/);
  assert.throws(() => st.setNoteLink(s.id, n.id, 'not a link'), /web address/);
  assert.equal(st.notesOf(s.id)[0].link, 'https://pay.shop.example/a');                                    // a refused link changes nothing
  st.editNote(s.id, n.id, 'renamed');
  assert.equal(st.notesOf(s.id)[0].link, 'https://pay.shop.example/a');
  const gone = st.removeNote(s.id, n.id); st.restoreNote(s.id, gone.note, gone.index);
  assert.equal(st.notesOf(s.id)[0].link, 'https://pay.shop.example/a');
  assert.equal(new Store(file).notesOf(s.id)[0].link, 'https://pay.shop.example/a');
  assert.equal(st.setNoteLink(s.id, n.id, '').link, undefined);                                            // empty removes it
  assert.equal(new Store(file).notesOf(s.id)[0].link, undefined);
});

test('closing a website keeps its accounts; the site comes back with them, and a site with no account is simply removed', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-close-')), 'm.json');
  const st = new Store(file);
  const a = st.addWorkspace('Shop', 'https://shop.example/'), b = st.addWorkspace('Blank', 'about:blank');
  const acct = st.addSession(a.id); st.assign(acct.id, 'Work'); const wait = st.addSession(a.id);
  const dropped = st.closeWorkspace(a.id);
  assert.deepEqual(dropped.map(x => x.id), [wait.id]);                       // only the empty Unassigned session goes
  assert.deepEqual(st.workspaces.map(w => w.id), [b.id]);                    // hidden from the tab strip
  assert.equal(st.session(acct.id).label, 'Work');                           // the account is still saved
  assert.equal(new Store(file).findClosed('https://www.shop.example/other').id, a.id);
  assert.equal(st.findClosed('https://other.example/'), null);
  st.reopenWorkspace(a.id);
  assert.deepEqual(st.workspaces.map(w => w.id), [b.id, a.id]);
  assert.equal(st.sessionsOf(a.id).filter(x => x.status === 'assigned').length, 1);
  assert.equal(st.closeWorkspace(b.id).length, 0);                           // no account: removed outright
  assert.equal(st.workspace(b.id), null);
});

test('custom dictionary words are cleaned, de-duplicated and sorted', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const st = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-dict-')), 'm.json'));
  st.setSettings({ customWords: ['zebra', 'Apple', 'apple', 'two words', '', ' pear '] });
  assert.deepEqual(st.data.ui.customWords, ['Apple', 'pear', 'zebra']);
  st.setSettings({ customWords: [] });
  assert.deepEqual(st.data.ui.customWords, []);
});

test('panel widths are clamped and kept', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Store } = require('../src/store');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-w-')), 'm.json');
  const st = new Store(file);
  st.setSettings({ sidebarWidth: 9999, panelWidth: 10, notesAllWidth: 500.4, bogus: 1 });
  assert.equal(st.data.ui.sidebarWidth, 460); assert.equal(st.data.ui.panelWidth, 260); assert.equal(st.data.ui.notesAllWidth, 500);
  st.setSettings({ sidebarWidth: 'wide' }); assert.equal(st.data.ui.sidebarWidth, 460);
  assert.equal(new Store(file).data.ui.panelWidth, 260);
});
