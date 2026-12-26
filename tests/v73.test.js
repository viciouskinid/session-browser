'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const S = require('../src/sitesave');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('v73: file names made from addresses stay inside the folder and never collide', () => {
  const n = S.namer(), seen = new Set();
  const list = ['https://a.test/%2e%2e/%2e%2e/etc/passwd', 'https://a.test/a%2F..%2F..%2Fx.js', 'https://a.test/con.png', 'https://a.test/x', 'https://a.test/x/y', 'https://a.test/X', 'https://a.test/i.png?w=1', 'https://a.test/i.png?w=2', 'https://a.test/' + 'long'.repeat(100) + '.css'];
  for (const u of list) {
    const rel = n(u, '');
    assert.match(rel, /^files\//, u); assert.ok(!rel.split('/').some(p => p === '..' || p === '.' || p === ''), rel); assert.ok(rel.length <= 200, rel);
    assert.ok(!seen.has(rel.toLowerCase()), rel); seen.add(rel.toLowerCase());
  }
  assert.match(S.namer()('https://a.test/img', 'image/png'), /img\.png$/);
  assert.match(S.namer()('https://a.test/page.php', 'text/css'), /page\.php\.css$/);
});
test('v73: links point at saved copies, everything else at the website, and nothing in scripts is touched', () => {
  const map = new Map([['https://a.test/s/a.css', 'files/a.test/s/a.css'], ['https://a.test/i.png', 'files/a.test/i.png']]);
  const out = S.rewriteHtml('<base href="/s/"><meta http-equiv="Content-Security-Policy" content="x"><link href="a.css" integrity="sha" crossorigin><img src=/i.png srcset="/i.png 1x, /j.png 2x"><a href="#top">t</a><a href="/next?a=1&amp;b=2">n</a><div style="background:url(\'/i.png\')"></div><script>var s = \'<img src="/i.png">\';</script><style>p{background:url(/i.png)}</style>', 'https://a.test/page', 'index.html', map);
  assert.ok(!/<base|Content-Security|integrity|crossorigin/.test(out), out);
  assert.ok(out.includes('href="files/a.test/s/a.css"') && out.includes('src="files/a.test/i.png"'));
  assert.ok(out.includes('srcset="files/a.test/i.png 1x, https://a.test/j.png 2x"'), out);
  assert.ok(out.includes('href="#top"') && out.includes('href="https://a.test/next?a=1&amp;b=2"'));
  assert.ok(out.includes('var s = \'<img src="/i.png">\';') && out.includes('p{background:url("files/a.test/i.png")}'));
  assert.strictEqual(S.rewriteCss('@import "b.css"; a{b:url(data:x)}', 'https://a.test/s/a.css', 'files/a.test/s/a.css', new Map([['https://a.test/s/b.css', 'files/a.test/s/b.css']])), '@import "b.css"; a{b:url("data:x")}');
});
test('v73: a save is written as a folder with the page as shown and as sent', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb73-')), 'site');
  const got = new Map([['https://a.test/', { type: 'Document', mime: 'text/html', body: Buffer.from('<img src="old.png">') }], ['https://a.test/new.png', { type: 'Image', mime: 'image/png', body: Buffer.from('png') }]]);
  const out = S.write(dir, { got, alias: new Map([['https://a.test/old.png', 'https://a.test/new.png']]), firstDoc: 'https://a.test/', pageUrl: 'https://a.test/', shown: '<img src="/new.png">' });
  assert.strictEqual(out.files, 3);
  for (const f of ['refreshed.html', 'original.html']) assert.strictEqual(fs.readFileSync(path.join(dir, f), 'utf8'), '<img src="files/a.test/new.png">');
  assert.throws(() => S.write(dir, { got, alias: new Map(), firstDoc: '', pageUrl: 'https://a.test/', shown: '' }), /EEXIST/);   // never over an existing folder
});
test('v73: data requests are not saved, and recording and saving do not run together', () => {
  assert.doesNotMatch(/const KEEP = new Set\(\[([^\]]*)\]/.exec(read('src/sitesave.js'))[1], /XHR|Fetch/);
  const m = read('src/main.js');
  assert.match(m, /Stop the site recording first/); assert.match(m, /files are being saved\. Record when that is done/);
});
