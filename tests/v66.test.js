'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../src/explorer');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb66-'));
function tree() {
  const d = tmp(), r = path.join(d, 'root'); fs.mkdirSync(path.join(r, 'sub', 'deep'), { recursive: true }); fs.mkdirSync(path.join(r, 'big'));
  fs.writeFileSync(path.join(r, 'file10.txt'), 'ten'); fs.writeFileSync(path.join(r, 'file2.txt'), 'two'); fs.writeFileSync(path.join(r, 'Zed.md'), '# z');
  fs.writeFileSync(path.join(r, 'sub', 'in.txt'), 'inside'); fs.writeFileSync(path.join(d, 'secret.txt'), 'secret');
  return { d, r, root: E.openRoot(r) };
}
test('v66: listing puts folders first, then natural order, and pages large folders', () => {
  const { r, root } = tree(); for (let i = 0; i < E.PAGE + 50; i++) fs.writeFileSync(path.join(r, 'big', `f${i}.txt`), 'x');
  assert.deepEqual(E.list(root, '').entries.map(e => e.name), ['big', 'sub', 'file2.txt', 'file10.txt', 'Zed.md']);
  const a = E.list(root, 'big'); assert.equal(a.entries.length, E.PAGE); assert.equal(a.total, E.PAGE + 50); assert.equal(a.next, E.PAGE);
  const b = E.list(root, 'big', a.next); assert.equal(b.entries.length, 50); assert.equal(b.next, null);
  assert.equal(new Set([...a.entries, ...b.entries].map(e => e.name)).size, E.PAGE + 50);
  assert.equal(E.list(root, 'sub').entries[0].name, 'deep');
});
test('v66: nothing outside the opened folder can be listed, read or dragged', () => {
  const { d, r, root } = tree();
  for (const bad of ['..', '../secret.txt', 'sub/../../secret.txt', '/etc/passwd', 'sub\\..\\..\\secret.txt', 'a\0b', './sub', 'sub//in.txt'])
    assert.throws(() => E.resolveIn(root, bad), /not allowed|gone|outside/, bad);
  try { fs.symlinkSync(path.join(d, 'secret.txt'), path.join(r, 'leak.txt')); fs.symlinkSync(d, path.join(r, 'leakdir')); fs.symlinkSync(path.join(r, 'sub'), path.join(r, 'okdir')); }
  catch { return; }   // no symlinks on this system
  assert.throws(() => E.view(root, 'leak.txt'), /outside/); assert.throws(() => E.list(root, 'leakdir'), /outside/); assert.throws(() => E.view(root, 'leakdir/secret.txt'), /outside/);
  const l = E.list(root, '').entries, byName = n => l.find(e => e.name === n);
  assert.equal(byName('leak.txt').locked, true); assert.equal(byName('leakdir').locked, true);
  assert.equal(byName('okdir').locked, false); assert.equal(byName('okdir').dir, true); assert.equal(E.view(root, 'okdir/in.txt').text, 'inside');   // a link that stays inside works
});
test('v66: the viewer: text, truncated text, binary, pictures and oversize pictures', () => {
  const { r, root } = tree();
  const t = E.view(root, 'file2.txt'); assert.equal(t.kind, 'text'); assert.equal(t.text, 'two'); assert.equal(t.truncated, false);
  fs.writeFileSync(path.join(r, 'long.log'), 'a'.repeat(E.TEXT_MAX + 1000)); const lg = E.view(root, 'long.log');
  assert.equal(lg.kind, 'text'); assert.equal(lg.truncated, true); assert.equal(lg.shown, E.TEXT_MAX); assert.equal(lg.text.length, E.TEXT_MAX);
  fs.writeFileSync(path.join(r, 'x.bin'), Buffer.from([0, 1, 2, 0, 255])); assert.equal(E.view(root, 'x.bin').kind, 'other');
  fs.writeFileSync(path.join(r, 'noext'), 'plain words'); assert.equal(E.view(root, 'noext').kind, 'text');
  const png = require('../src/swatch').dot('#2d7ff9'); fs.writeFileSync(path.join(r, 'p.png'), png);
  const im = E.view(root, 'p.png'); assert.equal(im.kind, 'image'); assert.equal(im.mime, 'image/png'); assert.ok(Buffer.from(im.b64, 'base64').equals(png));
  fs.writeFileSync(path.join(r, 'v.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>'); assert.equal(E.view(root, 'v.svg').mime, 'image/svg+xml');
  fs.writeFileSync(path.join(r, 'huge.jpg'), Buffer.alloc(E.IMAGE_MAX + 1)); assert.equal(E.view(root, 'huge.jpg').kind, 'big');
  assert.throws(() => E.view(root, 'sub'), /not a file/);
});
test('v66: wiring: channels, handlers, the Explore button, the panel hooks and the page rules', () => {
  const pre = read('src/preload.js'), main = read('src/main.js');
  for (const ch of ['open', 'close', 'list', 'view', 'launch', 'show', 'drag', 'copy', 'menu']) {
    assert.ok(pre.includes(`'ex:${ch}'`), 'preload ex:' + ch); assert.match(main, new RegExp(`handle\\('ex:${ch}',[\\s\\S]*?\\}, dl\\);|handle\\('ex:${ch}'.*, dl\\);`), 'main ex:' + ch);
    assert.match(`ex:${ch}`, /^[a-z]+:[A-Za-z]+$/);
  }
  assert.match(main, /Explorer\.resolveIn\(exRoot\.real, rel\)/); assert.ok(!/clipboard\.writeImage/.test(main), 'Electron 45 has no main-process writeImage');
  assert.match(read('src/ui/downloads.js'), /ibtn\('explore'.*exploreOpen\(d\.id\)/);
  assert.match(read('src/ui/sidepanel.js'), /exploreSync\(tab\)/);
  const html = read('src/ui/downloads.html'); assert.ok(html.includes('explorer.css') && html.includes('explorer.js') && html.includes('id="tab-explorer"'));
  assert.ok(html.indexOf('explorer.js') > html.indexOf('downloads.js') && html.indexOf('explorer.js') < html.indexOf('sidepanel.js'));
  const ui = read('src/ui/explorer.js'); assert.ok(!/innerHTML/.test(ui)); assert.match(ui, /ex:drag/); assert.match(ui, /navigator\.clipboard\.write/);
  assert.match(read('src/ui/icons.js'), /explore:/);
});
