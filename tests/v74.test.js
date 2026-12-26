'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const L = require('../src/capturelimits'), S = require('../src/sitesave'), { Store } = require('../src/store');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('v74: limits have defaults, accept only the offered sizes, and are raised 4x for one go', () => {
  assert.deepStrictEqual(L.get({}).mb, L.DEFAULTS);
  assert.strictEqual(L.get({ saveFileMB: 7 }).mb.saveFileMB, 150);
  assert.strictEqual(L.get({ saveFileMB: 50 }, L.RAISE).file, 200 * 1048576);
  assert.strictEqual(L.get({ saveTotalMB: 1000 }, L.RAISE).mb.saveTotalMB, 1500);   // never without bound
  const s = Object.create(Store.prototype); s.data = { ui: {} }; s._save = () => {};
  s.setSettings({ captureReplyMB: 8, saveFileMB: 12345 });
  assert.strictEqual(s.data.ui.captureReplyMB, 8); assert.strictEqual(s.data.ui.saveFileMB, undefined);
});
test('v74: a fetched reply is saved when it is a file, not when it is data', () => {
  const t = (url, mime, body) => S.fileType(url, mime, Buffer.from(body));
  assert.strictEqual(t('https://a.test/api/x', 'application/octet-stream', 'glTF....'), 'model/gltf-binary');
  assert.strictEqual(t('https://a.test/api/x', 'application/json', 'glTF....'), 'model/gltf-binary');   // by contents, not by label
  assert.strictEqual(t('https://a.test/s.gltf', 'application/json', '{"asset":{"version":"2.0"},"nodes":[]}'), 'model/gltf+json');
  assert.strictEqual(t('https://a.test/m.obj', 'text/plain', 'v 0 0 0'), 'text/plain');
  for (const [url, mime, body] of [['https://a.test/api/me', 'application/json', '{"a":1}'], ['https://a.test/api/me', 'application/octet-stream', '{"token":"x"}'], ['https://a.test/x.bin', 'application/json', '[1]'], ['https://a.test/api', 'text/plain', 'hello'], ['https://a.test/page', 'text/html', '<p>'], ['https://a.test/api', 'application/x-protobuf', 'abc']]) assert.strictEqual(t(url, mime, body), '', url + ' ' + mime);
});
test('v74: a .gltf cannot name a file outside its models folder', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb74-')), 'site');
  const file = body => ({ type: 'Fetch', mime: 'application/octet-stream', body: Buffer.from(body) });
  const got = new Map([['https://a.test/m/s.gltf', { type: 'Fetch', mime: 'model/gltf+json', body: Buffer.from(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: '../../x.bin' }, { uri: '%2e%2e/y.bin' }, { uri: 'ok.bin' }, { uri: 'https://b.test/z.bin' }] })) }],
    ['https://a.test/x.bin', file('x')], ['https://a.test/y.bin', file('y')], ['https://a.test/m/ok.bin', file('ok')]]);
  const out = S.write(dir, { got, alias: new Map(), firstDoc: '', pageUrl: 'https://a.test/', shown: '<p>' });
  assert.strictEqual(out.models, 1);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'models', 's')).sort(), ['ok.bin', 's.gltf']);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'models')), ['s']);
});
test('v74: the warnings and the one-off increase are wired up', () => {
  const p = read('src/preload.js'), m = read('src/main.js');
  for (const c of ['site:again', 'site-warn']) assert.ok(p.includes(`'${c}'`), c);
  assert.match(m, /saveSite\(CaptureLimits\.RAISE\)/); assert.match(m, /settings: \(\) => store\.data\.ui/); assert.match(m, /if \(factor > 1\) await traffic\.raise\(\)/);
});
