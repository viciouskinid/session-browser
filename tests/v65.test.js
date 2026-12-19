'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), { EventEmitter } = require('events');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const { DownloadManager } = require('../src/downloads');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb65-'));
const mk = (dir, auto) => new DownloadManager({ store: { data: { ui: { autoRenameExisting: auto }, downloads: [] }, upsertDownload() {} }, dir, shell: {} });
function fakeItem(name, body) {
  const it = new EventEmitter(); let sp = '';
  Object.assign(it, { getFilename: () => name, getURL: () => 'http://x.test/f', getTotalBytes: () => body.length, getReceivedBytes: () => body.length, isPaused: () => false, canResume: () => false, setSavePath: p => { sp = p; } });
  it.finish = () => { fs.writeFileSync(sp, body); it.emit('done', {}, 'completed'); };
  return it;
}
test('v65: off (default), a clashing download keeps the numbered name and offers its wanted name', () => {
  const d = tmp(), m = mk(d, false); fs.writeFileSync(path.join(d, 'a.txt'), 'old');
  const it = fakeItem('a.txt', 'new'); const r = m.add(it); it.finish();
  assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'old'); assert.equal(r.name, 'a (1).txt');
  const p = m.payload().items.find(i => i.id === r.id); assert.equal(p.wanted, 'a.txt'); assert.equal(p.autoSwap, '');
});
test('v65: on, a clashing download takes the plain name at once, and Revert puts both back', () => {
  const d = tmp(), m = mk(d, true); fs.writeFileSync(path.join(d, 'a.txt'), 'old');
  const it = fakeItem('a.txt', 'new'); const r = m.add(it); it.finish();
  assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'new'); assert.equal(fs.readFileSync(path.join(d, 'a (1).txt'), 'utf8'), 'old');
  const p = m.payload().items.find(i => i.id === r.id); assert.equal(p.name, 'a.txt'); assert.equal(p.wanted, ''); assert.equal(p.autoSwap, 'a (1).txt');
  const out = m.revertNames(r.id); assert.equal(out.name, 'a (1).txt');
  assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'old'); assert.equal(fs.readFileSync(path.join(d, 'a (1).txt'), 'utf8'), 'new');
  assert.equal(m.payload().items.find(i => i.id === r.id).autoSwap, ''); assert.throws(() => m.revertNames(r.id), /nothing to revert/);
});
test('v65: on, a manual rename to a taken name swaps, and Revert restores the earlier names', () => {
  const d = tmp(), m = mk(d, true); fs.writeFileSync(path.join(d, 'b.txt'), 'other');
  const it = fakeItem('c.txt', 'mine'); const r = m.add(it); it.finish();
  const out = m.renameDetailed(r.id, 'b.txt');
  assert.equal(out.auto, true); assert.equal(out.conflict, false); assert.equal(out.revertTo, 'c.txt');
  assert.equal(fs.readFileSync(path.join(d, 'b.txt'), 'utf8'), 'mine'); assert.equal(fs.readFileSync(path.join(d, 'c.txt'), 'utf8'), 'other');
  m.revertNames(r.id);
  assert.equal(fs.readFileSync(path.join(d, 'c.txt'), 'utf8'), 'mine'); assert.equal(fs.readFileSync(path.join(d, 'b.txt'), 'utf8'), 'other');
});
test('v65: off, a manual rename that clashes still saves as name (1) with conflict true', () => {
  const d = tmp(), m = mk(d, false); fs.writeFileSync(path.join(d, 'b.txt'), 'other');
  const it = fakeItem('c.txt', 'mine'); const r = m.add(it); it.finish();
  const out = m.renameDetailed(r.id, 'b.txt'); assert.equal(out.conflict, true); assert.equal(out.name, 'b (1).txt'); assert.equal(fs.readFileSync(path.join(d, 'b.txt'), 'utf8'), 'other');
});
test('v65: the plain name of a download still arriving is never swapped away', () => {
  const d = tmp(), m = mk(d, true); fs.writeFileSync(path.join(d, 'a.txt'), 'old');
  const first = fakeItem('a.txt', 'one'); const r1 = m.add(first);   // saved as a (1).txt, still arriving
  const second = fakeItem('a.txt', 'two'); const r2 = m.add(second);  // a (2).txt
  second.finish();
  assert.ok(!r2.autoFail); assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'two');
  first.finish(); assert.ok(fs.existsSync(path.join(d, 'a.txt')) && r1.state === 'completed');
});
test('v65: setting, store whitelist, channel, settings index entry and UI wiring', () => {
  assert.match(read('src/store.js'), /typeof patch\.autoRenameExisting === 'boolean'/);
  assert.match(read('src/preload.js'), /'dl:revertnames'/); assert.match(read('src/main.js'), /handle\('dl:revertnames'.*dl\)/);
  assert.match(read('src/ui/settings.js'), /'data-sid': 'autoRename' \}, 'autoRenameExisting'/); assert.match(read('src/ui/settingsindex.js'), /id: 'autoRename', cat: 'general'/);
  const u = read('src/ui/downloads.js'); assert.match(u, /'Renamed existing'/); assert.match(u, /'Revert'/); assert.match(u, /dl:revertnames/);
});
