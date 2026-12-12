'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { heat, contrast, over, hslToRgb } = require('../src/ui/heat.js');
const { ago } = require('../src/ui/ago.js');

test('the heat colour is invisible while there is room, and solid red when there is none', () => {
  for (const n of [0, 10, 29, 30]) assert.deepEqual(heat(n), { bg: 'transparent', fg: '', alpha: 0 });
  assert.ok(heat(31).alpha > 0 && heat(31).alpha < 0.1);
  assert.equal(heat(100).alpha, 1);
  assert.match(heat(100).bg, /^hsl\(0 /);
  assert.deepEqual(heat(-5), heat(0)); assert.deepEqual(heat(250), heat(100)); assert.deepEqual(heat(NaN), heat(0));
});
test('it only ever gets stronger and redder as load rises', () => {
  let a = 0, hue = 999;
  for (let n = 0; n <= 100; n++) { const h = heat(n), m = /hsl\((\d+) /.exec(h.bg); assert.ok(h.alpha >= a, 'alpha ' + n); a = h.alpha; if (m) { assert.ok(+m[1] <= hue, 'hue ' + n); hue = +m[1]; } }
});
test('the text stays readable on the blend, on a light and on a dark toolbar', () => {
  const light = { base: { r: 245, g: 247, b: 250 }, ink: { r: 24, g: 32, b: 44 } }, dark = { base: { r: 23, g: 29, b: 38 }, ink: { r: 230, g: 235, b: 242 } };
  for (const { base, ink } of [light, dark]) for (let n = 0; n <= 100; n++) {
    const h = heat(n, base); if (!h.alpha) continue;
    const rgb = hslToRgb(...(/hsl\((\d+) (\d+)% (\d+)%/.exec(h.bg).slice(1).map(Number))), blend = over(rgb, h.alpha, base);
    const fg = h.fg === '' ? ink : h.fg === '#000' ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
    assert.ok(contrast(fg, blend) >= 4.5, `${n}% on ${base.r}: ${contrast(fg, blend).toFixed(2)}`);
  }
});
test('time since last used reads in plain words', () => {
  const now = 1e12, min = 60000;
  assert.equal(ago(0, now), 'no use recorded yet'); assert.equal(ago(undefined, now), 'no use recorded yet');
  assert.equal(ago(now - 20000, now), 'less than a minute ago'); assert.equal(ago(now + 5000, now), 'less than a minute ago');
  assert.equal(ago(now - 5 * min, now), '5 min ago'); assert.equal(ago(now - 90 * min, now), '1 hr 30 min ago');
  assert.equal(ago(now - 3 * 60 * min, now), '3 hr ago'); assert.equal(ago(now - 24 * 60 * min, now), '1 day ago'); assert.equal(ago(now - 4 * 24 * 60 * min, now), '4 days ago');
});
