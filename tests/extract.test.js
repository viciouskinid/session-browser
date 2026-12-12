'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { extractZip } = require('../src/extract');
const { makeZip } = require('./zip-helper');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb-zip-'));
const put = (dir, name, entries) => { const f = path.join(dir, name); fs.writeFileSync(f, makeZip(entries)); return f; };
const listing = d => fs.readdirSync(d).sort();

test('extracts files and folders next to the zip, into a folder named after it', async () => {
  const d = tmp(), z = put(d, 'data.zip', [{ name: 'a.txt', data: 'hello' }, { name: 'sub/', data: '' }, { name: 'sub/b.txt', data: 'x'.repeat(5000), deflate: true }, { name: 'c.txt', data: 'c' }]);
  const r = await extractZip(z, d);
  assert.equal(r.dir, path.join(d, 'data')); assert.equal(r.files, 3);
  assert.equal(fs.readFileSync(path.join(r.dir, 'a.txt'), 'utf8'), 'hello');
  assert.equal(fs.readFileSync(path.join(r.dir, 'sub', 'b.txt'), 'utf8').length, 5000);
  assert.deepEqual(listing(d), ['data', 'data.zip']);                 // no temporary folder left behind
});

test('a single top-level folder is renamed to the zip name (no name/name), and nothing existing is overwritten', async () => {
  const d = tmp(), z = put(d, 'proj.zip', [{ name: 'proj/', data: '' }, { name: 'proj/readme.md', data: 'hi' }]);
  fs.mkdirSync(path.join(d, 'proj')); fs.writeFileSync(path.join(d, 'proj', 'mine.txt'), 'mine');
  const r = await extractZip(z, d);
  assert.equal(r.dir, path.join(d, 'proj (2)'));
  assert.equal(fs.readFileSync(path.join(r.dir, 'readme.md'), 'utf8'), 'hi');
  assert.equal(fs.readFileSync(path.join(d, 'proj', 'mine.txt'), 'utf8'), 'mine');
});

test('names that escape the folder are refused and nothing is left behind', async () => {
  for (const bad of ['../evil.txt', '/abs/evil.txt', 'ok/../../evil.txt', 'C:\\evil.txt']) {
    const d = tmp(), z = put(d, 'bad.zip', [{ name: 'good.txt', data: 'g' }, { name: bad, data: 'evil' }]);
    await assert.rejects(() => extractZip(z, d), undefined, bad);
    assert.deepEqual(listing(d), ['bad.zip'], bad);
    assert.equal(fs.existsSync(path.join(path.dirname(d), 'evil.txt')), false);
  }
});

test('symbolic links are skipped, and an empty or damaged zip fails cleanly', async () => {
  const d = tmp(), z = put(d, 'l.zip', [{ name: 'real.txt', data: 'r' }, { name: 'link', data: '/etc/passwd', mode: 0o120777 }]);
  const r = await extractZip(z, d);
  assert.deepEqual(listing(r.dir), ['real.txt']);
  const e = put(d, 'empty.zip', [{ name: 'only/', data: '' }]);
  await assert.rejects(() => extractZip(e, d), /empty/);
  fs.writeFileSync(path.join(d, 'broken.zip'), Buffer.from('not a zip at all'));
  await assert.rejects(() => extractZip(path.join(d, 'broken.zip'), d));
  assert.deepEqual(listing(d).filter(n => n.startsWith('.')), []);
});

test('limits stop a zip bomb, by the bytes really written', async () => {
  const d = tmp(), z = put(d, 'bomb.zip', [{ name: 'big.bin', data: Buffer.alloc(200000), deflate: true }]);
  await assert.rejects(() => extractZip(z, d, { maxBytes: 1000 }), /too large/);
  await assert.rejects(() => extractZip(put(d, 'many.zip', [{ name: 'a', data: '1' }, { name: 'b', data: '2' }, { name: 'c', data: '3' }]), d, { maxEntries: 2 }), /too many/);
  assert.deepEqual(listing(d).filter(n => !n.endsWith('.zip')), []);
});

test('the result is always a folder named after the zip, even when the zip holds one differently named folder', async () => {
  const d = tmp(), z = put(d, 'Holiday Photos.zip', [{ name: 'IMG_export_2026/', data: '' }, { name: 'IMG_export_2026/a.txt', data: 'a' }]);
  const r = await extractZip(z, d);
  assert.equal(r.dir, path.join(d, 'Holiday Photos'));
  assert.equal(fs.readFileSync(path.join(r.dir, 'a.txt'), 'utf8'), 'a');
  assert.deepEqual(listing(d), ['Holiday Photos', 'Holiday Photos.zip']);
});
