'use strict';
// v66: the folder explorer in the Downloads panel (opened with "Explore" on a folder row). It shows one folder and what is inside it. The panel only
// names things by a path inside that folder; the main process (src/explorer.js) checks every one before it reads or hands over anything.
// Click a folder to go in, a file to read it (text) or see it (picture), Ctrl/Shift+click to select several, drag files onto a page's upload area.
let ex = null;   // { name, rel, entries, total, next, sel:Set, anchor, view, full }
const exEl = { sec: $('#tab-explorer'), list: $('#exlist'), crumbs: $('#excrumbs'), view: $('#exview'), tools: $('#extools'), body: $('#exbody') };
$('#exback').append(icon('back')); $('#exback').onclick = () => exploreClose();

const join = (rel, name) => rel ? rel + '/' + name : name;
const exWhen = ms => ms ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
const btn = (label, tip, fn, cls = '') => el('button', { type: 'button', class: 'btn sm ' + cls, title: tip, onmousedown: e => e.preventDefault(), onclick: fn }, label);   // mousedown keeps a text selection

async function exploreOpen(id) {
  const r = await sb.invoke('ex:open', id); if (!r.ok) return say(r.error);
  ex = { name: r.value.name, rel: '', entries: r.value.entries, total: r.value.total, next: r.value.next, sel: new Set(), anchor: null, view: null, editing: null };
  exploreSync('downloads'); exRender(); say('');
}
async function exploreClose() { ex = null; sb.invoke('ex:close'); exploreSync('downloads'); }
// Called by showTab: the explorer replaces the download list on the Downloads tab, and is hidden on the other tabs.
function exploreSync(t) {
  if (!ex) { exEl.sec.hidden = true; if (t === 'downloads') $('#tab-downloads').hidden = false; return; }
  exEl.sec.hidden = t !== 'downloads'; $('#tab-downloads').hidden = true;
  $('#exname').textContent = ex.name; $('#exname').title = ex.name;
}

async function exGo(rel) {
  const r = await sb.invoke('ex:list', rel, 0); if (!r.ok) { say(r.error); if (/gone|moved|No folder/.test(r.error)) exploreClose(); return; }
  Object.assign(ex, { rel, entries: r.value.entries, total: r.value.total, next: r.value.next, sel: new Set(), anchor: null, view: null, editing: null }); exRender(); exEl.list.scrollTop = 0;
}
async function exMore() {
  const r = await sb.invoke('ex:list', ex.rel, ex.next); if (!r.ok) return say(r.error);
  ex.entries = ex.entries.concat(r.value.entries); ex.next = r.value.next; exRender();
}
const exUp = () => exGo(ex.rel.split('/').slice(0, -1).join('/'));

// The viewer (text / picture) is reached from the right-click menu: "View here".
async function exViewRel(rel) {
  const r = await sb.invoke('ex:view', rel); if (!r.ok) return say(r.error);
  ex.view = { rel, name: rel.split('/').pop(), data: r.value }; exRender(); say('');
}
// Clicking a file's name opens it in the system app (programs and scripts are shown in their folder, never run).
async function exLaunch(rel) { const r = await sb.invoke('ex:launch', rel); if (!r.ok) say(r.error); else if (r.value === 'revealed') say('Programs and scripts are shown in their folder, not run from here.'); }
async function exOpenHtml(rel) { const r = await sb.invoke('ex:openhtml', rel); if (!r.ok) say(r.error); else say('Opened in a new tab.'); }
function exStartRename(name) { ex.editing = name; exRender(); const i = $('#exlist input.rn'); if (i) { i.focus(); const dot = i.value.lastIndexOf('.'); i.setSelectionRange(0, dot > 0 ? dot : i.value.length); } }
async function exFinishRename(name, input) {
  const to = input.value.trim(); ex.editing = null;
  if (!to || to === name) return exRender();
  const r = await sb.invoke('ex:rename', join(ex.rel, name), to);
  if (!r.ok) { say(r.error); ex.editing = name; exRender(); const i = $('#exlist input.rn'); if (i) { i.value = to; i.focus(); i.select(); } return; }
  ex.sel = new Set(); const l = await sb.invoke('ex:list', ex.rel, 0); if (l.ok) Object.assign(ex, { entries: l.value.entries, total: l.value.total, next: l.value.next });
  exRender(); say('Renamed to ' + r.value.name + '.');
}
// v71: "Select all files inside" (right-click a folder), for websites that only take files: every file in it and its subfolders, dragged together.
sb.on('ex-loose', async rel => {
  if (!ex) return; const r = await sb.invoke('ex:files', String(rel)); if (!r.ok) return say(r.error);
  if (!r.value.length) return say('That folder has no files.');
  ex.loose = { from: String(rel).split('/').pop(), files: r.value }; ex.view = null; exRender(); say('');
});
function exLooseBar() {
  const l = ex.loose, n = l.files.length;
  return el('div', { class: 'loose' },
    el('div', { class: 'chip', draggable: 'true', title: l.files.slice(0, 30).join('\n') + (n > 30 ? '\n…' : ''),
      onmouseenter: () => sb.invoke('dl:grab', true), onmouseleave: () => sb.invoke('dl:grab', false),
      ondragstart: ev => { ev.preventDefault(); sb.invoke('ex:drag', l.files).then(r => { if (!r.ok) say(r.error); }); } },
      `Drag ${n} file${n === 1 ? '' : 's'} from “${l.from}”`),
    el('button', { type: 'button', class: 'btn sm', onclick: () => { ex.loose = null; exRender(); } }, 'Clear'));
}
// v72: zip a folder of the explorer; since v75 the zip takes the folder's place.
async function exRefresh(note) { if (!ex) return; const l = await sb.invoke('ex:list', ex.rel, 0); if (l.ok) Object.assign(ex, { entries: l.value.entries, total: l.value.total, next: l.value.next }); exRender(); say(note); }
async function exZip(rel) { say('Zipping…'); const r = await sb.invoke('ex:zip', rel); if (!r.ok) return say(r.error); exRefresh(r.value); }
// v75: Delete (right-click, or the Delete key). The main process asks first.
async function exDelete(names) { const r = await sb.invoke('ex:delete', names.map(n => join(ex.rel, n))); if (!r.ok) return say(r.error); if (r.value) { ex.sel = new Set(); exRefresh(r.value); } }
const exPicked = name => ex.sel.has(name) ? ex.entries.filter(x => ex.sel.has(x.name) && !x.locked).map(x => x.name) : [name];
sb.on('ex-changed', note => exRefresh(String(note)));
sb.on('ex-view', rel => { if (ex) exViewRel(String(rel)); });
sb.on('ex-rename', rel => { if (ex && !ex.view) { const n = String(rel).split('/').pop(); if (ex.entries.some(e => e.name === n)) exStartRename(n); } });
// Electron 45's main-process clipboard has no image call, so the picture is copied from here: drawn to a canvas as a PNG (any format, SVG too) and written with the page clipboard API.
async function exCopyImage() {
  const img = $('#eximg'); if (!img || !img.naturalWidth) return say('The picture is not ready yet.');
  try {
    const w = Math.min(img.naturalWidth, 8000), h = Math.min(img.naturalHeight, 8000), c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    const blob = await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('no picture')), 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); say('Copied the picture.');
  } catch (e) { say('Could not copy the picture here. Use Copy path instead.'); }
}
const exCopy = async (what, rel, text, done) => { const r = await sb.invoke('ex:copy', what, rel, text); say(r.ok ? done : r.error); };

function exRender() {
  if (!ex) return;
  exEl.list.hidden = !!ex.view; exEl.crumbs.hidden = !!ex.view; exEl.view.hidden = !ex.view;
  $('#exname').textContent = ex.name;
  if (ex.view) return exRenderView();
  // path: <folder name> / sub / sub, each part goes back to that level; the up button goes one level up
  const segs = ex.rel ? ex.rel.split('/') : [];
  exEl.crumbs.replaceChildren(
    el('button', { type: 'button', class: 'ib', title: 'Up one folder', 'aria-label': 'Up one folder', disabled: !segs.length, onclick: exUp }, icon('up')),
    el('button', { type: 'button', class: 'crumb' + (segs.length ? '' : ' cur'), onclick: () => exGo('') }, ex.name),
    ...segs.flatMap((s, i) => [el('span', { class: 'sep', 'aria-hidden': 'true' }, '›'), el('button', { type: 'button', class: 'crumb' + (i === segs.length - 1 ? ' cur' : ''), onclick: () => exGo(segs.slice(0, i + 1).join('/')) }, s)]));
  const rows = ex.entries.map(exRow);
  if (ex.loose) rows.unshift(exLooseBar());
  if (!rows.length) rows.push(el('div', { class: 'empty' }, 'This folder is empty.'));
  if (ex.next != null) rows.push(el('button', { type: 'button', class: 'btn more', onclick: exMore }, `Show more (${ex.entries.length} of ${ex.total})`));
  exEl.list.replaceChildren(...rows);
}

// small buttons at the right end of a row (shown on hover / keyboard focus); pressing one never starts a drag
const exBtn = (ic, tip, fn) => el('button', { type: 'button', class: 'ib exact', title: tip, 'aria-label': tip, draggable: 'false', onmousedown: ev => ev.stopPropagation(), ondragstart: ev => { ev.preventDefault(); ev.stopPropagation(); }, onclick: ev => { ev.stopPropagation(); fn(); } }, icon(ic));
function exRowName(e) {
  if (ex.editing !== e.name) return el('div', { class: 'nm' }, e.name);
  const inp = el('input', { class: 'rn', type: 'text', value: e.name, maxlength: '150', 'aria-label': 'New name', spellcheck: 'false' });
  inp.addEventListener('click', ev => ev.stopPropagation());
  inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); exFinishRename(e.name, inp); } else if (ev.key === 'Escape') { ev.preventDefault(); ex.editing = null; exRender(); } });
  inp.addEventListener('blur', () => setTimeout(() => { if (inp.isConnected && ex && ex.editing === e.name && document.activeElement !== inp) { ex.editing = null; exRender(); } }, 120));   // a redraw removes this box, so only a box that is still there and lost focus counts
  return inp;
}
function exRow(e) {
  const rel = join(ex.rel, e.name), sel = ex.sel.has(e.name), canDrag = !e.locked && ex.editing !== e.name;
  const tile = e.dir ? el('div', { class: 'tile folder', 'aria-hidden': 'true' }, icon('folder')) : el('div', { class: 'tile', style: `background:hsl(${hue(ext(e.name))} 40% 40%)`, 'aria-hidden': 'true' }, ext(e.name));
  return el('div', { class: 'exrow' + (sel ? ' sel' : '') + (e.locked ? ' locked' : ''), role: 'option', 'aria-selected': sel ? 'true' : 'false', tabindex: '0', draggable: canDrag ? 'true' : null,
    title: e.locked ? e.name + ' (a link that leads outside this folder, so it is not opened here)' : e.name, 'data-name': e.name,
    onclick: ev => exClick(ev, e),
    onkeydown: ev => { if (ev.target !== ev.currentTarget) return; if (ev.key === 'Enter') { ev.preventDefault(); if (!e.locked) e.dir ? exGo(rel) : exLaunch(rel); } else if (ev.key === ' ') { ev.preventDefault(); exToggle(e.name); } else if (ev.key === 'F2' && !e.locked) { ev.preventDefault(); exStartRename(e.name); } else if (ev.key === 'Delete' && !e.locked) { ev.preventDefault(); exDelete(exPicked(e.name)); } },
    oncontextmenu: ev => { ev.preventDefault(); if (!e.locked) sb.invoke('ex:menu', rel, exPicked(e.name).map(n => join(ex.rel, n))); },
    onmouseenter: () => { if (canDrag) sb.invoke('dl:grab', true); }, onmouseleave: () => { if (canDrag) sb.invoke('dl:grab', false); },
    ondragstart: ev => {   // the whole selection when this row is part of it, otherwise just this file
      if (!canDrag) return; ev.preventDefault();
      const names = ex.sel.has(e.name) ? ex.entries.filter(x => ex.sel.has(x.name) && !x.locked).map(x => x.name) : [e.name];
      sb.invoke('ex:drag', names.map(n => join(ex.rel, n))).then(r => { if (!r.ok) say(r.error); });
    } },
    tile, el('div', { class: 'info' }, exRowName(e), el('div', { class: 'meta' }, [e.dir ? 'Folder' : bytes(e.size), exWhen(e.mtime)].filter(Boolean).join(' · '))),
    e.locked || ex.editing === e.name ? null : el('div', { class: 'exacts' },
      ...(e.dir ? [] : [exBtn('open', 'Open in the system app', () => exLaunch(rel))]),
      ...(!e.dir && /\.html?$/i.test(e.name) ? [exBtn('newtab', 'Open in a new tab', () => exOpenHtml(rel))] : []),
      ...(e.dir ? [exBtn('zipup', 'Zip folder', () => exZip(rel))] : []),
      exBtn('rename', 'Rename (F2)', () => exStartRename(e.name)), exBtn('copy', 'Copy path', async () => { const r = await sb.invoke('ex:copy', 'path', rel); say(r.ok ? 'Copied the path.' : r.error); }),
      exBtn('folder', 'Show in folder', () => sb.invoke('ex:show', rel))));
}
function exToggle(name) { ex.sel.has(name) ? ex.sel.delete(name) : ex.sel.add(name); ex.anchor = name; exRender(); }
function exClick(ev, e) {
  if (e.locked) return;
  if (ev.ctrlKey || ev.metaKey) return exToggle(e.name);
  if (ev.shiftKey && ex.anchor) {
    const names = ex.entries.map(x => x.name), a = names.indexOf(ex.anchor), b = names.indexOf(e.name);
    ex.sel = new Set(names.slice(Math.min(a, b), Math.max(a, b) + 1)); return exRender();
  }
  ex.sel = new Set(); ex.anchor = e.name;
  e.dir ? exGo(join(ex.rel, e.name)) : exLaunch(join(ex.rel, e.name));
}

function exRenderView() {
  const v = ex.view, d = v.data, tools = [btn('‹ Files', 'Back to the file list (Esc)', () => { ex.view = null; exRender(); })];
  tools.push(el('div', { class: 'vname', title: v.name }, v.name, el('span', { class: 'vsize' }, ' · ' + bytes(d.size))));
  if (d.kind === 'text') tools.push(btn('Copy all', 'Copy the whole text of the file', () => exCopy('all', v.rel, null, 'Copied the text.')),
    btn('Copy selection', 'Copy the text you selected', () => { const t = String(window.getSelection() || ''); t ? exCopy('text', null, t, 'Copied the selection.') : say('Select some text first.'); }));
  if (d.kind === 'image') tools.push(btn('Copy image', 'Copy the picture itself', exCopyImage));
  tools.push(btn('Copy path', 'Copy the full path of this file', () => exCopy('path', v.rel, null, 'Copied the path.')),
    btn('Open in app', 'Open in the app the system uses for this kind of file', async () => { const r = await sb.invoke('ex:launch', v.rel); if (!r.ok) say(r.error); else if (r.value === 'revealed') say('Programs and scripts are shown in their folder, not run from here.'); }));
  exEl.tools.replaceChildren(...tools);
  if (d.kind === 'text') {
    exEl.body.replaceChildren(...[d.truncated ? el('div', { class: 'vnote' }, `Showing the first ${bytes(d.shown)} of ${bytes(d.size)}.`) : null, el('pre', { id: 'extext', tabindex: '0' }, d.text || '(empty file)')].filter(Boolean));
  } else if (d.kind === 'image') {
    const img = el('img', { id: 'eximg', alt: v.name, title: 'Click to switch between fit and actual size', src: `data:${d.mime};base64,${d.b64}` });
    img.onclick = () => img.classList.toggle('actual');
    exEl.body.replaceChildren(el('div', { class: 'imgwrap' }, img));
  } else exEl.body.replaceChildren(el('div', { class: 'vnote big' }, d.kind === 'big' ? `This picture is ${bytes(d.size)}, too large to show here. Use “Open in app”.` : 'This kind of file cannot be shown here. Use “Open in app”.'));
}

// Esc goes back one step (file -> list -> up a folder); at the top of the folder it does what it always did and closes the panel.
document.addEventListener('keydown', e => {
  if (!ex || exEl.sec.hidden) return;
  const was = e.key === 'Escape' || (e.key === 'Backspace' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) || (e.altKey && e.key === 'ArrowLeft');
  if (!was) return;
  if (ex.editing && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); ex.editing = null; exRender(); }
  else if (ex.view) { e.preventDefault(); e.stopImmediatePropagation(); ex.view = null; exRender(); }
  else if (ex.rel) { e.preventDefault(); e.stopImmediatePropagation(); exUp(); }
}, true);
