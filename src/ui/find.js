'use strict';
// Find in page: type to search, Enter / Shift+Enter to step, Esc to close. The main process does the searching in the page.
const $ = s => document.querySelector(s);
const q = $('#q'), count = $('#count'), mc = $('#mc');
let matchCase = false, lastText = '';
function run(next, forward = true) {
  const t = q.value;
  if (!t) { lastText = ''; count.textContent = ''; q.classList.remove('none'); finder.query('', {}); return; }
  finder.query(t, { next: next && t === lastText, forward, matchCase }); lastText = t;
}
q.addEventListener('input', () => run(false));
q.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); run(true, !e.shiftKey); }
  else if (e.key === 'Escape') { e.preventDefault(); finder.close(); }
});
$('#next').addEventListener('click', () => { run(true, true); q.focus(); });
$('#prev').addEventListener('click', () => { run(true, false); q.focus(); });
$('#x').addEventListener('click', () => finder.close());
mc.addEventListener('click', () => { matchCase = !matchCase; mc.setAttribute('aria-pressed', String(matchCase)); lastText = ''; run(false); q.focus(); });
finder.on('show', p => {
  applyAppearance(p.appearance);
  if (typeof p.text === 'string' && p.text) q.value = p.text;
  q.focus(); q.select(); if (q.value) { lastText = ''; run(false); }
});
finder.on('result', r => {
  if (!q.value) { count.textContent = ''; q.classList.remove('none'); return; }
  count.textContent = r.matches ? `${r.active} / ${r.matches}` : 'No matches';
  q.classList.toggle('none', !r.matches);
});
