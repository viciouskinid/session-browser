'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const S = require('../src/sitesave'), tap = require('../src/workertap'), { DownloadManager } = require('../src/downloads');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb79-'));
const manager = (trashItem, saved = []) => new DownloadManager({ store: { data: { ui: {}, downloads: [] }, upsertDownload: r => saved.push(r) }, dir: tmp(), shell: { trashItem } });
const folder = m => m.addFolder('stuff', d => { fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'a.txt'), 'a'); return { files: 1, bytes: 1 }; });

test('zipping a folder row puts the zip in its place and deletes the folder', async () => {
  const gone = [], saved = [], m = manager(async p => { gone.push(p); fs.rmSync(p, { recursive: true }); }, saved), f = folder(m);
  const out = await m.zipFolder(f.id);
  assert.strictEqual(out.id, f.id); assert.strictEqual(out.kept, false); assert.strictEqual(m.items.size, 1);
  const r = m.items.get(f.id);
  assert.strictEqual(r.name, 'stuff.zip'); assert.ok(!r.isDir && fs.existsSync(r.path));
  assert.deepStrictEqual(gone, [path.join(m.dir, 'stuff')]);
  assert.ok(!('isDir' in saved.at(-1)) && saved.at(-1).name === 'stuff.zip');
});
test('a folder that cannot be deleted stays, with the zip listed beside it', async () => {
  const m = manager(async () => { throw new Error('no bin'); }), f = folder(m), out = await m.zipFolder(f.id);
  assert.strictEqual(out.kept, true); assert.notStrictEqual(out.id, f.id); assert.strictEqual(m.items.size, 2);
  assert.ok(m.items.get(f.id).isDir && fs.existsSync(path.join(m.dir, 'stuff', 'a.txt')));
});
test('every page and frame is saved, and the screens are numbered in order', () => {
  const doc = body => ({ type: 'Document', mime: 'text/html', body: Buffer.from(body) });
  const got = new Map([['http://a.test/', doc('<a href="/duel">d</a><iframe src="http://b.test/game"></iframe>')], ['http://a.test/duel', doc('<p>duel</p>')], ['http://b.test/game', doc('<p>game</p>')]]);
  const dir = path.join(tmp(), 'site');
  const out = S.write(dir, { got, alias: new Map(), firstDoc: 'http://a.test/', pageUrl: 'http://a.test/', shown: '<p>s</p>', clicked: { url: 'http://a.test/', html: '<p>c</p>' },
    screens: [{ url: 'http://a.test/', html: '<p>menu</p>' }, { url: 'http://a.test/', html: '<p>solo</p>', frames: [{ url: 'http://b.test/game', html: '<p>in frame</p>' }] }] });
  assert.strictEqual(out.screens, 2);
  for (const f of ['files/a.test/duel.html', 'files/b.test/game.html', 'screens/01.html', 'screens/02.html', 'screens/02-frame1.html']) assert.ok(fs.existsSync(path.join(dir, ...f.split('/'))), f);
  const first = fs.readFileSync(path.join(dir, 'original.html'), 'utf8');
  assert.ok(first.includes('files/a.test/duel.html') && first.includes('files/b.test/game.html'), first);
});
test('a screen counts as new only when it looks different', () => {
  const a = new Set(['@u', 'div#menu.', 'button#solo.', 'div#x.', 'p#.', '=Solo', 'span#.', 'h1#.', '=Game', 'ul#.']);
  assert.ok(S.alike(a, new Set([...a, 'i#toast.'])) > 0.85);
  assert.ok(S.alike(a, new Set(['@u', 'canvas#board.', 'div#score.'])) < 0.85);
  assert.strictEqual(S.alike(a, new Set([...a].map(x => (x === '@u' ? '@v' : x)))), 0);
});
test('frames from another website are listened to', async () => {
  const sent = [], { EventEmitter } = require('node:events'), dbg = new EventEmitter();
  dbg.sendCommand = async (m, a, sid) => { sent.push([m, sid]); return {}; }; dbg.isAttached = () => true;
  const leave = await tap.join(dbg, async send => send('Network.enable'));
  dbg.emit('message', null, 'Target.attachedToTarget', { sessionId: 'f1', targetInfo: { type: 'iframe' } });
  await new Promise(r => setTimeout(r, 20));
  assert.ok(sent.some(([m, sid]) => m === 'Network.enable' && sid === 'f1')); assert.ok(!sent.some(([m]) => m === 'Target.detachFromTarget'));
  leave();
});
