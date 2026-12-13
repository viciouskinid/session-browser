'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const { Store } = require('../src/store');
const dd = require('../src/devdock');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const mk = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb55-')), 's.json'));

test('v55: the ten panels map to DevTools tab ids both ways', () => {
  assert.equal(dd.PANELS.length, 10);
  assert.equal(dd.tabIdOf('performance'), 'timeline'); assert.equal(dd.railIdOf('chrome-recorder'), 'recorder'); assert.equal(dd.tabIdOf('nope'), null);
});
test('v55: the scripts run inside DevTools and are valid JavaScript', () => {
  for (const s of [dd.probe(), dd.tabScript('console'), dd.buttonScript(dd.BUTTONS.inspect)]) assert.doesNotThrow(() => new Function('return ' + s));
  assert.match(dd.tabScript('na"me'), /tab-" \+ "name"|name/);   // a tab id can only hold letters and dashes
  assert.doesNotMatch(dd.tabScript('a");alert(1);("'), /alert\(1\);\(/);
});
test('v55: developer console settings are validated and saved', () => {
  const s = mk(); s.setSettings({ devDock: 'window', devWidth: 99999 });
  assert.equal(s.data.ui.devDock, 'window'); assert.equal(s.data.ui.devWidth, 1000);
  s.setSettings({ devDock: 'sideways', devWidth: 10 }); assert.equal(s.data.ui.devDock, 'window'); assert.equal(s.data.ui.devWidth, 360);
});
test('v55: the new channels are allowed by the preload and handled in main', () => {
  for (const c of ['dev:panel', 'dev:undock', 'dev:close', 'layout:dev']) { assert.ok(src('preload.js').includes(`'${c}'`), c); assert.ok(src('main.js').includes(`handle('${c}'`), c); }
  assert.ok(src('preload.js').includes("'dev-state'"));
});
test('v55: the dock shares the strip with the side panel, and F12 follows the setting', () => {
  const m = src('main.js');
  assert.match(m, /const rightW = \(\) => panelOpen \? panelW\(\) : dev \? devW\(\) : 0/);
  assert.match(m, /function showPanel\(tab\) \{\n  if \(dev\) closeDevDock\(\)/);
  assert.match(m, /\(store\.data\.ui\.devDock \|\| 'dock'\) === 'dock'\) openDevDock\(\)/);
});
test('v55: the setting row exists on the General page', () => {
  assert.match(src('ui/settings.js'), /'data-sid': 'devDock'/); assert.match(src('ui/settings.js'), /takeIds\(k, \['home', 'engine', 'sameSiteOpen', 'devDock'/);
  assert.match(src('ui/settingsindex.js'), /id: 'devDock', cat: 'general'/);
});
test('v55: the icon column page keeps to the CSP (no inline script or style)', () => {
  const h = src('ui/devrail.html'); assert.doesNotMatch(h, /<script>|style=/); assert.match(h, /script-src 'self'/);
  const j = src('ui/devrail.js'); assert.doesNotMatch(j, /new Date\(|innerHTML/);
  for (const k of ['elements', 'console', 'sources', 'network', 'performance', 'memory', 'application', 'security', 'lighthouse', 'recorder', 'inspect', 'device', 'settings', 'undock', 'close']) assert.match(j, new RegExp(`\\b${k}: '`), k);
});
