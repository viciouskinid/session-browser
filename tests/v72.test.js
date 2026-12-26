'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const U = require('../src/uiwatch'), S = require('../src/sitescripts'), T = require('../src/traffic');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const el = (o = {}) => ({ tag: 'div', id: '', testid: '', role: '', type: '', name: '', classes: [], ...o });

test('v72: what the page sends is cut down to known fields', () => {
  assert.deepStrictEqual(U.clean('not json'), []);
  assert.deepStrictEqual(U.clean(JSON.stringify([{ kind: 'evil', chain: [el()] }, { kind: 'added', chain: [] }])), []);
  const [e] = U.clean(JSON.stringify([{ kind: 'added', chain: [el({ tag: 'li"><x', id: 'a'.repeat(500) })], text: 'PRIVATE', extra: 'x' }]));
  assert.strictEqual(e.text, null); assert.strictEqual(e.extra, undefined);
  assert.strictEqual(e.chain[0].tag, 'lix'); assert.strictEqual(e.chain[0].id.length, 80);
});
test('v72: identifiers that look like data are blanked', () => {
  assert.strictEqual(U.ident('send-button'), 'send-button');
  assert.strictEqual(U.ident('msg-0b7c1c1e-1111-2222-3333-444455556666'), 'msg-*');
  assert.strictEqual(U.ident('row_9981234'), 'row_*');
  assert.strictEqual(U.ident('me@private.test'), '*');
  assert.strictEqual(U.ident('My tax plans'), '*');
  assert.strictEqual(U.selector(el({ tag: 'button', testid: 'send', classes: ['x'] })), 'button[data-testid="send"]');
});
test('v72: the timeline puts clicks, requests and screen changes in time order and joins repeats', () => {
  const url = 'https://site.test/api/send';
  const t = U.timeline([{ at: 1100, end: 1400, status: 200, method: 'POST', type: 'Fetch', url, frames: [] }], [
    { at: 1500, kind: 'text', chain: [el({ id: 'out' })], text: 5, count: 3 },
    { at: 1000, kind: 'click', chain: [el({ tag: 'button', testid: 'send' })], count: 1 },
    { at: 1600, kind: 'text', chain: [el({ id: 'out' })], text: 5, count: 2 },
  ], x => x);
  assert.deepStrictEqual(t.split('\n'), ['+0.0s  YOU clicked button[data-testid="send"]', `+0.1s  request POST ${url}`, `+0.4s    reply 200 POST ${url}`, '+0.5s  screen: text changed in div#out <text 5 chars> (x5)']);
});
test('v72: an export with only screen changes still has the timeline and the script notes', () => {
  const out = T.buildExport([], { ui: [{ at: 1, kind: 'click', chain: [el({ tag: 'button' })], count: 1 }] });
  assert.match(out, /## Timeline[\s\S]*YOU clicked button/); assert.match(out, /sb\.panel\(title\)/);
});
test('v72: the watcher never reads what was typed', () => {
  assert.doesNotThrow(() => new Function(U.PAGE_SOURCE));
  assert.doesNotMatch(U.PAGE_SOURCE, /\.value\b(?!s\()/);
});

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb72-')), 'site-scripts.json');
test('v72: a site script is saved off, for one origin, and switched off again when changed', async () => {
  const f = file(), s = S.create(f);
  assert.throws(() => s.put({ site: 'file:///x', code: '1' }), /website address/);
  assert.throws(() => s.put({ site: 'https://a.test', code: 'not js (' }), /mistake/);
  assert.throws(() => s.put({ site: 'https://a.test', code: '  ' }), /Paste/);
  const a = s.put({ site: 'https://a.test/path?q=1', code: 'sb.panel()' });
  assert.strictEqual(a.origin, 'https://a.test'); assert.strictEqual(a.enabled, false);
  const ran = [], wc = url => ({ getURL: () => url, executeJavaScriptInIsolatedWorld: async (w, list) => { ran.push(list[0].code); return 'ok'; } });
  assert.deepStrictEqual(await s.run(wc('https://a.test/')), []);
  s.enable(a.id, true);
  assert.strictEqual((await s.run(wc('https://a.test/x'))).length, 1);
  for (const other of ['https://b.test/', 'https://a.test.evil/', 'http://a.test/', 'about:blank']) assert.deepStrictEqual(await s.run(wc(other)), [], other);
  assert.strictEqual(ran.length, 1);
  assert.strictEqual(S.create(f).list()[0].enabled, true);   // kept across restarts
  assert.strictEqual(s.put({ id: a.id, name: 'n', site: 'https://a.test', code: 'sb.panel()' }).enabled, true);   // renamed only
  assert.strictEqual(s.put({ id: a.id, name: 'n', site: 'https://a.test', code: 'sb.panel(2)' }).enabled, false);
  s.remove(a.id); assert.deepStrictEqual(S.create(f).list(), []);
});
test('v72: scripts run only on account pages, and only the side panel manages them', () => {
  const m = read('src/main.js'), p = read('src/preload.js');
  assert.match(m, /if \(!taskPage\) wc\.on\('dom-ready', \(\) => \{ scripts\(\)\.run\(wc\)/);
  for (const ch of ['ss:list', 'ss:save', 'ss:enable', 'ss:delete', 'tr:timeline', 'ex:zip']) {
    assert.ok(p.includes(`'${ch}'`), ch);
    const at = m.indexOf(`handle('${ch}'`); assert.ok(at > 0, ch);
  }
  for (const line of m.split('\n').filter(l => /^\s*handle\('(ss:list|ss:delete|tr:timeline|ex:zip|ss:save)'/.test(l))) assert.match(line, /dl\);/);
  assert.doesNotMatch(read('src/ui/sitescripts.js'), /innerHTML/);
});
