'use strict';
// Pure Node: the manager is driven with a stand-in for Electron's DownloadItem, so no window is needed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { EventEmitter } = require('events');
const { Store } = require('../src/store');
const { DownloadManager, safeName, uniquePath } = require('../src/downloads');

function fakeItem(name, url = 'https://files.example.com/a/b?token=SECRET', total = 1000) {
  const it = new EventEmitter();
  let got = 0, paused = false, saved = null;
  Object.assign(it, {
    getFilename: () => name, getURL: () => url, getTotalBytes: () => total, getReceivedBytes: () => got,
    setSavePath: p => { saved = p; }, savedPath: () => saved,
    pause: () => { paused = true; it.emit('updated', {}, 'progressing'); }, resume: () => { paused = false; },
    isPaused: () => paused, canResume: () => true,
    cancel: () => it.emit('done', {}, 'cancelled'),
    progress: n => { got = n; it.emit('updated', {}, 'progressing'); },
    finish: () => { got = total; if (saved) fs.writeFileSync(saved, 'x:' + saved); /* v81: identical files are linked, so each gets its own contents */ it.emit('done', {}, 'completed'); }
  });
  return it;
}
const setup = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-dl-'));
  const store = new Store(path.join(dir, 'meta.json'));
  const shell = { opened: [], shown: [], openPath: async p => { shell.opened.push(p); return ''; }, showItemInFolder: p => shell.shown.push(p) };
  return { dir, store, shell, mgr: new DownloadManager({ store, dir: path.join(dir, 'Downloads'), shell }) };
};

test('file names are made safe and never overwrite', () => {
  assert.equal(safeName('../../etc/passwd'), 'passwd');
  assert.equal(safeName('a<b>:c.txt'), 'a_b__c.txt');
  assert.equal(safeName(''), 'download');
  const taken = new Set([path.join('d', 'r.pdf')]);
  assert.equal(uniquePath('d', 'r.pdf', p => taken.has(p)), path.join('d', 'r (1).pdf'));
});

test('progress, completion, history and no URL stored', async () => {
  const { mgr, store, dir } = setup();
  const a = fakeItem('report.pdf'), b = fakeItem('report.pdf');
  const ra = mgr.add(a), rb = mgr.add(b);
  assert.notEqual(a.savedPath(), b.savedPath());                       // two at once do not collide
  assert.equal(path.basename(b.savedPath()), 'report (1).pdf');
  a.progress(250);
  assert.equal(mgr.payload().active, 2);
  assert.equal(mgr.payload().items.find(i => i.id === ra.id).received, 250);
  a.finish(); b.finish();
  const p = mgr.payload();
  assert.equal(p.active, 0);
  assert.deepEqual(p.items.map(i => i.state), ['completed', 'completed']);
  assert.equal(p.items[0].host, 'files.example.com');
  assert.equal(JSON.stringify(p).includes('SECRET'), false);
  const meta = fs.readFileSync(path.join(dir, 'meta.json'), 'utf8');
  assert.equal(meta.includes('SECRET'), false); assert.equal(meta.includes('token'), false);
  assert.equal(store.data.downloads.length, 2);
});

test('pause, resume, cancel, remove and clear', () => {
  const { mgr, store } = setup();
  const a = fakeItem('a.zip'), b = fakeItem('b.zip'), c = fakeItem('c.zip');
  const [ra, rb, rc] = [a, b, c].map(i => mgr.add(i));
  mgr.pause(ra.id); assert.equal(mgr.items.get(ra.id).paused, true);
  mgr.resume(ra.id); assert.equal(a.isPaused(), false);
  mgr.cancel(rb.id); assert.equal(mgr.items.get(rb.id).state, 'cancelled');
  c.finish();
  mgr.remove(rc.id); assert.equal(mgr.items.has(rc.id), false);
  mgr.clear();                                                          // clears finished, keeps the one still running
  assert.deepEqual([...mgr.items.keys()], [ra.id]);
  assert.equal(store.data.downloads.length, 0);
});

test('open: reports missing files, and shows programs in their folder instead of running them', async () => {
  const { mgr, shell } = setup();
  const doc = fakeItem('notes.txt'), exe = fakeItem('setup.exe');
  const rd = mgr.add(doc), re = mgr.add(exe);
  doc.finish(); exe.finish();
  assert.equal(await mgr.open(rd.id), 'opened');
  assert.deepEqual(shell.opened, [doc.savedPath()]);
  assert.equal(await mgr.open(re.id), 'revealed');
  assert.deepEqual(shell.shown, [exe.savedPath()]);
  fs.rmSync(doc.savedPath());
  await assert.rejects(mgr.open(rd.id), /moved or deleted/);
  mgr.checkFiles();
  assert.equal(mgr.payload().items.find(i => i.id === rd.id).missing, true);
});

test('history survives a restart, and unfinished downloads show as interrupted', () => {
  const { mgr, store, dir } = setup();
  const done = fakeItem('done.bin'), mid = fakeItem('mid.bin');
  mgr.add(done); done.finish();
  const rm = mgr.add(mid); mid.progress(10);
  store.upsertDownload({ id: rm.id, name: rm.name, path: rm.path, host: rm.host, total: 1000, received: 10, state: 'progressing', startedAt: rm.startedAt, endedAt: null });
  const again = new DownloadManager({ store: new Store(path.join(dir, 'meta.json')), dir: path.join(dir, 'Downloads'), shell: {} });
  const states = Object.fromEntries(again.payload().items.map(i => [i.name, i.state]));
  assert.deepEqual(states, { 'done.bin': 'completed', 'mid.bin': 'interrupted' });
});

test('copy download link: the full address this run, only the part without ? or # after a restart', () => {
  const { mgr, store, dir, shell } = setup();
  const a = fakeItem('f.zip', 'https://user:pw@files.example.com/a/b.zip?token=SECRET#frag');
  const r = mgr.add(a); a.finish();
  assert.deepEqual(mgr.linkOf(r.id), { url: 'https://user:pw@files.example.com/a/b.zip?token=SECRET#frag', partial: false });
  const meta = fs.readFileSync(path.join(dir, 'meta.json'), 'utf8');
  assert.equal(meta.includes('SECRET'), false); assert.equal(meta.includes('frag'), false); assert.equal(meta.includes('pw@'), false);
  assert.ok(meta.includes('https://files.example.com/a/b.zip'));
  const again = new DownloadManager({ store: new Store(path.join(dir, 'meta.json')), dir: path.join(dir, 'Downloads'), shell });
  assert.deepEqual(again.linkOf(r.id), { url: 'https://files.example.com/a/b.zip', partial: true });
  assert.equal(JSON.stringify(again.payload()).includes('files.example.com/a/b.zip'), false);                   // the panel never gets addresses
  assert.throws(() => again.linkOf('nope'), /no longer in the list/);
  const blob = fakeItem('x.bin', 'blob:https://files.example.com/1234'), rb = again.add(blob); blob.finish();
  assert.equal(again.linkOf(rb.id).partial, false);                                                             // in memory this run
  assert.equal(new Store(path.join(dir, 'meta.json')).data.downloads.find(d => d.id === rb.id).link, null);     // but never saved
});

test('the fastest speed is recorded in settings with its file and time, from smoothed samples only', async () => {
  const { mgr, store } = setup();
  let t = 1000; const realNow = Date.now; Date.now = () => t;
  try {
    const a = fakeItem('big.iso', 'https://h.example/big.iso', 1e9); mgr.add(a);
    let got = 0; const step = bytes => { t += 600; got += bytes; a.progress(got); };
    let fired = 0; mgr.on('maxspeed', () => fired++);
    step(600000); step(600000); assert.equal(store.data.ui.maxDownloadSpeed, undefined);                          // too few samples: no record yet
    step(600000); step(600000);
    const rec1 = store.data.ui.maxDownloadSpeed; assert.ok(rec1 && rec1.bps > 900000 && rec1.bps < 1100000 && rec1.name === 'big.iso'); assert.ok(fired >= 1);
    step(60000); assert.equal(store.data.ui.maxDownloadSpeed.bps, rec1.bps);                                      // slower: record stays
    for (let i = 0; i < 6; i++) step(6000000); assert.ok(store.data.ui.maxDownloadSpeed.bps > rec1.bps);         // faster: record rises
    a.pause(); a.progress(got); const keep = store.data.ui.maxDownloadSpeed.bps; a.finish();
    assert.equal(new Store(store.file).data.ui.maxDownloadSpeed.bps, keep);                                       // written to disk when the download ends
  } finally { Date.now = realNow; }
});

test('open when complete is remembered for a running download only, and shows in the panel payload', () => {
  const { mgr } = setup();
  const a = fakeItem('doc.pdf', 'https://h.example/doc.pdf', 1000), r = mgr.add(a);
  assert.equal(mgr.setOpenWhenDone(r.id, true), true);
  assert.equal(mgr.payload().items.find(i => i.id === r.id).openWhenDone, true);
  assert.equal(mgr.setOpenWhenDone(r.id, false), false);
  mgr.setOpenWhenDone(r.id, true); let seen = null; mgr.on('done', x => { seen = x.openWhenDone; }); a.finish();
  assert.equal(seen, true);                                                                                    // the app reads it when the download ends
  assert.equal(mgr.setOpenWhenDone(r.id, true), false);                                                        // finished: cannot be set any more
});

test('zip downloads: extract once, open the folder, then the zip can be moved to the bin', async () => {
  const { makeZip } = require('./zip-helper');
  const { mgr, shell } = setup(); shell.trashed = []; shell.trashItem = async p => { shell.trashed.push(p); fs.rmSync(p); };
  const a = fakeItem('pack.zip', 'https://h.example/pack.zip', 10), r = mgr.add(a); a.finish();
  const rec = mgr.items.get(r.id);
  fs.writeFileSync(rec.path, makeZip([{ name: 'pack/', data: '' }, { name: 'pack/one.txt', data: '1' }, { name: 'pack/two.txt', data: '2' }]));
  const row = () => mgr.payload().items.find(i => i.id === r.id);
  assert.equal(row().isZip, true); assert.equal(row().extracted, false);
  assert.equal(shell.trashed.length, 0);
  const out = await mgr.extract(r.id);
  assert.equal(out.files, 2); assert.equal(path.basename(out.dir), 'pack'); assert.equal(row().extracted, true);
  assert.ok(fs.existsSync(path.join(out.dir, 'one.txt')));
  const again = await mgr.extract(r.id);                                         // asking again only returns the folder
  assert.equal(again.dir, out.dir); assert.equal(again.again, true);
  assert.equal(fs.existsSync(rec.path), true);                                  // the zip is kept until asked
  const zipPath = rec.path;                                                      // (the entry's own path moves to the folder)
  await mgr.trashZip(r.id);
  assert.deepEqual(shell.trashed, [zipPath]);
  assert.equal(row().missing, false); assert.equal(row().isDir, true); assert.equal(row().name, 'pack'); assert.equal(row().extractedFrom, 'pack.zip'); assert.equal(row().isZip, false);   // v36: the entry became the folder
  assert.ok(fs.existsSync(path.join(out.dir, 'two.txt')));                      // the extracted files stay
  const t = fakeItem('notes.txt'), rt = mgr.add(t); t.finish();
  await assert.rejects(() => mgr.extract(rt.id), /not a finished zip/);
  await assert.rejects(() => mgr.trashZip(rt.id), /not a finished zip/);
});

test('rename: the file is renamed in its folder, never over another file, and only when finished', () => {
  const { mgr, store, dir, shell } = setup();
  const a = fakeItem('report.pdf', 'https://h.example/r.pdf', 10), r = mgr.add(a);
  assert.throws(() => mgr.rename(r.id, 'x.pdf'), /finished/);                    // still downloading
  a.finish(); const rec = mgr.items.get(r.id); fs.writeFileSync(rec.path, 'data');
  const old = rec.path;
  assert.equal(mgr.rename(r.id, 'Q3 report.pdf'), 'Q3 report.pdf');
  assert.equal(fs.existsSync(old), false); assert.equal(fs.readFileSync(path.join(path.dirname(old), 'Q3 report.pdf'), 'utf8'), 'data');
  assert.equal(mgr.payload().items.find(i => i.id === r.id).name, 'Q3 report.pdf');
  assert.equal(new Store(path.join(dir, 'meta.json')).data.downloads.find(d => d.id === r.id).name, 'Q3 report.pdf');   // saved
  assert.equal(mgr.rename(r.id, '../../evil:name?.pdf'), 'evil_name_.pdf');                                              // path parts cannot escape
  assert.equal(path.dirname(mgr.items.get(r.id).path), path.dirname(old));
  const b = fakeItem('other.pdf'), rb = mgr.add(b); b.finish(); fs.writeFileSync(mgr.items.get(rb.id).path, 'o');
  const taken = path.basename(mgr.items.get(r.id).path), clash = mgr.renameDetailed(rb.id, taken);   // the name is taken: a number is added, nothing is overwritten
  assert.equal(clash.conflict, true); assert.equal(clash.wanted, taken); assert.match(clash.name, /^evil_name_ \(1\)\.pdf$/);
  assert.equal(fs.readFileSync(mgr.items.get(r.id).path, 'utf8'), 'data');       // the other file was not overwritten
  assert.equal(fs.readFileSync(mgr.items.get(rb.id).path, 'utf8'), 'o');
  assert.equal(mgr.renameDetailed(rb.id, 'other.pdf').conflict, false);
  assert.equal(mgr.rename(rb.id, 'other.pdf'), 'other.pdf');                      // same name: nothing to do
});

test('rename clash: "Rename existing?" gives this file the wanted name and the other file this one\'s numbered name, in the list too', () => {
  const { mgr, store, dir } = setup();
  const a = fakeItem('a.pdf', 'https://h.example/a', 10), ra = mgr.add(a); a.finish(); const pa = mgr.items.get(ra.id).path; fs.writeFileSync(pa, 'AAA');
  const b = fakeItem('b.pdf', 'https://h.example/b', 10), rb = mgr.add(b); b.finish(); const pb = mgr.items.get(rb.id).path; fs.writeFileSync(pb, 'BBB');
  const c = mgr.renameDetailed(rb.id, 'a.pdf'); assert.equal(c.conflict, true); assert.equal(c.name, 'a (1).pdf');
  const res = mgr.swapNames(rb.id, c.wanted);
  assert.equal(res.name, 'a.pdf'); assert.equal(res.other, 'a (1).pdf'); assert.equal(res.otherInList, true);
  const dirOf = path.dirname(pa);
  assert.equal(fs.readFileSync(path.join(dirOf, 'a.pdf'), 'utf8'), 'BBB');         // the renamed file has the wanted name
  assert.equal(fs.readFileSync(path.join(dirOf, 'a (1).pdf'), 'utf8'), 'AAA');      // the older file moved to the numbered name, intact
  assert.equal(mgr.items.get(rb.id).name, 'a.pdf'); assert.equal(mgr.items.get(ra.id).name, 'a (1).pdf');   // both list entries follow their files
  assert.equal(mgr.items.get(ra.id).path, path.join(dirOf, 'a (1).pdf'));
  const saved = new Store(path.join(dir, 'meta.json')).data.downloads;
  assert.equal(saved.find(d => d.id === ra.id).name, 'a (1).pdf'); assert.equal(saved.find(d => d.id === rb.id).name, 'a.pdf');
  assert.deepEqual(fs.readdirSync(dirOf).filter(f => f.startsWith('.rename-')), [], 'no temporary file is left');
  // an existing file that is not in the list is renamed on disk only
  const d2 = fakeItem('c.pdf', 'https://h.example/c', 10), rc = mgr.add(d2); d2.finish(); fs.writeFileSync(mgr.items.get(rc.id).path, 'CCC');
  fs.writeFileSync(path.join(dirOf, 'stranger.txt'), 'S');
  const c2 = mgr.renameDetailed(rc.id, 'stranger.txt'); assert.equal(c2.conflict, true);
  const r2 = mgr.swapNames(rc.id, 'stranger.txt'); assert.equal(r2.otherInList, false);
  assert.equal(fs.readFileSync(path.join(dirOf, 'stranger.txt'), 'utf8'), 'CCC'); assert.equal(fs.readFileSync(path.join(dirOf, c2.name), 'utf8'), 'S');
  // if the wanted name has become free meanwhile, it is a plain rename
  fs.rmSync(path.join(dirOf, 'a (1).pdf'));
  assert.equal(mgr.swapNames(rb.id, 'free-name.pdf').name, 'free-name.pdf');
});

test('rename clash: if the other file cannot be moved, nothing is changed', () => {
  const { mgr } = setup();
  const a = fakeItem('a.pdf', 'https://h.example/a', 10), ra = mgr.add(a); a.finish(); fs.writeFileSync(mgr.items.get(ra.id).path, 'AAA');
  const b = fakeItem('b.pdf', 'https://h.example/b', 10), rb = mgr.add(b); b.finish(); fs.writeFileSync(mgr.items.get(rb.id).path, 'BBB');
  const c = mgr.renameDetailed(rb.id, 'a.pdf'), dirOf = path.dirname(mgr.items.get(ra.id).path), real = fs.renameSync;
  fs.renameSync = (from, to) => { if (path.basename(from) === 'a.pdf') throw new Error('EBUSY'); return real(from, to); };
  try { assert.throws(() => mgr.swapNames(rb.id, c.wanted), /Nothing was changed/); } finally { fs.renameSync = real; }
  assert.equal(fs.readFileSync(path.join(dirOf, 'a.pdf'), 'utf8'), 'AAA'); assert.equal(fs.readFileSync(path.join(dirOf, 'a (1).pdf'), 'utf8'), 'BBB');
  assert.equal(mgr.items.get(rb.id).name, 'a (1).pdf');
});

test('delete: a finished download goes to the bin and leaves the list; a running one cannot be deleted', async () => {
  const { mgr, store, dir, shell } = setup(); shell.trashed = []; shell.trashItem = async p => { shell.trashed.push(p); fs.rmSync(p); };
  const a = fakeItem('old.bin', 'https://h.example/o', 10), r = mgr.add(a);
  await assert.rejects(() => mgr.deleteFile(r.id), /finished/);
  a.finish(); const rec = mgr.items.get(r.id); fs.writeFileSync(rec.path, 'x'); const p = rec.path;
  assert.equal(await mgr.deleteFile(r.id), 'old.bin');
  assert.deepEqual(shell.trashed, [p]); assert.equal(fs.existsSync(p), false);
  assert.equal(mgr.payload().items.some(i => i.id === r.id), false);
  assert.equal(new Store(path.join(dir, 'meta.json')).data.downloads.some(d => d.id === r.id), false);
  const b = fakeItem('gone.bin'), rb = mgr.add(b); b.finish(); fs.rmSync(mgr.items.get(rb.id).path, { force: true });
  assert.equal(await mgr.deleteFile(rb.id), 'gone.bin');                       // already gone from disk: the row is just removed
  await assert.rejects(() => mgr.deleteFile('nope'), /finished/);
});

test('programs and scripts are flagged risky, so the panel shows them in their folder instead of offering to open them', () => {
  const { mgr } = setup();
  for (const [name, risky] of [['run.bat', true], ['setup.EXE', true], ['x.ps1', true], ['doc.pdf', false], ['pack.zip', false], ['notes.txt', false]]) {
    const it = fakeItem(name, 'https://h.example/' + name), r = mgr.add(it); it.finish();
    assert.equal(mgr.payload().items.find(i => i.id === r.id).risky, risky, name);
  }
});

test('the panel is told whether a download has a link to copy', () => {
  const { mgr } = setup(), a = fakeItem('doc.pdf'), r = mgr.add(a);
  assert.equal(mgr.payload().items.find(i => i.id === r.id).hasLink, true);
  assert.match(mgr.linkOf(r.id).url, /^https?:/);
  mgr.items.get(r.id).url = ''; mgr.items.get(r.id).link = '';
  assert.equal(mgr.payload().items.find(i => i.id === r.id).hasLink, false);
  assert.throws(() => mgr.linkOf(r.id), /not kept/);
});
