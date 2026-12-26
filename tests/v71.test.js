'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../src/explorer');
function tree() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sb71-')), r = path.join(d, 'root');
  fs.mkdirSync(path.join(r, 'proj', 'src'), { recursive: true }); fs.writeFileSync(path.join(r, 'proj', 'a.txt'), 'a'); fs.writeFileSync(path.join(r, 'proj', 'src', 'b.js'), 'b'); fs.writeFileSync(path.join(r, 'c.txt'), 'c'); fs.writeFileSync(path.join(d, 'secret'), 's');
  return { d, r, root: E.openRoot(r) };
}
test('v71: folders and files can be dragged together; "files inside" includes subfolders', () => {
  const { root } = tree();
  assert.deepEqual(E.dragPaths(root, ['proj', 'c.txt']), [path.join(root, 'proj'), path.join(root, 'c.txt')]);
  assert.deepEqual(E.dragPaths(root, ['']), [root]);
  assert.deepEqual(E.filesUnder(root, 'proj').sort(), ['proj/a.txt', 'proj/src/b.js']);
  assert.throws(() => E.dragPaths(root, ['../secret']), /not allowed/); assert.throws(() => E.filesUnder(root, 'c.txt'), /not a folder/);
});
test('v71: a folder with a link that leads outside, is broken or loops is refused; a link that stays inside is fine', () => {
  for (const [name, make, msg] of [['out file', (d, p) => fs.symlinkSync(path.join(d, 'secret'), path.join(p, 'l')), /outside/], ['out dir', (d, p) => fs.symlinkSync(d, path.join(p, 'l')), /outside/], ['broken', (d, p) => fs.symlinkSync(path.join(d, 'nothing'), path.join(p, 'l')), /outside/], ['loop', (d, p) => fs.symlinkSync(p, path.join(p, 'l')), /loops/]]) {
    const { d, r, root } = tree(); try { make(d, path.join(r, 'proj', 'src')); } catch { return; }
    assert.throws(() => E.dragPaths(root, ['proj']), msg, name); assert.throws(() => E.filesUnder(root, 'proj'), msg, name);
    assert.throws(() => E.dragPaths(root, ['']), msg, name + ' from the top');
  }
  const { r, root } = tree(); try { fs.symlinkSync(path.join(r, 'c.txt'), path.join(r, 'proj', 'inside')); } catch { return; }
  assert.equal(E.dragPaths(root, ['proj']).length, 1); assert.ok(E.filesUnder(root, 'proj').includes('proj/inside'));
});
test('v71: more than 500 files in one drag is refused, however they are picked', () => {
  const { r, root } = tree(); for (let i = 0; i < E.DRAG_MAX; i++) fs.writeFileSync(path.join(r, 'proj', `f${i}`), '');
  assert.throws(() => E.dragPaths(root, ['proj']), /more than 500/); assert.throws(() => E.filesUnder(root, 'proj'), /more than 500/);
  assert.throws(() => E.dragPaths(root, Array(E.DRAG_MAX + 1).fill('c.txt')), /more than 500/);
});
test('v71: wiring', () => {
  const main = read('src/main.js');
  assert.match(main, /if \(r\.isDir\) return void startFileDrag\(Explorer\.dragPaths/); assert.match(main, /label: 'Select all files inside'/); assert.match(main, /handle\('ex:files'/);
  assert.match(read('src/preload.js'), /'ex:files'/); assert.match(read('src/preload.js'), /'ex-loose'/);
  assert.match(read('src/ui/downloads.js'), /const canDrag = done && !d\.missing && !d\.extracting && !d\.zipping;/);
  assert.match(read('src/ui/explorer.js'), /canDrag = !e\.locked && ex\.editing !== e\.name;/);
});
