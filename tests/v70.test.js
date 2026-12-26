'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), { EventEmitter } = require('events');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const T = require('../src/traffic');

test('v70: the export of a page keeps only its built-in JSON data, redacted', () => {
  const html = `<html><head><title>PRIVATE title</title></head><body data-user="PRIVATE"><h1>PRIVATE heading</h1>
    <script id="__NEXT_DATA__" type="application/json">{"props":{"chats":[{"title":"PRIVATE chat","type":"chat"}]}}</script>
    <script>window.__STATE__ = {"email":"me@private.test","csrfToken":"PRIVATE"};</script>
    <script>var secret = "PRIVATE"; go();</script><script src="/a.js"></script></body></html>`;
  const r = T.parseBody(html, 'text/html'), text = JSON.stringify(r);
  assert.ok(!/PRIVATE|private\.test/.test(text), text);
  assert.deepEqual(r.builtInData.map(b => b.name), ['script #__NEXT_DATA__', 'window.__STATE__']);
  assert.equal(r.builtInData[0].data.props.chats[0].type, 'chat'); assert.equal(r.builtInData[1].data.csrfToken, '<secret>');
});
test('v70: Record and reload skips cache and service workers, and puts them back on Stop', async () => {
  const sent = [], dbg = new EventEmitter(); let attached = false;
  Object.assign(dbg, { isAttached: () => attached, attach: () => { attached = true; }, detach: () => { attached = false; }, sendCommand: async (m, a) => { sent.push([m, a]); return {}; } });
  const wc = Object.assign(new EventEmitter(), { debugger: dbg, isDestroyed: () => false }), rec = T.create();
  await rec.start(wc, 's', 'https://x.test/'); assert.ok(!sent.some(s => /Cache|ServiceWorker/.test(s[0]))); rec.stop();
  sent.length = 0; await rec.start(wc, 's', 'https://x.test/', { fresh: true });
  const say = p => dbg.emit('message', {}, 'Network.requestWillBeSent', p);
  say({ requestId: '1', type: 'Document', request: { url: 'https://x.test/a', method: 'GET', headers: {} } });
  say({ requestId: '1', type: 'Document', redirectResponse: { status: 302 }, request: { url: 'https://x.test/b', method: 'GET', headers: {} } });
  assert.deepEqual(rec.list('').rows.map(r => r.status), [302, 0]);
  rec.stop();
  const flags = sent.filter(s => /Cache|ServiceWorker/.test(s[0])).map(s => Object.values(s[1])[0]);
  assert.deepEqual(flags, [true, true, false, false]);
});
test('v70: wiring', () => {
  assert.match(read('src/preload.js'), /'tr:reload'/); assert.match(read('src/main.js'), /handle\('tr:reload', \(\) => trStart\(true\), dl\)/);
  assert.match(read('src/main.js'), /reloadIgnoringCache\(\);\s+\/\/ v70/); assert.match(read('src/ui/downloads.html'), /id="trreload"/); assert.match(read('src/ui/traffic.js'), /tr:reload/);
});
