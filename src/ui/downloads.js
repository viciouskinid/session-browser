'use strict';
// The Downloads panel, docked to the right of the page. It names downloads by id only. Paths never reach this page.
const $ = s => document.querySelector(s);
let P = { items: [], active: 0, progress: null }, query = '', tick;
let renaming = null, renameDraft = '';   // the download whose name is being edited, and what has been typed so far

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
}
const hue = t => { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const bytes = n => { if (!n || n < 0) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i && n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i]; };
function left(sec) {
  if (!isFinite(sec) || sec < 0) return '';
  if (sec < 60) return `${Math.max(1, Math.round(sec))} sec left`;
  if (sec < 3600) return `${Math.round(sec / 60)} min left`;
  return `${Math.floor(sec / 3600)} hr ${Math.round((sec % 3600) / 60)} min left`;
}
function dayLabel(t) {
  const d = new Date(t), now = new Date(), start = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 864e5);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}
// Date and time of a download: when it finished, or when it started if it is still going (or never finished).
const stamp = d => {
  const t = d.state === 'completed' && d.endedAt ? d.endedAt : d.startedAt; if (!t) return null;
  const x = new Date(t);
  return { text: x.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
    title: `Started ${new Date(d.startedAt).toLocaleString()}` + (d.endedAt ? `\nEnded ${new Date(d.endedAt).toLocaleString()}` : ''),
    iso: x.toISOString() };
};
const ext = n => { const m = /\.([A-Za-z0-9]{1,4})$/.exec(n); return m ? m[1].toUpperCase() : 'FILE'; };
let msgTimer;
function say(t) { $('#msg').textContent = t || ''; clearTimeout(msgTimer); if (t) msgTimer = setTimeout(() => say(''), 5000); }
// Copy the address this file was downloaded from. Only a link kept from this run is complete; one saved from an earlier run has lost its part after the ?.
async function copyLink(d) {
  const r = await sb.invoke('dl:copylink', d.id);
  say(!r.ok ? r.error : r.value && r.value.partial ? 'Copied the link without its query part. The full link is only kept until the app closes.' : 'Download link copied.');
}
async function act(ch, id, ...more) { const r = await sb.invoke(ch, id, ...more); if (!r.ok) say(r.error); else say(''); return r; }

function status(d) {
  const t = d.total > 0;
  if (d.state === 'progressing') {
    const pct = t ? Math.min(100, Math.round(d.received / d.total * 100)) + '% · ' : '';
    const parts = [pct + (t ? `${bytes(d.received)} of ${bytes(d.total)}` : bytes(d.received))];
    if (d.paused) return { text: 'Paused · ' + parts[0] };
    if (d.speed > 0) { parts.push(bytes(d.speed) + '/s'); if (t) parts.push(left((d.total - d.received) / d.speed)); }
    return { text: parts.filter(Boolean).join(' · ') };
  }
  if (d.state === 'completed') return d.missing ? { text: 'File was moved or deleted', err: true }
    : { text: (d.isDir ? ['Folder', bytes(d.total || d.received), d.extractedFrom ? 'from ' + d.extractedFrom : d.host] : [bytes(d.total || d.received), d.host, d.already ? 'already had this file' : '']).filter(Boolean).join(' · ') };
  if (d.state === 'cancelled') return { text: 'Cancelled' };
  return { text: d.canResume ? 'Interrupted. You can resume it' : 'Failed', err: true };
}

// Flat icons come from icons.js (shared with the download balloon). Every one has a tooltip and a label for screen readers.
const blank = () => el('span', { class: 'ib ph', 'aria-hidden': 'true' });
const ibtn = (name, tip, fn, cls = '') => el('button', { type: 'button', class: 'ib ' + cls, title: tip, 'aria-label': tip, onclick: fn }, icon(name));

// ---- Name clash after a rename. The file was saved as "name (1).ext"; its row says "File exists" in red next to the size, and "Rename existing?" takes
// the place of the date and time. Both go away 6 seconds after the pointer leaves the row (they wait while it is over the row, and the count starts
// again each time the pointer comes back). The state is kept here, apart from the row, because the list is redrawn whenever a download changes.
const conflicts = new Map();   // id -> { wanted, final, timer }
const CLASH_MS = 6000;
function clashEnd(id) { const c = conflicts.get(id); if (!c) return; clearTimeout(c.timer); conflicts.delete(id); render(); }
function clashHold(id) { const c = conflicts.get(id); if (c) { clearTimeout(c.timer); c.timer = null; } }
function clashRelease(id) { const c = conflicts.get(id); if (c) { clearTimeout(c.timer); c.timer = setTimeout(() => clashEnd(id), CLASH_MS); } }
async function swapNames(id) {
  const c = conflicts.get(id); if (!c) return;
  clearTimeout(c.timer); conflicts.delete(id);
  if (c.auto) {   // v65: Revert
    const r = await sb.invoke('dl:revertnames', id);
    if (!r.ok) say(r.error); else if (r.value && r.value.other) say(`This file is now ${r.value.name}. The other file is now ${r.value.other}.`);
    render(); return;
  }
  const r = await sb.invoke('dl:swapnames', id, c.wanted);
  if (!r.ok) say(r.error); else if (r.value && r.value.other) say(`This file is now ${r.value.name}. The other file is now ${r.value.other}.`);
  render();
}

// v82: try the swap again, as often as needed.
async function retryNames(id) {
  const r = await sb.invoke('dl:retrynames', id);
  say(r.ok ? `Renamed. This one is now ${r.value.name}.` : r.error);
}
function row(d) {
  const st = status(d), running = d.state === 'progressing', done = d.state === 'completed', usable = done && !d.missing;
  const pct = d.total > 0 ? Math.min(100, Math.round(d.received / d.total * 100)) : null;
  const when = stamp(d);
  // A finished file can be dragged out of the panel onto a page's upload area (the app starts a real file drag).
  const canDrag = done && !d.missing && !d.extracting && !d.zipping;   // v71: folders too
  return el('div', { class: 'dl' + (done && d.missing ? ' gone' : '') + (canDrag ? ' dragfile' : ''), role: 'listitem', draggable: canDrag ? 'true' : null,
    title: canDrag ? (d.isDir ? 'Drag onto a web page that takes folders, or into a folder to copy it there' : 'Drag onto a web page to upload this file, or into a folder to copy it there') : null,
    onmouseenter: () => { clashHold(d.id); if (canDrag) sb.invoke('dl:grab', true); }, onmouseleave: () => { clashRelease(d.id); if (canDrag) sb.invoke('dl:grab', false); },   // lets a file be dragged to a folder without bringing this app in front of it
    ondragstart: e => { if (!canDrag) return; e.preventDefault(); sb.invoke('dl:drag', d.id).then(r => { if (!r.ok) say(r.error); }); },
    oncontextmenu: e => { e.preventDefault(); sb.invoke('dl:menu', d.id); } },
    d.isDir ? el('div', { class: 'tile folder', 'aria-hidden': 'true' }, icon('folder')) : el('div', { class: 'tile', style: `background:hsl(${hue(ext(d.name))} 40% 40%)`, 'aria-hidden': 'true' }, ext(d.name)),
    !running ? el('button', { type: 'button', class: 'rm', title: 'Remove from list (the file is kept)', 'aria-label': 'Remove from list (the file is kept)', onclick: () => act('dl:remove', d.id) }, icon('x')) : null,
    el('div', { class: 'body' },
      renaming === d.id ? renameBox(d) : el('button', { class: 'name', title: d.risky ? d.name + ' (programs and scripts are shown in their folder, never run from here)' : d.isDir ? d.name + ' (click to explore the folder here; right-click for the system file manager)' : d.name, disabled: !usable, onclick: () => d.isDir ? exploreOpen(d.id) : act(d.risky ? 'dl:show' : 'dl:open', d.id) }, d.name),
      el('div', { class: 'stat' + (st.err ? ' err' : '') }, st.text, conflicts.has(d.id) ? [' · ', el('span', { class: 'clash' + (conflicts.get(d.id).auto ? ' auto' : ''), role: 'alert' }, conflicts.get(d.id).auto ? 'Renamed existing' : 'File exists')] : null),
      d.blocked ? el('div', { class: 'blocked', role: 'alert' }, el('span', {}, d.blocked),
        el('button', { type: 'button', class: 'swap retry', onclick: () => retryNames(d.id) }, 'Retry'),
        el('button', { type: 'button', class: 'swap keep', onclick: () => sb.invoke('dl:keepnames', d.id) }, 'Keep as is')) : null,
      conflicts.has(d.id) ? el('button', { type: 'button', class: 'swap', title: conflicts.get(d.id).auto ? `Put the names back: this one becomes “${conflicts.get(d.id).revertTo}” and the other gets “${d.clashName || d.name}” again` : `Give this file the name “${conflicts.get(d.id).wanted}” and rename the file that already has it to “${d.name}”`, onclick: () => swapNames(d.id) }, conflicts.get(d.id).auto ? 'Revert' : 'Rename existing?')
      : when ? el('time', { class: 'when', datetime: when.iso, title: when.title }, (d.state === 'completed' ? '' : d.state === 'progressing' ? 'Started ' : '') + when.text) : null,
      running ? el('div', { class: 'bar' + (pct == null ? ' unknown' : '') + (d.paused ? ' paused' : ''), role: 'progressbar', 'aria-label': 'Download progress', 'aria-valuemin': '0', 'aria-valuemax': '100', ...(pct == null ? {} : { 'aria-valuenow': String(pct) }), style: pct == null ? '' : `--p:${pct}%` }, el('i')) : null,
      el('div', { class: 'acts' },
        running ? ibtn(d.paused ? 'play' : 'pause', d.paused ? 'Resume' : 'Pause', () => act(d.paused ? 'dl:resume' : 'dl:pause', d.id)) : null,
        running ? ibtn('cancel', 'Cancel download', () => act('dl:cancel', d.id), 'danger') : null,
        !running && d.state === 'interrupted' && d.canResume ? ibtn('play', 'Resume', () => act('dl:resume', d.id)) : null,
        // Finished files keep every icon in the same place: a missing action leaves a blank space, so the buttons line up row to row.
        // v64: a folder row has "Zip" in the first of the two zip slots (so rows still line up)
        usable && d.isDir ? ibtn('zipup', d.zipping ? 'Zipping…' : 'Zip this folder (the zip takes its place; the folder goes to the Recycle Bin / Trash)', () => act('dl:zipfolder', d.id), d.zipping ? 'busy' : '')
          : usable && d.isZip ? ibtn('zip', d.extracting ? 'Extracting…' : d.extracted ? 'Open the extracted folder' : 'Extract next to the zip', () => act('dl:extract', d.id), d.extracting ? 'busy' : '') : (usable ? blank() : null),
        usable && d.isDir && !d.zipping ? ibtn('explore', 'Explore this folder here: browse it, view text and pictures, drag files into pages', () => exploreOpen(d.id))
          : usable && d.isZip ? ibtn('zipdel', 'Extract and delete the zip (to the Recycle Bin / Trash)', () => act('dl:extract', d.id, { deleteAfter: true }), 'danger') : (usable ? blank() : null),
        usable ? ibtn('folder', 'Show in folder', () => act('dl:show', d.id)) : null,
        d.hasLink ? ibtn('link', 'Copy download link', () => copyLink(d)) : (usable ? blank() : null),   // available while downloading and after, even if the file is gone
        usable && !d.extracting && !d.zipping ? ibtn('rename', 'Rename', () => startRename(d.id)) : (usable ? blank() : null),
        usable && !d.extracting && !d.zipping ? ibtn('trash', d.isDir ? 'Delete the folder (it goes to the Recycle Bin / Trash)' : 'Delete the file (it goes to the Recycle Bin / Trash)', () => act('dl:delete', d.id), 'danger') : (usable ? blank() : null))));
}

// Footer: the combined speed of everything that is downloading right now.
function renderFoot() {
  const foot = $('#dlfoot'), active = P.items.filter(d => d.state === 'progressing'), moving = active.filter(d => !d.paused);
  if (!active.length) { foot.hidden = true; foot.textContent = ''; return; }
  const speed = moving.reduce((n, d) => n + (d.speed || 0), 0);
  foot.hidden = false;
  foot.textContent = moving.length
    ? `Downloading ${moving.length} file${moving.length > 1 ? 's' : ''} · ${speed > 0 ? bytes(speed) + '/s' : 'starting…'}`
    : `${active.length} download${active.length > 1 ? 's' : ''} paused`;
}
// ---- Rename. The name is edited in place; the base name is selected, so the extension is kept unless you change it too.
function renameBox(d) {
  const inp = el('input', { class: 'rn', type: 'text', value: renameDraft || d.name, maxlength: '150', 'aria-label': 'New file name', spellcheck: 'false' });
  inp.addEventListener('input', () => { renameDraft = inp.value; });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); finishRename(d.id, true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishRename(d.id, false); }
  });
  inp.addEventListener('blur', () => setTimeout(() => { if (inp.isConnected && renaming === d.id && document.activeElement !== inp) finishRename(d.id, true); }, 80));   // a redraw removes the old box: that is not leaving it
  return inp;
}
function startRename(id) { renaming = id; renameDraft = ''; render(); focusRename(true); }
function focusRename(select) {
  const inp = document.querySelector('input.rn'); if (!inp) return;
  const had = document.activeElement === inp; if (!had) inp.focus();
  if (select) { const dot = inp.value.lastIndexOf('.'); inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length); }
}
async function finishRename(id, save) {
  if (renaming !== id) return;
  const draft = renameDraft, item = P.items.find(x => x.id === id);
  renaming = null; renameDraft = '';
  if (save && item && draft.trim() && draft.trim() !== item.name) {
    const r = await sb.invoke('dl:rename', id, draft.trim());
    if (!r.ok) say(r.error);
    else if (r.value && (r.value.conflict || r.value.auto)) {
      const old = conflicts.get(id); if (old) clearTimeout(old.timer);
      conflicts.set(id, { wanted: r.value.wanted, final: r.value.name, auto: !!r.value.auto, revertTo: r.value.revertTo, timer: null });
      if (r.value.autoError) say('Could not rename the existing file automatically: ' + r.value.autoError);
      // The pointer is normally over the row (the name was just edited there). If it is not, the count starts now.
      requestAnimationFrame(() => { const el0 = [...document.querySelectorAll('.dl')].find(x => x.matches(':hover')); if (!el0 || !el0.querySelector('.clash')) clashRelease(id); });
    } else conflicts.delete(id);
  }
  render();
}
sb.on('dl-rename', id => startRename(id));
sb.on('dl-explore', id => exploreOpen(id));   // v67: the right-click "Explore here"

function render() {
  renderFoot();
  const q = query.trim().toLowerCase();
  const items = P.items.filter(d => !q || d.name.toLowerCase().includes(q) || (d.host || '').toLowerCase().includes(q));
  const kids = []; let last = '';
  for (const d of items) {
    const day = dayLabel(d.startedAt);
    if (day !== last) { kids.push(el('div', { class: 'day' }, day)); last = day; }
    kids.push(row(d));
  }
  const oldRn = document.querySelector('input.rn'), keepSel = oldRn && document.activeElement === oldRn ? [oldRn.selectionStart, oldRn.selectionEnd] : null;
  $('#list').replaceChildren(...(kids.length ? kids : [el('div', { class: 'empty' }, P.items.length ? 'No downloads match your search.' : 'No downloads yet. Files you download appear here.')]));
  if (keepSel) { const n = document.querySelector('input.rn'); if (n) { n.focus(); n.setSelectionRange(keepSel[0], keepSel[1]); } }   // keep typing where you were
  $('#clear').disabled = !P.items.some(d => d.state !== 'progressing');
}

$('#q').addEventListener('input', e => { query = e.target.value; render(); });
$('#folder').replaceChildren(icon('folder')); $('#folder').setAttribute('aria-label', 'Open the Downloads folder');
$('#clear').replaceChildren(icon('clear')); $('#clear').setAttribute('aria-label', 'Clear all finished downloads from the list');
$('#folder').onclick = () => act('dl:folder');
$('#clear').onclick = () => act('dl:clear');
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j')) { e.preventDefault(); sb.invoke('dl:hide'); }
});
$('#close').onclick = () => sb.invoke('dl:hide');
// v62: a download that had to be saved as "name (1).ext" gets the same "File exists" and "Rename existing?" as a rename that clashes, once, when it has finished.
const clashSeen = new Set();
function noteDownloadClashes() {
  for (const d of P.items) {
    const name = d.clashName || d.name, key = [d.id, name, d.wanted, d.autoSwap].join('|');   // v82: an unzipped folder can clash after its zip did
    if (d.blocked) { const old = conflicts.get(d.id); if (old) { clearTimeout(old.timer); conflicts.delete(d.id); } continue; }   // the row shows Retry instead
    if (d.state !== 'completed' || clashSeen.has(key) || !(d.wanted || d.autoSwap)) continue;
    clashSeen.add(key); conflicts.set(d.id, d.autoSwap ? { wanted: name, final: name, auto: true, revertTo: d.autoSwap, timer: null } : { wanted: d.wanted, final: name, timer: null });
    if (d.autoFail) say('Could not rename the existing file automatically: ' + d.autoFail);
    if (document.visibilityState === 'visible') requestAnimationFrame(() => { const el0 = [...document.querySelectorAll('.dl')].find(x => x.matches(':hover')); if (!el0 || !el0.querySelector('.clash')) clashRelease(d.id); });   // the count starts when the pointer is not on the row
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') for (const [id, c] of conflicts) if (!c.timer) clashRelease(id); });   // it was finished while this panel was hidden: the count starts when it is seen
sb.on('downloads', p => { P = p; noteDownloadClashes(); render(); });
sb.on('side-note', say);   // messages from the row menu (for example after Copy download link)
sb.invoke('dl:list').then(r => { if (r.ok) { P = r.value; render(); } });

// Drag the left edge to resize this panel (the app moves the page views as it goes, and keeps the width when you let go).
(function () {
  const grip = document.getElementById('grip'); if (!grip) return;
  let startX = 0, startW = 0, raf = 0, last = 0;
  const send = (w, commit) => { last = w; if (commit) { cancelAnimationFrame(raf); raf = 0; sb.invoke('layout:panel', w, true); } else if (!raf) raf = requestAnimationFrame(() => { raf = 0; sb.invoke('layout:panel', last, false); }); };
  grip.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('drag'); startX = e.screenX; startW = window.innerWidth; });
  grip.addEventListener('pointermove', e => { if (grip.hasPointerCapture(e.pointerId)) send(startW + (startX - e.screenX), false); });
  const end = e => { if (!grip.hasPointerCapture(e.pointerId)) return; grip.releasePointerCapture(e.pointerId); grip.classList.remove('drag'); send(startW + (startX - e.screenX), true); };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  grip.addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); send(window.innerWidth + (e.key === 'ArrowLeft' ? 16 : -16), true); });
})();
