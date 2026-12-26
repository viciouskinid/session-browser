'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../src/explorer');
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb68-'));
test('v68: text files are recognised; pictures, PDFs and binaries are not', () => {
  const d = dir(), w = (n, c) => { fs.writeFileSync(path.join(d, n), c); return path.join(d, n); };
  for (const n of ['a.txt', 'b.md', 'c.csv', 'd.json', 'e.log', 'f.html', 'README', 'g.unknownext']) assert.equal(E.isText(w(n, 'héllo\n')), true, n);
  assert.equal(E.isText(w('p.png', 'abc')), false); assert.equal(E.isText(w('v.svg', '<svg/>')), false);
  assert.equal(E.isText(w('doc.pdf', '%PDF-1.7\nabc')), false); assert.equal(E.isText(w('nameless', '%PDF-1.7\nabc')), false);
  assert.equal(E.isText(w('x.bin', Buffer.from([1, 0, 2]))), false); assert.equal(E.isText(w('y.dat', Buffer.from([0xff, 0xfe, 0x80]))), false);
  assert.equal(E.isText(d), false); assert.equal(E.isText(path.join(d, 'gone')), false);
});
test('v68: the whole file is copied, never a cut-off one', () => {
  const d = dir(); const big = 'x'.repeat(E.TEXT_MAX + 5000) + 'END';
  fs.writeFileSync(path.join(d, 'long.md'), big); fs.writeFileSync(path.join(d, 'bom.txt'), '\uFEFFhi'); fs.writeFileSync(path.join(d, 'huge.log'), 'a'.repeat(E.COPY_MAX + 1));
  fs.writeFileSync(path.join(d, 'late.txt'), Buffer.concat([Buffer.alloc(9000, 'a'), Buffer.from([0])]));
  const root = E.openRoot(d);
  assert.equal(E.textContent(root, 'long.md'), big); assert.equal(E.textContent(root, 'bom.txt'), 'hi');
  assert.throws(() => E.textContent(root, 'huge.log'), /over 5 MB/); assert.throws(() => E.textContent(root, 'late.txt'), /not a text file/);
  assert.throws(() => E.textContent(root, '../long.md'), /not allowed/);
});
test('v68: the right-click menu and Copy all use it', () => {
  const main = read('src/main.js');
  assert.match(main, /isFile && Explorer\.isText\(f\) \? \[\{ label: 'Copy contents'/);
  assert.match(main, /what === 'all'\) \{ clipboard\.writeText\(Explorer\.textContent/);
});
