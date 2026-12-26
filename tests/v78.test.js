'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { EventEmitter } = require('node:events');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const { scrub, baseDomain } = require('../src/scrub.js'), tap = require('../src/workertap.js');

test('the base domain is found', () => {
  for (const [h, b] of [['api.labs.com', 'labs.com'], ['www.shop.com.au', 'shop.com.au'], ['a.b.example.co.uk', 'example.co.uk'], ['me.github.io', 'me.github.io'], ['localhost', 'localhost'], ['127.0.0.1', '127.0.0.1']]) assert.strictEqual(baseDomain(h), b, h);
});
test('the address and the name are taken out; other sites are left', () => {
  const t = scrub('https://api.labs.com/v1 https%3A%2F%2Fwww.Labs.com labs_token myLabsId LABS_KEY syllabs https://cdn.other.net/x', 'https://play.labs.com/game');
  assert.strictEqual(t, 'https://api.site.example/v1 https%3A%2F%2Fwww.site.example site_token mySiteId SITE_KEY syllabs https://cdn.other.net/x');
  assert.strictEqual(scrub('http://127.0.0.1:80/a', 'http://127.0.0.1:80/'), 'http://site.example:80/a');
});
test('a worker is held until recording is on, then let go; leaving turns attaching off', async () => {
  const calls = [], dbg = Object.assign(new EventEmitter(), { isAttached: () => true, sendCommand: async (m, a, s) => { calls.push([m, s || 'page', a]); } });
  const leave = await tap.join(dbg, async send => { await send('Network.enable'); });
  dbg.emit('message', {}, 'Target.attachedToTarget', { sessionId: 'w1', targetInfo: { type: 'worker' } });
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  const order = calls.filter(c => c[1] === 'w1').map(c => c[0]);
  assert.deepStrictEqual(order, ['Network.enable', 'Target.setAutoAttach', 'Runtime.runIfWaitingForDebugger']);
  leave();
  assert.strictEqual(calls.at(-1)[2].autoAttach, false);
  assert.strictEqual(dbg.listenerCount('message'), 0);
});
test('wiring', () => {
  assert.match(src('preload.js'), /'tr:hideSite'/);
  assert.match(src('ui/downloads.html'), /id="trhide" checked/);
  assert.match(src('store.js'), /ui\.hideSite = patch\.hideSite/);
  assert.match(src('traffic.js'), /tap\.join\(dbg/);
  assert.match(src('sitesave.js'), /tap\.join\(dbg/);
});
test('the clock says the time and the page; a task keeps its page name', () => {
  const Tasks = require('../src/ui/tasks.js');
  const t = Tasks.normalizeTask({ steps: [], schedule: { kind: 'daily', time: '09:00' }, url: 'https://a.test/x', title: 'Chats' });
  assert.strictEqual(t.title, 'Chats');
  assert.match(src('ui/ui.js'), /title: taskTip\(s\),/);
  assert.ok(!src('ui/ui.js').includes('A timed action is on for this account'));
});
test('closing the app asks first', () => {
  const m = src('main.js');
  assert.match(m, /win\.on\('close', e => \{ if \(!quitting && !confirmClose\(\)\) e\.preventDefault\(\); \}\)/);
  assert.match(m, /if \(!confirmClose\(\)\) return void e\.preventDefault\(\);/);
  assert.match(m, /message: 'Close Session Browser\?'/);
});
