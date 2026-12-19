'use strict';
// v36: an extracted-and-deleted zip becomes a folder entry; the Load all button; the alarm time picker and Reuse list.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { EventEmitter } = require('events');
const { Store } = require('../src/store');
const { DownloadManager, uniquePath, dirBytes } = require('../src/downloads');
const Alarm = require('../src/ui/alarm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function fakeItem(name, total = 10) {
  const it = new EventEmitter(); let saved = null;
  Object.assign(it, { getFilename: () => name, getURL: () => 'https://h.example/' + name, getTotalBytes: () => total, getReceivedBytes: () => total, setSavePath: p => { saved = p; }, finish: () => { fs.writeFileSync(saved, 'x'); it.emit('done', {}, 'completed'); } });
  return it;
}
async function zipped() {
  const { makeZip } = require('./zip-helper');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-v36-')), store = new Store(path.join(dir, 'meta.json'));
  const shell = { opened: [], shown: [], trashed: [], openPath: async p => { shell.opened.push(p); return ''; }, showItemInFolder: p => shell.shown.push(p), trashItem: async p => { shell.trashed.push(p); fs.rmSync(p, { recursive: true, force: true }); } };
  const mgr = new DownloadManager({ store, dir: path.join(dir, 'Downloads'), shell });
  const it = fakeItem('v1.2 pack.zip'), r = mgr.add(it); it.finish();
  const rec = mgr.items.get(r.id);
  fs.writeFileSync(rec.path, makeZip([{ name: 'v1.2 pack/', data: '' }, { name: 'v1.2 pack/a.txt', data: 'abc' }, { name: 'v1.2 pack/b.txt', data: 'de' }]));
  return { dir, store, shell, mgr, id: r.id, rec, row: () => mgr.payload().items.find(i => i.id === r.id) };
}

test('extract and delete: the zip entry becomes a folder entry in the same place, with its date and source', async () => {
  const { mgr, shell, id, rec, row, store } = await zipped();
  const started = rec.startedAt, zipPath = rec.path;
  await mgr.extract(id); await mgr.trashZip(id);
  assert.deepEqual(shell.trashed, [zipPath]);
  const r = row();
  assert.equal(r.isDir, true); assert.equal(r.name, 'v1.2 pack'); assert.equal(r.extractedFrom, 'v1.2 pack.zip');
  assert.equal(r.missing, false); assert.equal(r.isZip, false); assert.equal(r.extracted, false); assert.equal(r.risky, false);
  assert.equal(r.total, 5, 'the size is the extracted size'); assert.equal(r.startedAt, started); assert.equal(r.host, 'h.example');
  assert.equal(path.basename(mgr.items.get(id).path), 'v1.2 pack');
  assert.equal(mgr.payload().items.length, 1, 'one entry, not two');
  assert.equal(await mgr.open(id), 'opened'); assert.equal(shell.opened.pop(), mgr.items.get(id).path);   // opens the folder
  mgr.show(id); assert.equal(shell.shown.pop(), mgr.items.get(id).path);
  // saved, and still a folder after a restart
  const again = new DownloadManager({ store: new Store(store.file), dir: mgr.dir, shell });
  const back = again.payload().items.find(i => i.id === id);
  assert.equal(back.isDir, true); assert.equal(back.name, 'v1.2 pack'); assert.equal(back.extractedFrom, 'v1.2 pack.zip');
});

test('a folder entry can be renamed (a dot is not an extension) and deleted to the bin', async () => {
  const { mgr, shell, id, row } = await zipped();
  await mgr.extract(id); await mgr.trashZip(id);
  const dir = path.dirname(mgr.items.get(id).path);
  assert.equal(uniquePath(dir, 'v1.2', p => p === path.join(dir, 'v1.2'), true), path.join(dir, 'v1.2 (1)'));
  assert.equal(mgr.rename(id, 'Project v2'), 'Project v2');
  assert.ok(fs.existsSync(path.join(dir, 'Project v2', 'a.txt')) && !fs.existsSync(path.join(dir, 'v1.2 pack')));
  assert.equal(row().name, 'Project v2');
  const name = await mgr.deleteFile(id);
  assert.equal(name, 'Project v2'); assert.equal(shell.trashed.pop(), path.join(dir, 'Project v2')); assert.equal(mgr.items.has(id), false);
});

test('opening the folder twice or deleting the zip without a folder keeps the old behaviour', async () => {
  const { mgr, shell, id, row, rec } = await zipped();
  await mgr.trashZip(id);                                   // never extracted: no folder to point at
  assert.equal(row().missing, true); assert.equal(row().isDir, false);
  assert.equal(fs.existsSync(rec.path), false);
});

test('dirBytes adds up a folder', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-db-')); fs.mkdirSync(path.join(d, 'x')); fs.writeFileSync(path.join(d, 'a'), '123'); fs.writeFileSync(path.join(d, 'x', 'b'), '45');
  assert.equal(await dirBytes(d), 5);
});

test('the Downloads panel treats a folder entry as a folder (icon, no drag, its own text) and the app refuses to drag one', () => {
  const ui = read('src/ui/downloads.js'), main = read('src/main.js');
  assert.ok(ui.includes("class: 'tile folder'") && ui.includes('!d.isDir;') && ui.includes("'Folder'") && ui.includes('Delete the folder'));
  assert.ok(main.includes('if (r.isDir) throw new Error(\'A folder cannot be dragged'));
  assert.ok(read('src/downloads.js').includes('await this._becomeFolder(r)'));
});

test('Load all: a button left of Back, one channel, one at a time, only accounts that are not loaded', () => {
  const ui = read('src/ui/ui.js'), main = read('src/main.js'), pre = read('src/preload.js');
  assert.ok(ui.indexOf("id: 'loadall'") > 0 && ui.indexOf("id: 'loadall'") < ui.indexOf('step(-1,'), 'the button comes before Back');
  assert.ok(ui.includes("call('tab:loadall', ws.id)"));
  assert.ok(pre.includes("'tab:loadall'") && main.includes("handle('tab:loadall'"));
  assert.ok(main.includes("s.status === 'assigned' && !views.has(s.id)"), 'accounts already open are left alone');
  assert.ok(main.includes('await new Promise(r => setTimeout(r, 1000))'), 'staggered');
  assert.ok(main.includes('loadedAt.get(s.id)'), 'counted as just used so memory freeing does not undo it');
  assert.ok(main.includes('loadAll: loadAllBusy'));
});

test('clock helpers: saved and shown as a time of day', () => {
  const now = new Date(2026, 10, 30, 21, 40, 0).getTime();
  assert.equal(Alarm.hm(new Date(2026, 10, 30, 7, 5).getTime()), '07:05');
  assert.equal(Alarm.fmt('15:30', true), '3:30 pm'); assert.equal(Alarm.fmt('00:05', true), '12:05 am'); assert.equal(Alarm.fmt('12:00', true), '12:00 pm'); assert.equal(Alarm.fmt('15:30', false), '15:30');
  assert.deepEqual(Alarm.suggest(now), { h: 22, m: 5 });                       // 25 minutes on, to the next 5
  assert.equal(Alarm.dayWord(Alarm.atOf('22:00', now), now), 'today'); assert.equal(Alarm.dayWord(Alarm.atOf('08:00', now), now), 'tomorrow');
});
test('Reuse list: newest first, no repeats, damaged entries dropped, at most 6, and an alarm with a time is remembered', async () => {
  const e = (clock, color = null, sound = false) => ({ clock, color, sound });
  let l = [];
  for (const c of ['09:00', '10:00', '09:00', '11:00', '12:00', '13:00', '14:00', '15:00']) l = Alarm.pushRecent(l, e(c));
  assert.equal(l.length, 6); assert.equal(l[0].clock, '15:00'); assert.equal(l.filter(x => x.clock === '10:00').length, 0, 'the oldest fell off'); assert.equal(l[5].clock, '09:00', 'a repeat moves to the front, not twice');
  assert.deepEqual(Alarm.pushRecent([e('09:00')], e('09:00')).length, 1);
  assert.equal(Alarm.pushRecent([e('09:00')], e('09:00', '#e5484d')).length, 2, 'a different colour is a different alarm');
  assert.deepEqual(Alarm.cleanRecent([{ clock: '25:00' }, null, { clock: '07:30', color: 'red', sound: 'yes' }]), [{ clock: '07:30', color: null, sound: false }]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-rc-')), 'm.json'), st = new Store(f);
  st.setSettings({ recentAlarms: [{ clock: '08:15', color: '#30a46c', sound: true }, { clock: 'bad' }] });
  assert.deepEqual(new Store(f).data.ui.recentAlarms, [{ clock: '08:15', color: '#30a46c', sound: true }]);
  assert.ok(read('src/main.js').includes('recentAlarms: Alarm.pushRecent('));
});
test('the alarm overlay: No time / In / At, a time picker, Reuse list, saved as a time, and the new name', () => {
  const ui = read('src/ui/ui.js'), main = read('src/main.js');
  for (const a of ["['none', 'No time']", "['in', 'In']", "['at', 'At']", "class: 'timebox'", "'Reuse an alarm'", 'Alarm.use12h()', "`Alarm: ${s.label}`"]) assert.ok(ui.includes(a), a);
  assert.ok(ui.includes('const start = live ? Alarm.clockOf(cur.at)'), 'an existing alarm is shown as its time, not as minutes left');
  assert.ok(main.includes("'Alarm…'") && main.includes("label: 'Highlight', submenu"));
  assert.ok(!/Alarm and colour/.test(ui + main + read('src/ui/settingsindex.js')), 'the old name is gone');
});
