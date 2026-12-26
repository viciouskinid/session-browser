'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), { EventEmitter } = require('events');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const T = require('../src/traffic'), { DownloadManager } = require('../src/downloads');

test('v69: values are replaced unless they are clearly protocol words', () => {
  const out = T.redactValue({ type: 'message', role: 'assistant', status: 'my private status text', title: 'Tax', who: 'a@b.co', id: '0b7c1c1e-1111-2222-3333-444455556666', password: 'x', access_token: 'y', max_tokens: 1000, phone: 61400000000, when: '2026-01-02T03:04:05Z', ok: true, list: [1, 2, 3, 4, 5], auth: { a: 'b' } });
  assert.equal(out.type, 'message'); assert.equal(out.role, 'assistant'); assert.equal(out.status, '<text 22 chars>'); assert.equal(out.title, '<text 3 chars>'); assert.equal(out.who, '<email>'); assert.equal(out.id, '<uuid>');
  assert.equal(out.password, '<secret>'); assert.equal(out.access_token, '<secret>'); assert.equal(out.max_tokens, 1000); assert.equal(out.phone, '<number>'); assert.equal(out.when, '<date>'); assert.equal(out.ok, true); assert.equal(out.auth, '<secret>');
  assert.deepEqual(out.list, [1, 2, 3, '<2 more items>']);
  assert.deepEqual(Object.keys(T.redactValue({ 'me@x.com': 1, 'My secret chat': 2, '123456': 3 })), ['<id>', '<email>', '<key>']);   // (number-like keys come first in JavaScript)
});
test('v69: addresses lose ids, names, query values and the fragment', () => {
  const u = T.redactUrl('https://x.test/api/organizations/0b7c1c1e-1111-2222-3333-444455556666/users/jsmith/chats/8812?q=private words&limit=30&token=abc#frag');
  assert.equal(u, 'https://x.test/api/organizations/{uuid}/users/{name}/chats/{id}?q=<text 13 chars>&limit=30&token=<secret>');
});
test('v69: event streams keep one of each kind of event; forms, sockets and other bodies are redacted', () => {
  const sse = Array.from({ length: 200 }, (_, i) => `event: delta\ndata: {"type":"delta","text":"secret ${i}"}\n`).join('\n') + '\nevent: stop\ndata: {"type":"stop"}\n\ndata: [DONE]\n';
  const r = T.parseBody(sse, 'text/event-stream').eventStream;
  assert.ok(r.includes('event: delta') && r.includes('event: stop') && r.includes('data: [DONE]') && r.includes('<199 more events like these>'), r.join('\n'));
  assert.ok(!JSON.stringify(r).includes('secret '));
  assert.ok(!JSON.stringify(T.parseBody('email=a%40b.co&note=private', 'application/x-www-form-urlencoded')).includes('private'));
  assert.ok(!JSON.stringify(T.parseBody('<html>private</html>', 'text/html')).includes('private'));   // (v70 keeps only built-in JSON)
  assert.equal(T.parseBody('private', 'text/plain'), '<text/plain 7 chars>');
  assert.deepEqual(T.redactFrame('42["msg",{"body":"private"}]', 1), { prefix: '42', body: ['msg', { body: '<text 7 chars>' }] });
  assert.equal(T.redactFrame('private words', 1), '<text 13 chars>'); assert.match(T.redactFrame('AAAA', 2), /binary/);
});
test('v69: the recorder drops sign-in headers, leaves the debugger as it found it, and groups the export', async () => {
  const dbg = new EventEmitter(); let attached = false;
  Object.assign(dbg, { isAttached: () => attached, attach: () => { attached = true; }, detach: () => { attached = false; }, sendCommand: async m => m === 'Network.getResponseBody' ? { body: '{"items":[{"name":"PRIVATE"}]}' } : {} });
  const wc = Object.assign(new EventEmitter(), { debugger: dbg, isDestroyed: () => false });
  const rec = T.create({ settings: () => ({ hideSite: false }) }); assert.throws(() => rec.exportText(), /Nothing/);
  await rec.start(wc, 's1', 'https://x.test/'); assert.equal(rec.recordingSession(), 's1'); await assert.rejects(rec.start(wc, 's2', 'https://x.test/'), /Already/);
  const say = (m, p) => dbg.emit('message', {}, m, p), tick = () => new Promise(r => setImmediate(r));
  for (const id of ['1', '2']) {
    say('Network.requestWillBeSent', { requestId: id, type: 'Fetch', request: { url: `https://x.test/api/items/${id}`, method: 'GET', headers: { Cookie: 'C=1', Authorization: 'Bearer z', 'X-Csrf-Token': 't', Accept: 'application/json' } } });
    say('Network.responseReceived', { requestId: id, response: { status: 200, mimeType: 'application/json', headers: { 'Set-Cookie': 'a=b' } } });
    say('Network.loadingFinished', { requestId: id }); await tick();
  }
  say('Network.requestWillBeSent', { requestId: '3', type: 'Image', request: { url: 'https://x.test/a.png', method: 'GET', headers: {} } });
  const d = rec.detail(rec.list('').rows[0].n); assert.deepEqual(Object.keys(d.reqHeaders), ['Accept']); assert.deepEqual(d.resHeaders, {});
  assert.equal(rec.list('').total, 2); assert.equal(rec.list('private').matches, 2);
  const out = rec.exportText(); assert.match(out, /## GET https:\/\/x\.test\/api\/items\/\{id\}/); assert.match(out, /Seen 2 time/); assert.ok(!out.includes('PRIVATE') && !/Bearer|C=1/.test(out));
  rec.stop(); assert.equal(attached, false); assert.equal(rec.recordingSession(), null); assert.equal(dbg.listenerCount('message'), 0);
  attached = true; await rec.start(wc, 's1', 'https://x.test/'); rec.stop(); assert.equal(attached, true, 'a debugger somebody else attached stays attached');
  rec.clear(); assert.equal(rec.list('').total, 0);
});
test('v69: the export file is saved without overwriting, and the app is wired up', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sb69-')), m = new DownloadManager({ store: { data: { ui: {}, downloads: [] }, upsertDownload() {} }, dir: d, shell: {} });
  assert.equal(m.addText('traffic x.test.md', 'one').name, 'traffic x.test.md'); assert.equal(m.addText('traffic x.test.md', 'two').name, 'traffic x.test (1).md');
  assert.equal(fs.readFileSync(path.join(d, 'traffic x.test.md'), 'utf8'), 'one');
  const pre = read('src/preload.js'), main = read('src/main.js');
  for (const c of ['start', 'stop', 'clear', 'list', 'detail', 'export', 'copy', 'save']) { assert.ok(pre.includes(`'tr:${c}'`), c); assert.match(main, new RegExp(`handle\\('tr:${c}',`)); }
  assert.match(main, /traffic\.recordingSession\(\) === id\) return false/); assert.match(main, /traffic\.recordingSession\(\) === s\.id \|\|/);
  assert.ok(!/innerHTML/.test(read('src/ui/traffic.js')));
});
