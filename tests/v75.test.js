'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const E = require('../src/explorer'), site = require('../src/localsite');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb75-')));

test('v75: links in a folder are counted, so a folder holding one is not replaced by its zip', () => {
  const d = tmp(); fs.mkdirSync(path.join(d, 'a')); fs.writeFileSync(path.join(d, 'a', 'f'), 'x');
  assert.strictEqual(E.links(d), 0);
  if (process.platform !== 'win32') { fs.symlinkSync('/etc', path.join(d, 'a', 'l')); assert.strictEqual(E.links(d), 1); }
  assert.match(read('src/main.js'), /if \(links\) return[\s\S]{0,200}shell\.trashItem\(dir\)/);
});
test('v75: a saved site is served with its own paths, only to the tab holding the cookie, and nothing outside it', async () => {
  const d = tmp(), server = site.create();
  fs.mkdirSync(path.join(d, 'files', 'h', 'static'), { recursive: true });
  fs.writeFileSync(path.join(d, 'original.html'), 'PAGE'); fs.writeFileSync(path.join(d, 'files', 'h', 'static', 'a.js'), 'JS');
  fs.writeFileSync(path.join(d, 'site.json'), JSON.stringify({ v: 1, page: '/app/page', files: { '/static/a.js': 'files/h/static/a.js', '/evil': '../../etc/passwd' } }));
  const open = new URL(await server.siteUrl(d));
  const get = (p, headers = {}, method = 'GET') => new Promise((ok, bad) => http.request({ host: '127.0.0.1', port: open.port, path: p, headers, method }, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => ok({ s: r.statusCode, b, h: r.headers })); }).on('error', bad).end());
  const first = await get(open.pathname);
  assert.strictEqual(first.s, 302); assert.strictEqual(first.h.location, '/app/page');
  const cookie = { Cookie: first.h['set-cookie'][0].split(';')[0] };
  assert.strictEqual((await get('/app/page')).s, 404);
  assert.strictEqual((await get('/app/page', cookie)).b, 'PAGE');
  assert.strictEqual((await get('/static/a.js', cookie)).b, 'JS');
  assert.strictEqual((await get('/app/files/h/static/a.js', cookie)).b, 'JS');   // a relative address from the deeper page
  for (const p of ['/evil', '/site.json', '/..%2f..%2fetc/passwd', '/files/..%2f..%2f..%2fetc/passwd', '/nope']) assert.strictEqual((await get(p, cookie)).s, 404, p);
  assert.strictEqual((await get('/app/page', cookie, 'POST')).s, 405);
  assert.strictEqual((await get('/app/page', { ...cookie, Host: 'attacker.test' })).s, 404);
  server.stop();
});
test('v75: a redirected picture the page already held is written once, and a failed save leaves no folder', () => {
  const S = require('../src/sitesave'), dir = path.join(tmp(), 'site'), img = { type: 'Image', mime: 'image/png', body: Buffer.from('p') };
  const got = new Map([['https://a.test/new.png', img], ['https://a.test/old.png', img]]);
  S.write(dir, { got, alias: new Map([['https://a.test/old.png', 'https://a.test/new.png']]), firstDoc: '', pageUrl: 'https://a.test/', shown: '<img src="old.png">', clicked: null });
  assert.strictEqual(fs.readFileSync(path.join(dir, 'refreshed.html'), 'utf8'), '<img src="files/a.test/new.png">');
  assert.match(read('src/downloads.js'), /out = fill\(dir\); \} catch \(e\) \{ fs\.rmSync\(dir/);
});
test('v75: delete and capture are asked for by the panel only, and delete confirms first', () => {
  const m = read('src/main.js'), p = read('src/preload.js');
  for (const c of ['ex:delete', 'site:finish', 'site:cancel', 'site:state', 'site-cap']) assert.ok(p.includes(`'${c}'`), c);
  for (const l of m.split('\n').filter(l => /^\s*handle\('(ex:delete|site:finish|site:cancel|site:state)'/.test(l))) assert.match(l, /dl\);/);
  assert.match(m, /showMessageBox\(win,[\s\S]{0,300}Delete \$\{what\}\?[\s\S]{0,300}if \(ask\.response !== 0\) return/);
});
