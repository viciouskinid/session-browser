'use strict';
// v81: columns of colours. Only fixed names and the colours sent by the app are shown.
const $ = s => document.querySelector(s);
function choice(name, hex, now) {
  const b = document.createElement('button'), dot = document.createElement('span'), text = document.createElement('span'), tick = document.createElement('span');
  b.type = 'button'; b.className = 'row'; b.setAttribute('aria-pressed', String(hex === now)); b.dataset.hex = hex;
  dot.className = 'dot'; dot.style.background = hex; text.textContent = name; tick.className = 'tick'; tick.textContent = hex === now ? '✓' : '';
  b.append(dot, text, tick); b.addEventListener('click', () => hl.pick({ action: 'colour', hex }));
  return b;
}
function column(title, rows) {
  const col = document.createElement('div'), head = document.createElement('h2');
  col.className = 'col'; col.setAttribute('role', 'group'); col.setAttribute('aria-label', title); head.textContent = title;
  col.append(head, ...rows);
  return col;
}
hl.onData(d => {
  applyAppearance(d.appearance);
  $('#count').textContent = d.title; $('#count').hidden = !d.title;
  // v83: Recent comes first; a colour is called by its name where a column has one
  const names = new Map(d.columns.flatMap(c => c[1].map(([name, hex]) => [hex, name])));
  const none = document.createElement('p'); none.className = 'none'; none.textContent = 'None yet';
  const recent = d.recent.length ? d.recent.map(hex => choice(names.get(hex) || hex.toUpperCase(), hex, d.now)) : [none];
  $('#cols').replaceChildren(column('Recent', recent), ...d.columns.map(([title, list]) => column(title, list.map(([name, hex]) => choice(name, hex, d.now)))));
  requestAnimationFrame(() => { const r = $('#box').getBoundingClientRect(); hl.size({ width: Math.ceil(r.width), height: Math.ceil(r.height) }); });
});
$('#other').addEventListener('click', () => hl.pick({ action: 'other' }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') hl.pick({ action: 'close' }); });
