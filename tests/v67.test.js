'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), { EventEmitter } = require('events');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../src/explorer'), { DownloadManager } = require('../src/downloads');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb67-'));
const get = (port, p, headers = {}) => new Promise(res => { const q = http.request({ host: '127.0.0.1', port, path: p, headers, agent: false }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res({ status: r.statusCode, body: b, type: r.headers['content-type'] })); }); q.on('error', () => res({ status: 0 })); q.end(); });

test('v67: explorer rename: one plain name, never overwrites, stays in the folder', () => {
  const d = tmp(); fs.mkdirSync(path.join(d, 'sub')); fs.writeFileSync(path.join(d, 'a.txt'), '1'); fs.writeFileSync(path.join(d, 'b.txt'), '2'); fs.writeFileSync(path.join(d, 'sub', 'in.txt'), 'i');
  const root = E.openRoot(d);
  assert.deepEqual(E.rename(root, 'a.txt', 'c.txt'), { name: 'c.txt', rel: 'c.txt' }); assert.ok(fs.existsSync(path.join(d, 'c.txt')) && !fs.existsSync(path.join(d, 'a.txt')));
  assert.deepEqual(E.rename(root, 'sub/in.txt', 'out.txt'), { name: 'out.txt', rel: 'sub/out.txt' });
  assert.deepEqual(E.rename(root, 'sub', 'dir2'), { name: 'dir2', rel: 'dir2' }); assert.ok(fs.existsSync(path.join(d, 'dir2', 'out.txt')));
  assert.throws(() => E.rename(root, 'c.txt', 'b.txt'), /already used/); assert.equal(fs.readFileSync(path.join(d, 'b.txt'), 'utf8'), '2');
  for (const bad of ['', '  ', '.', '..', '../x', 'a/b', 'a\\b', 'x\0y']) assert.throws(() => E.rename(root, 'c.txt', bad), /not allowed/, JSON.stringify(bad));
  assert.throws(() => E.rename(root, '', 'x'), /renamed from the download list|gone|outside|allowed/); assert.throws(() => E.rename(root, '../c.txt', 'y'), /not allowed/);
  assert.throws(() => E.rename(root, 'c.txt', 'x'.repeat(200)), /too long/);
  assert.equal(E.rename(root, 'c.txt', 'c.txt').name, 'c.txt');   // same name: nothing happens
});
test('v67: the HTML server serves only the opened folder, to the right Host and token, read-only', async () => {
  const d = tmp(), sec = path.join(path.dirname(d), 'sb67-secret.txt'); fs.mkdirSync(path.join(d, 'sub')); fs.writeFileSync(path.join(d, 'p.html'), '<h1>hi</h1>'); fs.writeFileSync(path.join(d, 's.css'), 'x{}'); fs.writeFileSync(path.join(d, 'sub', 'index.html'), 'idx'); fs.writeFileSync(sec, 'secret');
  const site = require('../src/localsite').create(), root = E.openRoot(d);
  const u = new URL(await site.urlFor(root, 'p.html')), port = +u.port, tok = u.pathname.split('/')[1];
  assert.match(u.pathname, /^\/[0-9a-f]{32}\/p\.html$/); assert.equal(u.hostname, '127.0.0.1');
  assert.equal((await site.urlFor(root, 's.css')).split('/')[3], tok, 'one token per folder');
  try {
    const a = await get(port, u.pathname, { Host: `127.0.0.1:${port}` }); assert.equal(a.status, 200); assert.equal(a.body, '<h1>hi</h1>'); assert.match(a.type, /text\/html/);
    assert.equal((await get(port, `/${tok}/s.css`)).body, 'x{}'); assert.equal((await get(port, `/${tok}/sub/`)).body, 'idx');
    assert.equal((await get(port, `/${'0'.repeat(32)}/p.html`)).status, 404, 'wrong token');
    assert.equal((await get(port, u.pathname, { Host: 'evil.test' })).status, 404, 'wrong Host');
    for (const p of ['%2e%2e/sb67-secret.txt', '..%2fsb67-secret.txt', '%2e%2e%2f%2e%2e%2fetc%2fpasswd', 'nothere.txt', '%00']) assert.equal((await get(port, `/${tok}/${p}`)).status, 404, p);
    const post = await new Promise(res => { const q = http.request({ host: '127.0.0.1', port, path: u.pathname, method: 'POST', agent: false }, r => { r.resume(); res(r.statusCode); }); q.end(); }); assert.equal(post, 405);
  } finally { site.stop(); fs.rmSync(sec, { force: true }); }
});
test('v67: a download remembers the account and page it started from (page without query or fragment)', () => {
  const d = tmp(), saved = [], store = { data: { ui: {}, downloads: [] }, upsertDownload: r => saved.push(r) };
  const wc = { id: 7 }, m = new DownloadManager({ store, dir: d, shell: {}, sourceOf: w => (w === wc ? { sessionId: 'sess-1', page: 'https://site.test/inbox/list?token=SECRET#frag' } : null) });
  const mk = n => { const it = new EventEmitter(); Object.assign(it, { getFilename: () => n, getURL: () => 'https://cdn.test/f', getTotalBytes: () => 1, getReceivedBytes: () => 1, isPaused: () => false, canResume: () => false, setSavePath() {} }); return it; };
  const a = m.add(mk('a.txt'), wc); assert.equal(a.sessionId, 'sess-1'); assert.equal(a.page, 'https://site.test/inbox/list');
  const b = m.add(mk('b.txt'), { id: 8 }); assert.equal(b.sessionId, undefined); const c = m.add(mk('c.txt')); assert.equal(c.sessionId, undefined);   // an unknown view or none: nothing recorded
  const m2 = new DownloadManager({ store, dir: d, shell: {} }); assert.doesNotThrow(() => m2.add(mk('d.txt'), wc));   // no sourceOf: fine
  const keep = saved.find(x => x.id === a.id) || null;   // the saved record carries both fields (plain())
  const done = mk('e.txt'); const e = m.add(done, wc); fs.writeFileSync(e.path, 'x'); done.emit('done', {}, 'completed');
  const last = saved.filter(x => x.id === e.id).pop(); assert.equal(last.sessionId, 'sess-1'); assert.equal(last.page, 'https://site.test/inbox/list'); assert.ok(!JSON.stringify(last).includes('SECRET'));
});
test('v67: wiring: channels, handlers, click behaviour, menus, extract does not open by itself', () => {
  const pre = read('src/preload.js'), main = read('src/main.js'), ui = read('src/ui/explorer.js'), dls = read('src/ui/downloads.js');
  for (const ch of ['ex:openhtml', 'ex:rename']) { assert.ok(pre.includes(`'${ch}'`), ch); assert.match(main, new RegExp(`handle\\('${ch}'.*dl\\);`), ch); assert.match(ch, /^[a-z]+:[A-Za-z]+$/); }
  for (const ev of ['dl-explore', 'ex-view', 'ex-rename']) assert.ok(pre.includes(`'${ev}'`), ev);
  assert.match(main, /if \(!first && !deleteAfter\) return exploreInPanel\(id\);/, 'v77: unzipping never opens the system file manager');
  assert.match(main, /label: 'Open in the system file manager'/); assert.match(main, /label: 'Explore here'/); assert.match(main, /label: 'View here \(text or picture\)'/); assert.match(main, /label: 'Open in a new tab'/); assert.match(main, /label: 'Rename…', click: \(\) => tellPanel\('ex-rename'/);
  assert.match(main, /Go to that account's tab/); assert.match(main, /Open its page in that account/); assert.match(main, /Copy the page address/); assert.match(main, /Source account not recorded/);
  assert.match(main, /\.\.\.sourceItems\(r\),\n    \];/); assert.match(main, /\.\.\.\(src \? sourceItems\(src\) : \[\]\)/);
  assert.match(dls, /d\.isDir \? exploreOpen\(d\.id\) : act\(/); assert.match(dls, /sb\.on\('dl-explore'/);
  assert.match(ui, /exLaunch\(join\(ex\.rel, e\.name\)\)/); assert.ok(!/exOpenFile/.test(ui)); assert.match(ui, /key === 'F2'/); assert.match(ui, /sb\.on\('ex-view'/);
  assert.match(read('src/downloads.js'), /sessionId: r\.sessionId \|\| null, page: r\.page \|\| null/);
  assert.match(read('src/downloads.js'), /ses\.on\('will-download', \(_e, item, wc\) => this\.add\(item, wc\)\)/);
});
