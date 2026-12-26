'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { DownloadManager } = require('../src/downloads'), { zipFolder } = require('../src/zipwrite');
function setup(auto) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb82-'));
  const store = { data: { ui: { autoRenameExisting: auto }, downloads: [] }, upsertDownload() {}, removeDownload() {} };
  const m = new DownloadManager({ store, dir, shell: { trashItem: async p => fs.rmSync(p, { recursive: true }) } });
  return { dir, m };
}
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
// a zip row "pack.zip" holding one folder, beside an existing folder "pack"
async function zipRow(auto) {
  const t = setup(auto), src = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb82s-')), 'pack');
  put(path.join(src, 'a.txt'), 'new'); put(path.join(t.dir, 'pack', 'a.txt'), 'old');
  const z = await zipFolder(src, t.dir);
  return { ...t, row: t.m.addFile(z.path, z.bytes) };
}
test('unzip with the setting on: the new folder takes the name, Revert puts both back', async () => {
  const { dir, m, row } = await zipRow(true), out = await m.extract(row.id);
  assert.strictEqual(path.basename(out.dir), 'pack');
  assert.deepStrictEqual([read(dir, 'pack', 'a.txt'), read(dir, 'pack (1)', 'a.txt')], ['new', 'old']);
  const p = m.payload().items[0]; assert.strictEqual(p.autoSwap, 'pack (1)'); assert.strictEqual(p.clashName, 'pack'); assert.strictEqual(p.name, 'pack.zip');
  m.revertNames(row.id); assert.deepStrictEqual([read(dir, 'pack', 'a.txt'), read(dir, 'pack (1)', 'a.txt')], ['old', 'new']);
});
test('unzip with the setting off: numbered from (1), and the name is offered', async () => {
  const { dir, m, row } = await zipRow(false), out = await m.extract(row.id);
  assert.strictEqual(path.basename(out.dir), 'pack (1)'); assert.strictEqual(m.payload().items[0].wanted, 'pack');
  m.swapNames(row.id, 'pack'); assert.strictEqual(read(dir, 'pack', 'a.txt'), 'new'); assert.strictEqual(path.basename(m.items.get(row.id).extractedDir), 'pack');
});
test('an existing folder that is open: the new one stays numbered and Retry works once it is closed', async () => {
  const { dir, m, row } = await zipRow(true), real = fs.renameSync, seen = [];
  m.on('blocked', n => seen.push(n));
  fs.renameSync = (a, b) => { if (a === path.join(dir, 'pack')) throw Object.assign(new Error('busy'), { code: 'EPERM' }); return real(a, b); };
  try {
    await m.extract(row.id);
    assert.match(m.payload().items[0].blocked, /pack.*open in another program/); assert.strictEqual(m.payload().items[0].wanted, ''); assert.deepStrictEqual(seen, ['pack']);
    assert.deepStrictEqual([read(dir, 'pack', 'a.txt'), read(dir, 'pack (1)', 'a.txt')], ['old', 'new']);
    assert.throws(() => m.retryNames(row.id), /open in another program/);
  } finally { fs.renameSync = real; }
  m.retryNames(row.id);
  assert.strictEqual(read(dir, 'pack', 'a.txt'), 'new'); assert.strictEqual(m.payload().items[0].blocked, ''); assert.strictEqual(m.payload().items[0].autoSwap, 'pack (1)');
});
test('zipping a folder follows the setting, and Keep as is drops the offer', async () => {
  const { dir, m } = setup(true); put(path.join(dir, 'stuff.zip'), 'old zip');
  const f = m.addFolder('stuff', d => { put(path.join(d, 'a.txt'), 'a'); return { files: 1, bytes: 1 }; });
  const out = await m.zipFolder(f.id);
  assert.strictEqual(out.name, 'stuff.zip'); assert.strictEqual(read(dir, 'stuff (1).zip'), 'old zip');
  m.items.get(f.id).block = { wanted: 'x' }; m.keepNames(f.id); assert.strictEqual(m.payload().items[0].blocked, '');
});
