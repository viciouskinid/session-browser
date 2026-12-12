'use strict';
// The colour behind CPU and RAM beside the address bar. No colour at all while the computer has plenty of room; a pale yellow starts
// to show from 30% and it deepens through orange to solid red as the computer runs out of room (100%).
// heat(load, base): load 0-100 (whole computer); base {r,g,b} is the colour behind the readout, so the text colour can be chosen
// to stay readable on the blend. Returns { bg, fg, alpha }. fg is '' (keep the theme's text colour) while the tint is faint.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Heat = factory(); })(this, function () {
  const START = 30;   // percent of load where the colour begins
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  function hslToRgb(h, s, l) {
    s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return { r: Math.round(255 * f(0)), g: Math.round(255 * f(8)), b: Math.round(255 * f(4)) };
  }
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (top, a, base) => ({ r: Math.round(top.r * a + base.r * (1 - a)), g: Math.round(top.g * a + base.g * (1 - a)), b: Math.round(top.b * a + base.b * (1 - a)) });

  function heat(load, base) {
    const t = clamp((Number(load) - START) / (100 - START), 0, 1);
    if (!(t > 0)) return { bg: 'transparent', fg: '', alpha: 0 };
    const hue = Math.round(52 * (1 - t)), light = Math.round(52 - 12 * t), alpha = Math.round(1000 * Math.pow(t, 0.85)) / 1000;
    const rgb = hslToRgb(hue, 90, light), bg = `hsl(${hue} 90% ${light}% / ${alpha})`;
    if (alpha < 0.3) return { bg, fg: '', alpha };
    const blend = over(rgb, alpha, base || { r: 255, g: 255, b: 255 }), black = { r: 0, g: 0, b: 0 }, white = { r: 255, g: 255, b: 255 };
    return { bg, fg: contrast(black, blend) >= contrast(white, blend) ? '#000' : '#fff', alpha };
  }
  return { heat, contrast, over, hslToRgb, START };
});
