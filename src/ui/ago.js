'use strict';
// "5 min ago" for the Resources page. t and now are milliseconds. 0 or missing means nothing was recorded.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Ago = factory(); })(this, function () {
  function ago(t, now = Date.now()) {
    t = Number(t); if (!(t > 0)) return 'no use recorded yet';
    const s = Math.max(0, Math.round((now - t) / 1000));
    if (s < 60) return 'less than a minute ago';
    const m = Math.floor(s / 60); if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60); if (h < 24) return h === 1 && m % 60 ? `1 hr ${m % 60} min ago` : `${h} hr ago`;
    const d = Math.floor(h / 24); return d === 1 ? '1 day ago' : `${d} days ago`;
  }
  return { ago };
});
