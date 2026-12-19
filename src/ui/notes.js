'use strict';
// The notes popover: a list of notes for one account. Notes are read-only text until clicked. Drag the handle (or press the
// arrow keys on it) to reorder. A text box at the bottom adds a note. Every change is saved at once by the main process.
const $ = s => document.querySelector(s);
let lastSize = 0;   // the last height asked for (see fit)
const list = $('#list'), add = $('#add');
let hiddenN = 0;
let items = [], editingId = null, linkingId = null, dragId = null, undoNote = null, undoTimer = null;

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
const when = t => { try { return new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
const fail = r => { if (r && r.ok === false) { flash(r.error || 'That did not work.'); return true; } return false; };
function flash(msg) { const u = $('#undo'); u.firstElementChild.textContent = msg; $('#undobtn').hidden = true; u.hidden = false; clearTimeout(undoTimer); undoTimer = setTimeout(() => { u.hidden = true; fit(); }, 4000); fit(); }

const SVG = 'http://www.w3.org/2000/svg';
function glyph(d) {
  const s = document.createElementNS(SVG, 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('width', '14'); s.setAttribute('height', '14'); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.5'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p); return s;
}
const G_LINK = 'M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.8-.8';
const G_UNLINK = 'M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.8-.8M2.5 2.5l11 11';
const G_EYEOFF = 'M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4zM8 9.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM2.5 2.5l11 11';
const G_EDIT = 'M10.5 3.5l2 2L6 12l-2.8.8L4 10z';
const host = u => { try { const x = new URL(u); return x.host.replace(/^www\./, '') + (x.pathname.length > 1 ? x.pathname : ''); } catch { return u; } };

function render() {
  const keep = editingId;
  list.replaceChildren(...items.map((n, i) => row(n, i)));
  if (keep) { const t = list.querySelector(`[data-id="${CSS.escape(keep)}"] .text`); if (t && editingId === keep) startEdit(keep, t); }
  fit();
}
function row(n, i) {
  const li = el('li', { class: 'note', 'data-id': n.id });
  const grip = el('button', { type: 'button', class: 'grip', 'aria-label': `Move note ${i + 1}`, title: 'Drag to reorder (or use the up and down arrow keys)',
    onmousedown: () => { li.draggable = true; }, onmouseup: () => { li.draggable = false; },
    onkeydown: e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(n.id, e.key === 'ArrowUp' ? -1 : 1); } } }, '⋮⋮');
  // A note with a link opens that page when clicked (the edit and unlink buttons then appear beside it); any other note is edited when clicked.
  const go = () => (n.link ? notes.go(n.id) : startEdit(n.id, text));
  const text = el('div', { class: 'text', tabindex: '0', role: 'button', title: n.link ? `Open ${host(n.link)} · ${when(n.at)}` : `Click to edit · ${when(n.at)}`, 'aria-label': (n.link ? 'Open link for note: ' : 'Edit note: ') + n.text.slice(0, 60),
    onclick: go, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } } }, n.text);
  const del = el('button', { type: 'button', class: 'del', 'aria-label': 'Delete note', title: 'Delete note', onclick: () => remove(n.id) }, '×');
  // The add-link button is only there while the note has no link.
  const acts = el('div', { class: 'racts' },
    n.link ? el('button', { type: 'button', class: 'mini', 'aria-label': 'Edit note text', title: 'Edit the note text', onclick: () => startEdit(n.id, text) }, glyph(G_EDIT)) : null,
    n.link ? el('button', { type: 'button', class: 'mini', 'aria-label': 'Remove link', title: `Remove the link (${host(n.link)})`, onclick: () => setLink(n.id, null) }, glyph(G_UNLINK)) : null,
    !n.link ? el('button', { type: 'button', class: 'mini', 'aria-label': 'Add link to note', title: 'Add a link to a page on this website', onclick: () => startLink(n.id) }, glyph(G_LINK)) : null,
    el('button', { type: 'button', class: 'mini', 'aria-label': 'Hide note', title: 'Hide this note from this window (it stays in All notes)', onclick: () => hide(n.id) }, glyph(G_EYEOFF)),
    del);
  li.classList.toggle('linked', !!n.link);
  li.append(grip, text, acts);
  if (linkingId === n.id) {
    const inp = el('input', { class: 'linkin', type: 'text', maxlength: '2000', placeholder: 'Paste a link from this website', 'aria-label': 'Link for this note', spellcheck: 'false', autocomplete: 'off' });
    let done = false;
    const finish = async save => {
      if (done) return; done = true;
      const v = inp.value.trim(); linkingId = null; notes.editing(false);
      if (save && v) { await setLink(n.id, v); return; }
      render();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } });
    inp.addEventListener('blur', () => finish(!!inp.value.trim()));
    li.append(el('div', { class: 'linkrow' }, inp));
    setTimeout(() => inp.focus(), 0);
  }
  li.addEventListener('dragstart', e => { dragId = n.id; li.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.id); });
  li.addEventListener('dragend', () => { dragId = null; li.draggable = false; clearMarks(); li.classList.remove('dragging'); });
  return li;
}

function startLink(id) { linkingId = id; notes.editing(true); render(); }
async function setLink(id, link) {
  const r = await notes.setLink(id, link);
  if (!fail(r)) items = r.value;
  render();
}

function startEdit(id, textEl) {
  const n = items.find(x => x.id === id); if (!n) return;
  if (editingId && editingId !== id) { const prev = list.querySelector('.edit'); if (prev) prev.blur(); }
  editingId = id; notes.editing(true);
  const ta = el('textarea', { class: 'edit', rows: '1', maxlength: '2000', 'aria-label': 'Edit note' }); ta.value = n.text;
  textEl.replaceWith(ta);
  const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; fit(); };
  ta.addEventListener('input', grow);
  let done = false;
  const finish = async save => {
    if (done) return; done = true;
    const val = ta.value.trim();
    editingId = null; notes.editing(false);
    if (save && val && val !== n.text) { const r = await notes.edit(id, val); if (!fail(r)) items = r.value; }
    render();
  };
  ta.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
  });
  ta.addEventListener('blur', () => finish(true));
  grow(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
}

function paintHidden() { const h = $('#hid'); h.textContent = hiddenN ? `${hiddenN} hidden note${hiddenN === 1 ? '' : 's'}. See them in All notes with “Include hidden notes”.` : ''; h.hidden = !hiddenN; }
async function hide(id) {
  const r = await notes.hide(id, true); if (fail(r)) return;
  items = r.value.notes; hiddenN = r.value.hidden; undoNote = { unhide: id }; render(); paintHidden();
  const u = $('#undo'); u.firstElementChild.textContent = 'Note hidden.'; $('#undobtn').hidden = false; u.hidden = false; fit();
  clearTimeout(undoTimer); undoTimer = setTimeout(() => { u.hidden = true; undoNote = null; fit(); }, 8000);
}
async function remove(id) {
  const i = items.findIndex(x => x.id === id); if (i < 0) return;
  const r = await notes.remove(id); if (fail(r)) return;
  items = r.value.notes; undoNote = { note: r.value.removed.note, index: r.value.removed.index };
  render();
  const u = $('#undo'); u.firstElementChild.textContent = 'Note deleted.'; $('#undobtn').hidden = false; u.hidden = false; fit();
  clearTimeout(undoTimer); undoTimer = setTimeout(() => { u.hidden = true; undoNote = null; fit(); }, 8000);
}
$('#undobtn').addEventListener('click', async () => {
  if (!undoNote) return; const u = undoNote; undoNote = null; $('#undo').hidden = true;
  if (u.unhide) { const r = await notes.hide(u.unhide, false); if (!fail(r)) { items = r.value.notes; hiddenN = r.value.hidden; render(); paintHidden(); } return; }
  const r = await notes.restore(u.note, u.index); if (!fail(r)) { items = r.value; render(); }
});

async function addNote() {
  const t = add.value.trim(); if (!t) return;
  const r = await notes.add(t);
  if (!fail(r)) { items = r.value; add.value = ''; render(); list.scrollTop = 0; list.firstElementChild && list.firstElementChild.scrollIntoView({ block: 'nearest' }); }
  add.focus();
}
add.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addNote(); } });

// ---- reordering
function clearMarks() { for (const e of list.querySelectorAll('.drop-before')) e.classList.remove('drop-before'); list.classList.remove('drop-end'); }
function dropIndex(y) {   // where the dragged note would land: before the first other note whose middle is below the pointer
  const others = [...list.children].filter(li => li.dataset.id !== dragId);
  for (let i = 0; i < others.length; i++) { const r = others[i].getBoundingClientRect(); if (y < r.top + r.height / 2) return { i, el: others[i] }; }
  return { i: others.length, el: null };
}
list.addEventListener('dragover', e => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; clearMarks(); const d = dropIndex(e.clientY); if (d.el) d.el.classList.add('drop-before'); else list.classList.add('drop-end'); });
list.addEventListener('drop', e => {
  if (!dragId) return; e.preventDefault();
  const d = dropIndex(e.clientY), ids = items.map(n => n.id).filter(x => x !== dragId); ids.splice(d.i, 0, dragId);
  clearMarks(); dragId = null; save(ids);
});
async function save(ids) {
  const before = items; items = ids.map(id => before.find(n => n.id === id)); render();   // show the new order at once
  const r = await notes.reorder(ids); if (fail(r)) { items = before; render(); } else items = r.value;
}
function move(id, dir) {
  const ids = items.map(n => n.id), i = ids.indexOf(id), j = i + dir; if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]]; save(ids).then(() => { const g = list.querySelector(`[data-id="${CSS.escape(id)}"] .grip`); if (g) g.focus(); });
}

// ---- window plumbing
// Ask for the height the CONTENT needs (not the height it currently has, which the view's own height limits). The main process grows the
// panel to fit, up to the height of the accounts panel: only then does the list scroll.
function fit() { requestAnimationFrame(() => { const box = $('#box'), sc = $('#scroll'), n = sc.scrollHeight + (box.offsetHeight - sc.clientHeight) + 24; if (Math.abs(n - lastSize) < 3) return; lastSize = n; notes.size(n); }); }   // only a real change is reported; the + 24 is room for the shadow
document.addEventListener('mouseenter', () => notes.over(true));
document.addEventListener('mouseleave', () => notes.over(false));
document.body.addEventListener('mouseover', () => notes.over(true));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !editingId) notes.close(); });
new ResizeObserver(fit).observe($('#box'));

notes.on('show', p => {
  lastSize = 0;   // the window starts small again for each account: always ask
  applyAppearance(p.appearance);
  const same = p.id === document.body.dataset.for;
  document.body.dataset.for = p.id; $('#box').setAttribute('aria-label', 'Notes for ' + p.label);
  if (!same) { editingId = null; linkingId = null; undoNote = null; $('#undo').hidden = true; add.value = ''; }
  hiddenN = p.hidden || 0; paintHidden();
  items = p.notes; if (same && (editingId || linkingId)) return;   // do not disturb a note that is being edited
  render();
});
notes.on('focus-add', () => add.focus());
