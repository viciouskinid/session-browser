'use strict';
// The rail hover effect (v60): the name comes out of the icon. The icon stays exactly where it is and only the hovered button's background grows to the
// right, over whatever is beside the rail, to hold the name; it slides back in when the pointer leaves. One script for every rail: the developer
// console's icon column and the collapsed accounts column (the hovered account's card). A plain script for a page (window.RailHover), and a module for tests.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.RailHover = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  const reduced = () => { try { return !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; } };
  const MS = 150;

  // Make `el` grow (or shrink) from one width to another. The CSS gives the element `transition: width`; this sets the start width, then the end width a frame later.
  function slide(el, from, to) {
    el.style.width = from + 'px';
    if (reduced() || from === to) { el.style.width = to + 'px'; return; }
    void el.offsetWidth;                                   // the start width is drawn before the end width is set
    requestAnimationFrame(() => { el.style.width = to + 'px'; });
  }

  // Natural width of a button once its name is showing.
  function natural(b) { const w = b.style.width; b.style.width = 'auto'; const n = Math.ceil(b.getBoundingClientRect().width); b.style.width = w; return n; }

  // attach(buttons, { base, max, widen, delay }):  base = the closed width in px; max = widest a grown button may be;
  //   widen(px) is called with how far from the left edge the grown button reaches (0 when closed): the host widens its see-through window to fit.
  // Moving from one button to the next does not flicker: the closing waits `delay` ms and is cancelled by the next button opening.
  function attach(buttons, opts) {
    const o = Object.assign({ base: 34, max: 260, delay: 90, widen() {} }, opts || {});
    let cur = null, timer = 0, sent = -1, settle = 0;
    const send = w => { if (w !== sent) { sent = w; o.widen(w); } };
    const collapse = (b, quick) => {
      b.classList.remove('grown'); clearTimeout(settle);
      const done = () => { b.classList.remove('ext'); b.style.width = ''; };
      if (quick || reduced()) { done(); return; }
      b.style.width = o.base + 'px'; settle = setTimeout(done, MS + 20);
    };
    const open = b => {
      if (b.disabled) return; clearTimeout(timer); clearTimeout(settle);
      if (cur && cur !== b) collapse(cur, true);
      if (cur === b && b.classList.contains('grown')) return;
      cur = b; b.classList.add('ext');                      // the name is now in the button; measure it
      const to = Math.min(o.max, natural(b)), left = b.getBoundingClientRect().left;
      send(Math.ceil(left + to + 8));                       // the window is wide enough before the button grows into it
      b.classList.add('grown'); slide(b, o.base, to);
    };
    const close = b => { timer = setTimeout(() => { if (cur !== b) return; collapse(b, false); cur = null; setTimeout(() => { if (!cur) send(0); }, reduced() ? 0 : MS + 20); }, o.delay); };
    for (const b of buttons) {
      b.addEventListener('pointerenter', () => open(b)); b.addEventListener('pointerleave', () => close(b));
      b.addEventListener('focus', () => open(b)); b.addEventListener('blur', () => close(b));
    }
    document.addEventListener('pointerleave', () => { clearTimeout(timer); if (cur) collapse(cur, true); cur = null; send(0); });
    return { close: () => { clearTimeout(timer); if (cur) collapse(cur, true); cur = null; send(0); } };
  }
  return { slide, natural, attach, MS };
});
