'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const grab = require('../src/grab');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
function fake() {
  const calls = [], win = { isDestroyed: () => false, isFocused: () => false, setFocusable: v => calls.push(['focusable', v]), setSkipTaskbar: v => calls.push(['skip', v]) };
  return { calls, win };
}
test('the taskbar button is asked for again after the window is made unfocusable', () => {
  const { calls, win } = fake(), g = grab.create(() => win, 'win32');
  g(true); g(false);
  assert.deepStrictEqual(calls, [['focusable', false], ['skip', false], ['focusable', true], ['skip', false]]);
});
test('a second enter without a leave does not cancel the safety timer', async () => {
  const { calls, win } = fake(), g = grab.create(() => win, 'win32', 30);
  g(true); g(true);
  await new Promise(r => setTimeout(r, 80));
  assert.deepStrictEqual(calls.filter(c => c[0] === 'focusable').map(c => c[1]), [false, true]);
});
test('other systems are left alone', () => { const { calls, win } = fake(), g = grab.create(() => win, 'linux'); g(true); g(false); assert.strictEqual(calls.length, 0); });
test('the version shown is the build number', () => {
  assert.match(require('../package.json').version, /^\d+\.0\.0$/);
  assert.match(src('ui/settings.js'), /'v' \+ S\.appVersion\.split/);
  assert.match(src('workertap.js'), /'worklet'/);
});
