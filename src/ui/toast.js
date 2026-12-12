'use strict';
// Top-right popup. Shows fixed text and buttons sent by the app, and reports which button was pressed.
const $ = s => document.querySelector(s);
toast.onShow(p => {
  applyAppearance(p.appearance);
  toast.setId(p.id);
  $('#t').textContent = p.title || (p.buttons && p.buttons.length ? '' : 'Notice');
  $('#b').textContent = p.body || '';
  $('#b').classList.toggle('pre', !!p.pre);   // a definition keeps its line breaks
  $('#btns').replaceChildren(...(p.buttons || []).map(b => {
    if (b.blank) { const ph = document.createElement('span'); ph.className = 'b ib ph'; ph.setAttribute('aria-hidden', 'true'); return ph; }   // keeps the other buttons where they always are
    const e = document.createElement('button');
    e.type = 'button'; e.className = 'b' + (b.primary ? ' primary' : '') + (b.icon ? ' ib' + (b.icon === 'trash' ? ' danger' : '') : ''); e.title = b.label;
    if (b.icon && typeof ICONS === 'object' && ICONS[b.icon]) { e.append(icon(b.icon)); e.setAttribute('aria-label', b.label); } else e.textContent = b.label;   // icon only, same picture as the Downloads panel
    e.addEventListener('click', () => toast.act(b.id));
    return e;
  }));
  const report = () => toast.size(Math.ceil($('#box').getBoundingClientRect().height));
  requestAnimationFrame(report); setTimeout(report, 150);
});
$('#x').addEventListener('click', () => toast.act('dismiss'));
