'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), { EventEmitter } = require('events');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
test('v62: Clear highlight is the first item of the Highlight submenu', () => {
  const m = src('main.js'), h = m.slice(m.indexOf('function highlightMenu'), m.indexOf('function accountMenu'));
  const ret = h.slice(h.indexOf('return ['));
  assert.ok(ret.indexOf('Clear highlight') < ret.indexOf('Alarm.PALETTE') && ret.indexOf('Clear highlight') < ret.indexOf('Other colour'));
  assert.match(ret, /Clear highlight[^\n]*\n\s*\{ type: 'separator' \}/);
});
function fake(name) { const it = new EventEmitter(); Object.assign(it, { getFilename: () => name, getURL: () => 'https://x.test/a', getTotalBytes: () => 3, getReceivedBytes: () => 3, setSavePath() {}, isPaused: () => false, canResume: () => false }); return it; }
test('v62: a download that clashes keeps the wanted name and offers it once finished; a swap clears it', async () => {
  const { DownloadManager } = require('../src/downloads'); const { Store } = require('../src/store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb62-')), store = new Store(path.join(dir, 's.json')), dl = path.join(dir, 'dl'); fs.mkdirSync(dl);
  fs.writeFileSync(path.join(dl, 'a.txt'), 'old');
  const m = new DownloadManager({ store, dir: dl, shell: {} });
  const it = fake('a.txt'), rec = m.add(it);
  assert.equal(rec.name, 'a (1).txt'); assert.equal(rec.wanted, 'a.txt');
  assert.equal(m.payload().items[0].wanted, '');   // not offered while it is still downloading
  fs.writeFileSync(rec.path, 'new'); it.emit('done', {}, 'completed');
  assert.equal(m.payload().items[0].wanted, 'a.txt');
  const r = m.swapNames(rec.id, 'a.txt');
  assert.equal(r.name, 'a.txt'); assert.equal(r.other, 'a (1).txt');
  assert.equal(fs.readFileSync(path.join(dl, 'a.txt'), 'utf8'), 'new'); assert.equal(fs.readFileSync(path.join(dl, 'a (1).txt'), 'utf8'), 'old');
  assert.equal(m.payload().items[0].wanted, '');
  const it2 = fake('fresh.txt'), r2 = m.add(it2); assert.equal(r2.wanted, undefined);   // no clash: nothing is offered
  const saved = JSON.stringify(store.data.downloads); assert.ok(!saved.includes('"wanted"'));   // never saved
});
test('v62: the downloads panel registers the clash once, with the existing Rename existing? button', () => {
  const u = src('ui/downloads.js');
  assert.match(u, /function noteDownloadClashes\(\)/); assert.match(u, /clashSeen\.has\(d\.id\)/); assert.match(u, /sb\.on\('downloads', p => \{ P = p; noteDownloadClashes\(\); render\(\); \}\)/);
  assert.match(u, /conflicts\.has\(d\.id\) \? el\('button', \{ type: 'button', class: 'swap'/);
});
