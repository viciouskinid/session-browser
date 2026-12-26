'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { EventEmitter } = require('node:events');
const { DownloadManager } = require('../src/downloads'), Alarm = require('../src/ui/alarm');
function setup(auto = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb81-')), trashed = [], saved = new Map();
  const store = { data: { ui: { autoRenameExisting: auto }, downloads: [] }, upsertDownload: r => saved.set(r.id, r), removeDownload: id => saved.delete(id), noteMaxSpeed: () => false };
  const m = new DownloadManager({ store, dir, shell: { trashItem: async p => { trashed.push(p); fs.unlinkSync(p); } } });
  const download = (name, content) => new Promise(done => {
    const it = new EventEmitter(); let at;
    Object.assign(it, { getFilename: () => name, getURL: () => 'http://a.test/' + name, getTotalBytes: () => content.length, getReceivedBytes: () => content.length, setSavePath: p => { at = p; }, isPaused: () => false, canResume: () => false, cancel() {} });
    m.once('done', done); m.add(it, null); fs.writeFileSync(at, content); it.emit('done', {}, 'completed');
  });
  return { dir, m, trashed, saved, download };
}
const names = d => fs.readdirSync(d).sort();

test('an identical download is not kept twice: the new entry stands for the existing file', async () => {
  for (const auto of [false, true]) {
    const { dir, m, saved, download } = setup(auto);
    const a = await download('a.txt', 'hello'), b = await download('a.txt', 'hello');
    assert.deepStrictEqual(names(dir), ['a.txt']); assert.strictEqual(b.path, a.path); assert.ok(b.already); assert.notStrictEqual(a.id, b.id);
    assert.strictEqual(m.items.size, 2); assert.ok(saved.get(b.id).already); assert.ok(!m.payload().items.some(x => x.wanted || x.autoSwap));
  }
});
test('a file under another name counts, and one never listed counts too', async () => {
  const { dir, download } = setup();
  fs.writeFileSync(path.join(dir, 'kept.bin'), 'same');
  const r = await download('new.bin', 'same');
  assert.strictEqual(r.name, 'kept.bin'); assert.deepStrictEqual(names(dir), ['kept.bin']);
});
test('same size but different contents is kept', async () => {
  const { dir, download } = setup();
  await download('a.txt', 'hello'); const r = await download('a.txt', 'jello');
  assert.strictEqual(r.name, 'a (1).txt'); assert.ok(!r.already); assert.deepStrictEqual(names(dir), ['a (1).txt', 'a.txt']);
});
test('renaming moves every entry of the file, and it is only deleted with the last one', async () => {
  const { dir, m, trashed, download } = setup();
  const a = await download('a.txt', 'hello'), b = await download('b.txt', 'hello');
  m.rename(b.id, 'c.txt');
  assert.deepStrictEqual([m.items.get(a.id).name, m.items.get(b.id).name], ['c.txt', 'c.txt']);
  assert.strictEqual(m.shared(a.id).length, 1);
  await m.deleteFile(a.id); assert.strictEqual(trashed.length, 0); assert.deepStrictEqual(names(dir), ['c.txt']);
  await m.deleteFile(b.id); assert.strictEqual(trashed.length, 1); assert.deepStrictEqual(names(dir), []);
});
test('the highlight panel columns, and their colours are not repeated under recent', () => {
  assert.deepStrictEqual(Alarm.COLUMNS.map(c => [c[0], c[1].length]), [['Standard', 8], ['Pastel', 8], ['More', 14], ['Neon', 14]]);
  const all = Alarm.COLUMNS.flatMap(c => c[1].map(x => x[1]));
  assert.strictEqual(new Set(all).size, all.length);
  assert.deepStrictEqual(Alarm.cleanColors(['#F4A9A8', '#284a8a', '#123456']), ['#123456']);
});
