'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb64-'));
test('v64: zipFolder writes a valid zip with the folder as its single top-level entry; links are skipped; extract.js reads it back', async () => {
  const { zipFolder } = require('../src/zipwrite'), { extractZip } = require('../src/extract'), yauzl = require('yauzl');
  const d = tmp(), f = path.join(d, 'proj'); fs.mkdirSync(path.join(f, 'sub', 'deep'), { recursive: true });
  fs.writeFileSync(path.join(f, 'a.txt'), 'hello '.repeat(5000)); fs.writeFileSync(path.join(f, 'empty.txt'), ''); fs.writeFileSync(path.join(f, 'sub', 'rand.bin'), require('crypto').randomBytes(70000)); fs.writeFileSync(path.join(f, 'sub', 'deep', 'ünï.txt'), 'é');
  try { fs.symlinkSync('/etc/passwd', path.join(f, 'link')); } catch { /* no symlinks here */ }
  const out = await zipFolder(f);
  assert.equal(out.path, path.join(d, 'proj.zip')); assert.equal(out.files, 4);
  const names = await new Promise((res, rej) => yauzl.open(out.path, { lazyEntries: true }, (e, z) => { if (e) return rej(e); const n = []; z.on('entry', en => { n.push(en.fileName); z.readEntry(); }); z.on('end', () => res(n)); z.readEntry(); }));
  assert.ok(names.every(n => n === 'proj/' || n.startsWith('proj/')), names.join()); assert.ok(!names.some(n => /link/.test(n)));
  const back = tmp(), x = await extractZip(out.path, back);
  assert.equal(fs.readFileSync(path.join(x.dir, 'a.txt'), 'utf8'), 'hello '.repeat(5000)); assert.equal(fs.statSync(path.join(x.dir, 'empty.txt')).size, 0);
  assert.ok(fs.readFileSync(path.join(x.dir, 'sub', 'rand.bin')).equals(fs.readFileSync(path.join(f, 'sub', 'rand.bin')))); assert.equal(fs.readFileSync(path.join(x.dir, 'sub', 'deep', 'ünï.txt'), 'utf8'), 'é');
  try { execFileSync('unzip', ['-tq', out.path]); } catch (e) { if (e.code !== 'ENOENT') throw e; }   // the system unzip, when there is one
});
test('v64: a taken name is never overwritten, and a failure leaves no half-written zip', async () => {
  const { zipFolder } = require('../src/zipwrite'); const d = tmp(), f = path.join(d, 'p'); fs.mkdirSync(f); fs.writeFileSync(path.join(f, 'a'), 'x');
  const a = await zipFolder(f), b = await zipFolder(f); assert.equal(path.basename(a.path), 'p.zip'); assert.equal(path.basename(b.path), 'p (1).zip');
  await assert.rejects(zipFolder(path.join(d, 'missing')));
  assert.deepEqual(fs.readdirSync(d).sort(), ['p', 'p (1).zip', 'p.zip']);   // nothing hidden left behind
});
test('v64: the manager adds the zip to the list as a finished zip row and keeps the folder', async () => {
  const { DownloadManager } = require('../src/downloads'), { Store } = require('../src/store');
  const d = tmp(), store = new Store(path.join(d, 's.json')), dl = path.join(d, 'dl'); fs.mkdirSync(path.join(dl, 'proj'), { recursive: true }); fs.writeFileSync(path.join(dl, 'proj', 'a.txt'), 'hi');
  const m = new DownloadManager({ store, dir: dl, shell: {} });
  m.items.set('f1', { id: 'f1', name: 'proj', path: path.join(dl, 'proj'), host: 'x.test', url: '', link: '', total: 2, received: 2, state: 'completed', startedAt: 1, endedAt: 1, isDir: true, extractedFrom: 'proj.zip' });
  const out = await m.zipFolder('f1'); assert.equal(out.name, 'proj.zip'); assert.ok(fs.existsSync(path.join(dl, 'proj', 'a.txt')));
  const rows = m.payload().items; assert.ok(rows.some(r => r.name === 'proj.zip' && r.isZip && r.state === 'completed')); assert.ok(rows.some(r => r.name === 'proj' && r.isDir && !r.zipping));
  await assert.rejects(m.zipFolder(out.id), /Only a folder/);
});
test('v64: the folder row has Zip again in the first zip slot; the channel is allowed and handled', () => {
  const u = src('ui/downloads.js'), m = src('main.js'), p = src('preload.js');
  assert.match(u, /usable && d\.isDir \? ibtn\('zipup'/); assert.match(src('ui/icons.js'), /\n  zipup: /); assert.ok(p.includes("'dl:zipfolder'")); assert.match(m, /handle\('dl:zipfolder'/);
});
test('v64: the recorder is its own draggable view above the page, not part of the accounts panel', () => {
  const m = src('main.js'), u = src('ui/ui.js'), p = src('preload.js'), h = src('ui/recorder.html'), j = src('ui/recorder.js');
  assert.match(m, /function recView\(\)/); assert.match(m, /placeRec\(\);\s*sendRec\(\);/); assert.match(m, /rec && rec\.view && !rec\.view\.webContents\.isDestroyed\(\) && e\.sender === rec\.view\.webContents/);
  for (const ch of ['rec:size', 'rec:move', 'rec:drag']) { assert.ok(p.includes(`'${ch}'`)); assert.match(ch, /^[a-z]+:[A-Za-z]+$/); assert.ok(m.includes(`handle('${ch}'`)); }
  assert.ok(p.includes("'rec-state'")); assert.match(m, /handle\('task:recstop', save => recStop\(save !== false\), dl\)/); assert.match(m, /handle\('task:recadd'[\s\S]*?\}, dl\);/);
  assert.doesNotMatch(u, /recBar|recbar/); assert.match(h, /Content-Security-Policy/); assert.match(j, /call\('rec:drag', 'start'\)/); assert.match(j, /ArrowLeft/);
  const st = require('../src/store'); const s = new st.Store(path.join(tmp(), 's.json')); s.setSettings({ recX: 120, recY: 300 }); assert.equal(s.data.ui.recX, 120); assert.equal(s.data.ui.recY, 300); s.setSettings({ recX: 'a' }); assert.equal(s.data.ui.recX, 120);
});
