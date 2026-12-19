'use strict';
// The step recorder's box (v64): a small window above the page that you can drag anywhere. Stop keeps the steps, Discard drops them; while picking, text and keys can be added.
const $ = id => document.getElementById(id);
const call = (ch, ...a) => sb.invoke(ch, ...a);
let last = null;
function report() { requestAnimationFrame(() => call('rec:size', Math.ceil($('box').getBoundingClientRect().height) + 12)); }
sb.on('rec-state', p => {
  if (!p) return; if (p.appearance) applyAppearance(p.appearance);
  const r = p.rec; if (!r) return; last = r;
  $('title').textContent = `${r.pick ? 'Picking' : 'Recording'} ${r.label}`;
  $('msg').textContent = `${r.count} step${r.count === 1 ? '' : 's'}` + (r.skipped ? '. A password box was skipped.' : '') + (r.pick ? '. Clicks on the page are caught by the app; the website gets none of them.' : '');
  const ol = $('steps'); ol.start = Math.max(1, r.count - (r.recent || []).length + 1); ol.replaceChildren(...(r.recent || []).map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
  $('add').hidden = !r.pick; report();
});
$('stop').addEventListener('click', () => call('task:recstop', true));
$('discard').addEventListener('click', () => call('task:recstop', false));
$('addtext').addEventListener('click', async () => { const t = $('txt'); if (t.value) { await call('task:recadd', { type: 'type', text: t.value }); t.value = ''; } });
$('addkey').addEventListener('click', () => call('task:recadd', { type: 'key', key: $('key').value }));
// Dragging: main moves the window by how far the pointer has moved on the screen since the press (it asks the system for the pointer, so nothing depends on this page's own coordinates, which shift as the window moves).
const grip = $('grip'); let dragging = false, queued = false;
grip.addEventListener('pointerdown', e => { if (e.button !== 0) return; dragging = true; grip.setPointerCapture(e.pointerId); call('rec:drag', 'start'); });
grip.addEventListener('pointermove', e => { if (!dragging || queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (dragging) call('rec:drag', 'move'); }); });
const end = () => { if (dragging) { dragging = false; call('rec:drag', 'end'); } };
grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
grip.addEventListener('keydown', e => {   // the keyboard way to move it: arrow keys (Shift for bigger steps)
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
  e.preventDefault(); const n = e.shiftKey ? 60 : 12; call('rec:move', d[0] * n, d[1] * n, true);
});
