'use strict';
const $ = s => document.querySelector(s);
let S = null;

// Icons drawn as SVG so they sit exactly in the middle of their circle (text arrows and crosses sit off-centre, and differ by font).
// How the selected account is marked (Settings > Appearance). A list of the ticked styles; the first version's single choice is understood too.
const SEL_STYLES = [['fill', 'Filled background'], ['half', 'Two halves (45° split): accent, then the account’s colour'], ['halfr', 'Two halves, the other way round'], ['bar', 'Bar on the left edge'], ['rbar', 'Bar on the right edge'], ['outline', 'Outline around the row'], ['bold', 'Bold name'], ['color', 'Name in the accent colour'],
  ['underline', 'Underlined name'], ['dot', 'Dot before the name'], ['arrow', 'Arrow before the name'], ['ring', 'Ring around the picture']];
function selList(u) {
  u = u || {}; const ok = SEL_STYLES.map(x => x[0]);
  if (Array.isArray(u.selStyles)) return u.selStyles.filter(x => ok.includes(x));
  return ({ fill: ['fill'], bar: ['bar'], outline: ['outline'], bold: ['bold'] })[u.selStyle] || ['fill', 'bar', 'bold'];
}
const ICONS = {
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>',
  back: '<path d="M10 3 5 8l5 5"/>', forward: '<path d="M6 3l5 5-5 5"/>', x: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>', plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  reload: '<path d="M13 8a5 5 0 1 1-1.6-3.7"/><path d="M13 2.8v3h-3"/>',
  openall: '<rect x="2.5" y="3.5" width="11" height="9" rx="1.6"/><path d="M8 6v4M6 8h4"/>',   // a window with a plus: open the closed accounts
  people: '<circle cx="6" cy="5.5" r="2.3"/><path d="M1.8 13c.3-2.4 2.1-3.8 4.2-3.8s3.9 1.4 4.2 3.8"/><circle cx="11.5" cy="6" r="1.8"/><path d="M11.2 9.4c1.7.1 3 1.2 3.3 3.1"/>',
  note: '<path d="M3 2.5h10v8l-3 3H3z"/><path d="M10 13.5v-3h3"/><path d="M5.5 6h5M5.5 8.5h3"/>',
  eye: '<path d="M1.5 8S4 3.6 8 3.6 14.5 8 14.5 8 12 12.4 8 12.4 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/>', eyeoff: '<path d="M1.5 8S4 3.6 8 3.6 14.5 8 14.5 8 12 12.4 8 12.4 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/><path d="M2.5 2.5l11 11"/>', trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.8 7v4M9.2 7v4"/>'
};
function icon(name, size = 16) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.6'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = ICONS[name]; return s;
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;   // CSSOM is allowed by the CSP; style attributes are not
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
}
// replaceChildren() turns a null argument into the text "null", so empty slots are dropped first.
const fill = (parent, ...kids) => parent.replaceChildren(...kids.flat().filter(k => k != null && k !== false));
let toastTimer;
function toast(msg, undo) { const t = $('#toast'), u = typeof undo === 'function'; t.textContent = msg; t.classList.add('on'); t.classList.toggle('act', u); if (u) t.appendChild(el('button', { type: 'button', class: 'undo', onclick: () => { t.classList.remove('on', 'act'); undo(); } }, 'Undo')); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on', 'act'), u ? 7000 : 4000); }   // undo (v63): a function; the message then carries an Undo button
async function call(ch, ...args) { const r = await sb.invoke(ch, ...args); if (!r.ok) toast(r.error); return r; }

// Dialog. Native web views draw above this UI, so main hides them while it is open.
function ask({ title, body, fields = [], confirm = 'OK', danger = false }) {
  return new Promise(resolve => {
    const form = $('#dialog'), scrim = $('#scrim');
    const inputs = fields.map(f => el('input', { name: f.name, value: f.value || '', placeholder: f.placeholder || '', maxlength: 200, autocomplete: 'off' }));
    const done = v => { scrim.hidden = true; form.onsubmit = null; sb.invoke('ui:modal', false); resolve(v); };
    fill(form,
      el('h3', { id: 'dlg-title' }, title), body ? el('p', {}, body) : null,
      ...fields.map((f, i) => el('label', {}, el('span', {}, f.label), inputs[i])),
      el('div', { class: 'buttons' },
        el('button', { type: 'button', class: 'btn', onclick: () => done(null) }, 'Cancel'),
        el('button', { type: 'submit', class: 'btn ' + (danger ? 'danger' : 'primary') }, confirm)));
    form.onsubmit = e => { e.preventDefault(); done(Object.fromEntries(fields.map((f, i) => [f.name, inputs[i].value]))); };
    form.onkeydown = e => { if (e.key === 'Escape') done(null); };
    sb.invoke('ui:modal', true).then(() => { scrim.hidden = false; (inputs[0] || form.querySelector('.btn.primary,.btn.danger')).focus(); });
  });
}

// Shows the build constants from build.js. Nothing here reads a clock.
const buildText = () => BUILD_STAMP !== 'unknown' ? 'Build ' + BUILD_STAMP : 'Build unknown · v' + BUILD_VERSION + ' (' + BUILD_NOTE + ')';
const buildLine = () => el('div', { class: 'buildline', title: 'Build date and time (local)' }, buildText());
// The next alarm, in minutes, above the build time with a divider between them (see alarm.js). Only drawn while an alarm is waiting or ringing.
// It is refreshed every few seconds without redrawing the whole panel.
function alarmText(n) { return n.ringing ? `Ringing: ${n.label}` : `Next alarm in ${n.minutes} min · ${n.label}`; }
function nextAlarm() { return S ? Alarm.next(S.sessions.filter(x => x.status === 'assigned').map(x => ({ id: x.id, label: x.label, alarm: x.alarm })), Date.now()) : null; }
const alarmLine = () => {
  const n = nextAlarm(); if (!n) return null;
  return el('div', { class: 'alarmline' + (n.ringing ? ' ringing' : ''), id: 'alarmline', role: 'status', title: 'The next alarm. Touch the account to switch a ringing alarm off' }, alarmText(n));
};
setInterval(() => {
  const e = document.getElementById('alarmline'), n = nextAlarm();
  if (!e) { if (n && S) { sbSig = ''; renderSidebar(); } return; }
  if (!n) { if (S) { sbSig = ''; renderSidebar(); } return; }
  const t = alarmText(n); if (e.textContent !== t) { e.textContent = t; e.classList.toggle('ringing', n.ringing); }
}, 5000);

const LOGIN_TEXT = { in: 'Signed in', out: 'Signed out', unknown: 'Sign-in not detected' };
const hue = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const siteName = ws => ws.label || 'Website';

function tabIcon(ws) {
  return ws.icon ? el('img', { class: 'ico', src: ws.icon, alt: '', draggable: 'false' })
    : el('span', { class: 'ico fallback', style: `background:hsl(${hue(ws.id)} 45% 40%)`, 'aria-hidden': 'true' }, siteName(ws).slice(0, 1).toUpperCase());
}
let dragId = null, dragSess = null;
const clearDropMarks = () => document.querySelectorAll('.tab.drop-before,.tab.drop-after').forEach(t => t.classList.remove('drop-before', 'drop-after'));
function renderTabs() {
  fill($('#tabs'),
    ...S.workspaces.map((ws, idx) => {
      const n = S.sessions.filter(s => s.workspaceId === ws.id && s.status === 'assigned').length;
      const sel = ws.id === S.activeWorkspaceId;
      return el('div', { class: 'tab', role: 'tab', 'aria-selected': String(sel), tabindex: 0, draggable: 'true', title: `${siteName(ws)}\n${ws.startUrl}`,
        onclick: () => call('ws:select', ws.id),
        oncontextmenu: e => { e.preventDefault(); call('ctx:site', ws.id); },
        ondragstart: e => { dragId = ws.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ws.id); e.currentTarget.classList.add('dragging'); },
        ondragend: e => { dragId = null; e.currentTarget.classList.remove('dragging'); clearDropMarks(); },
        ondragover: e => {
          if (!dragId || dragId === ws.id) return;
          e.preventDefault(); e.dataTransfer.dropEffect = 'move';
          const r = e.currentTarget.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
          clearDropMarks(); e.currentTarget.classList.add(after ? 'drop-after' : 'drop-before');
        },
        ondrop: e => {
          if (!dragId || dragId === ws.id) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
          const from = S.workspaces.findIndex(w => w.id === dragId);
          let to = idx + (after ? 1 : 0); if (from < to) to--;
          const id = dragId; dragId = null; clearDropMarks();
          if (from >= 0 && from !== to) call('ws:move', id, to);
        },
        onauxclick: e => { if (e.button === 1) { e.preventDefault(); closeWebsite(ws); } },   // middle-click closes, like Chrome
        onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') call('ws:select', ws.id); } },
        tabIcon(ws), el('span', { class: 'name' }, siteName(ws)),
        n ? el('span', { class: 'count', title: `${n} signed-in account${n > 1 ? 's' : ''}` }, String(n)) : null,
        el('button', { class: 'x', 'aria-label': `Close ${ws.label}`, title: 'Close website', onclick: e => { e.stopPropagation(); closeWebsite(ws); } }, icon('x', 14)));
    }),
    el('button', { id: 'addtab', 'aria-label': 'Add website', title: 'Add website (Ctrl+T)', onclick: addWebsite }, icon('plus', 16)));
}

// The accounts panel is redrawn often (activity chips, page titles). Redrawing replaces the rows, so a press that began on the old row
// never finished on the new one and the click was lost, and the list jumped back to the top. Now: nothing is redrawn when nothing it shows
// has changed, a redraw waits until the mouse button is released, and the list keeps its scroll position.
let notesQuery = '', notesShowHidden = false;   // the All notes search, and whether it includes hidden notes
let sbSig = '', sbDown = false, sbPending = false, sbDownTimer;
const sbRelease = () => { sbDown = false; clearTimeout(sbDownTimer); if (sbPending) { sbPending = false; setTimeout(() => S && renderSidebar(), 0); } };
$('#sidebar').addEventListener('pointerdown', () => { sbDown = true; clearTimeout(sbDownTimer); sbDownTimer = setTimeout(sbRelease, 4000); }, true);
for (const ev of ['pointerup', 'pointercancel', 'dragend', 'contextmenu', 'blur']) window.addEventListener(ev, () => { if (sbDown) setTimeout(sbRelease, 0); }, true);
function sidebarSig(ws) {
  return JSON.stringify([ws.id, ws.lastSessionId, !!S.notesAllOpen, notesShowHidden, S.trail, S.allNotes, S.sessions.filter(x => x.workspaceId === ws.id).map(x => [x.id, x.label, x.status, x.login, x.open, x.activity, x.loading, x.error, x.title, x.sortOrder, x.createdAt, x.alarm, x.alarmState, x.taskRun, !!(x.task && x.task.schedule && x.task.schedule.enabled), x.taskPage, x.task && x.task.schedule]), !!S.loadAll, S.recording, [...picked], BUILD_STAMP]);
}
function renderSidebar() {
  const side = $('#sidebar'), ws = S.workspaces.find(w => w.id === S.activeWorkspaceId);
  if (!ws) { sbSig = ''; fill(side); return; }
  const sig = sidebarSig(ws);
  if (sig === sbSig && side.childElementCount) return;
  if (sbDown) { sbPending = true; return; }
  sbSig = sig;
  const oldList = side.querySelector('.acclist'), keepTop = oldList ? oldList.scrollTop : 0;
  const list = S.sessions.filter(s => s.workspaceId === ws.id);
  const assigned = list.filter(s => s.status === 'assigned').sort((a, b) => a.sortOrder - b.sortOrder);
  const waiting = list.filter(s => s.status === 'pending').sort((a, b) => a.createdAt - b.createdAt)[0] || null;
  const sel = S.sessions.find(s => s.id === ws.lastSessionId);
  const lnk = (t, fn, danger) => el('button', { class: 'lnk' + (danger ? ' danger' : ''), onclick: fn }, t);

  // One fixed Unassigned session per website. Clicking it only shows the signed-out page. It never changes into
  // an account: when sign-in is detected the account appears under Accounts and a fresh one is ready here.
  const unassigned = () => {
    const isSel = !!sel && sel.status === 'pending', cur = isSel ? sel : waiting;
    return el('div', { class: 'item un' + (isSel ? ' sel' : '') },
      el('div', { class: 'line', onmouseenter: e => { if (miniOn()) miniShow(e.currentTarget, null, ws.id); }, onfocusin: e => { if (miniOn()) miniShow(e.currentTarget, null, ws.id); } },
        el('button', { class: 'row', 'aria-current': isSel ? 'true' : null, onclick: () => call('sess:new', ws.id) },
          el('span', { class: 'avatar pending' }, '?'),
          el('span', { class: 'text' }, el('div', { class: 'label' }, 'Unassigned session'),
            el('div', { class: 'sub' + (cur && cur.error ? ' err' : '') }, (cur && cur.error) || 'Not signed in'))),
        cur && cur.open ? el('button', { class: 'x close', 'aria-label': 'Start over with a fresh unassigned session',
          title: 'Start over with a fresh signed-out session', onclick: e => { e.stopPropagation(); call('sess:close', cur.id); } }, icon('x', 14)) : null));
  };

  // v77: Ctrl (Cmd on a Mac) picks several accounts, Shift picks a run of them; right-click one of them to act on all.
  for (const id of [...picked]) if (!assigned.some(x => x.id === id)) picked.delete(id);
  const pick = (s, e) => {
    if (!picked.size && sel && sel.id !== s.id && assigned.some(x => x.id === sel.id)) picked.add(sel.id);   // the account showing counts as picked
    if (e.shiftKey) { const ids = assigned.map(x => x.id), a = ids.indexOf(pickFrom && ids.includes(pickFrom) ? pickFrom : sel ? sel.id : s.id), b = ids.indexOf(s.id); for (let i = Math.min(a < 0 ? b : a, b); i <= Math.max(a, b); i++) picked.add(ids[i]); }
    else { if (picked.has(s.id)) picked.delete(s.id); else picked.add(s.id); pickFrom = s.id; }
    tellPicked(); renderSidebar();
  };
  pickNow = id => { const s = assigned.find(x => x.id === id); if (s) pick(s, { shiftKey: false }); };
  const picking = e => e.ctrlKey || e.metaKey || e.shiftKey;
  // Right-click an account for Rename, Move up/down, Close and Remove.
  const clearSessMarks = () => document.querySelectorAll('.item.drop-before,.item.drop-after').forEach(t => t.classList.remove('drop-before', 'drop-after'));
  const item = (s, idx) => {
    const isSel = sel && sel.id === s.id, live = s.open;
    const act = ACTIVITY[s.activity] ? s.activity : 'inactive';
    const tint = Alarm.shownColor(s.alarm, Date.now()), ringing = s.alarmState === 'ringing';
    // Any touch of the row (pointer, focus, a right-click) switches a ringing alarm off, unless the account is the one showing: then it takes a touch of its
    // page (sitepreload.js), because the row is where the pointer already is.
    const viewing = isSel && live;   // the account is showing: only its page counts then, not the row
    const touch = () => { if (ringing && !viewing && !touch.sent) { touch.sent = true; sb.invoke('alarm:ack', s.id).then(() => { touch.sent = false; }); } };
    return el('div', { class: 'item st-' + act + (isSel ? ' sel' : '') + (picked.has(s.id) ? ' picked' : '') + (live ? '' : ' closed') + (tint ? ' alarmc' : '') + (ringing ? ' alarm-ring' : ''), 'data-sid': s.id, draggable: 'true',
      style: tint ? `--abg:${tint};--afg:${Alarm.textOn(tint)}` : null,
      onpointermove: touch, onpointerdown: touch, onfocusin: touch,
      oncontextmenu: e => { touch(); e.preventDefault(); if (picked.size && !picked.has(s.id)) clearPicked(); call('ctx:account', s.id); },
      ondragstart: e => { dragSess = s.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.id); e.currentTarget.classList.add('dragging'); },
      ondragend: e => { dragSess = null; e.currentTarget.classList.remove('dragging'); clearSessMarks(); },
      ondragover: e => {
        if (!dragSess || dragSess === s.id) return;
        e.preventDefault(); e.dataTransfer.dropEffect = 'move';
        const r = e.currentTarget.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
        clearSessMarks(); e.currentTarget.classList.add(after ? 'drop-after' : 'drop-before');
      },
      ondrop: e => {
        if (!dragSess || dragSess === s.id) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
        const from = assigned.findIndex(x => x.id === dragSess); let to = idx + (after ? 1 : 0); if (from < to) to--;
        const id = dragSess; dragSess = null; clearSessMarks();
        if (from >= 0 && from !== to) call('sess:moveTo', id, to);
      } },
      el('div', { class: 'line',
        onmouseenter: e => miniOn() ? miniShow(e.currentTarget, s, ws.id) : hoverNotes(s, e.currentTarget), onmouseleave: () => { if (!miniOn()) hoverNotes(null); },
        onfocusin: e => miniOn() ? miniShow(e.currentTarget, s, ws.id) : hoverNotes(s, e.currentTarget), onfocusout: () => { if (!miniOn()) hoverNotes(null); } },
        el('button', { class: 'row', 'aria-current': isSel ? 'true' : null, title: [s.label, LOGIN_TEXT[s.login || 'unknown'] + (live ? '' : ' · Closed'), ACTIVITY[act][0] + ': ' + ACTIVITY[act][1], live && s.title ? s.title : ''].filter(Boolean).join('\n'), onclick: e => { if (picking(e)) return pick(s, e); pickFrom = s.id; clearPicked(); call('sess:select', s.id); } },
          el('span', { class: 'av', title: /^https?:/i.test(ws.startUrl || '') ? 'Go to ' + ws.startUrl : null, onclick: e => { e.stopPropagation(); if (picking(e)) return pick(s, e); clearPicked(); call('sess:home', s.id); } },   // v76: the avatar goes to the tab's address
            el('span', { class: 'avatar', style: `background:hsl(${hue(s.id)} 45% 38%)` }, s.label.slice(0, 1).toUpperCase()),
            el('i', { class: 'ring', 'aria-hidden': 'true' }),
            (s.task && s.task.schedule && s.task.schedule.enabled && s.task.steps.length) || s.taskRun ? el('span', { class: 'tkicon' + (s.taskRun ? ' run' : ''), role: 'button', tabindex: '0', title: taskTip(s), 'aria-label': 'Timed action: open its page', onclick: e => { e.stopPropagation(); openTaskPage(s.id); }, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openTaskPage(s.id); } } }, icon('clock')) : null,
            el('span', { class: 'dot ' + (s.login || 'unknown'), title: LOGIN_TEXT[s.login || 'unknown'], role: 'img', 'aria-label': LOGIN_TEXT[s.login || 'unknown'] })),
          el('span', { class: 'text' }, el('div', { class: 'label' }, s.label),
            el('div', { class: 'sub' + (s.error ? ' err' : '') + ' ' + (s.login || '') },
              s.error || (s.taskRun ? (s.taskRun.waiting ? 'Timed action waiting…' : `Timed action running: step ${s.taskRun.step} of ${s.taskRun.total}` + (s.taskRun.retry ? ' (trying again)' : '')) : LOGIN_TEXT[s.login || 'unknown'] + (live ? '' : ' · Closed. Click to open'))))),
        s.loading ? el('i', { class: 'ld', 'aria-hidden': 'true' }) : null));   // the blue bar: the page is loading (not just busy)
  };

  // Two tabs: Accounts (the list above) and All notes (every note of these accounts, in its place). Back and Forward step through the accounts
  // selected in this website tab (see trailStep in main.js).
  const tab = (id, ic, name) => el('button', { type: 'button', class: 'stab', role: 'tab', id: 'stab-' + id, 'data-act': id, 'data-ic': ic,
    onmouseenter: e => { if (miniOn() && onNotes === (id === 'notes')) miniHead(e.currentTarget); }, onfocusin: e => { if (miniOn() && onNotes === (id === 'notes')) miniHead(e.currentTarget); }, 'aria-selected': String(onNotes === (id === 'notes')), 'aria-controls': 'spanel', 'aria-label': name, title: name,
    tabindex: onNotes === (id === 'notes') ? '0' : '-1', onclick: () => call('sidebar:tab', id),
    onkeydown: e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') { e.preventDefault(); call('sidebar:tab', id === 'notes' ? 'accounts' : 'notes').then(() => { const t = $('#stab-' + (id === 'notes' ? 'accounts' : 'notes')); if (t) t.focus(); }); } } }, icon(ic, 16));
  const closedCount = S.sessions.filter(x => x.workspaceId === ws.id && x.status === 'assigned' && !x.open).length;   // accounts the button would open
  const tr = S.trail || { back: false, forward: false };
  const step = (dir, ic, name, can) => el('button', { type: 'button', class: 'stab step', 'data-act': dir < 0 ? 'back' : 'forward', 'data-ic': ic, 'aria-label': name, title: can ? name : name + ' (nothing to go to)', disabled: !can, onclick: () => call('trail:step', dir) }, icon(ic, 16));
  const onNotes = !!S.notesAllOpen;
  const header = el('div', { class: 'group ghead' },
    el('div', { class: 'stabs', role: 'tablist', 'aria-label': 'Accounts panel' }, tab('accounts', 'people', 'Accounts'), tab('notes', 'note', 'All notes')),
    el('div', { class: 'trail', role: 'group', 'aria-label': 'Move through the accounts you selected in this tab' },
      el('button', { type: 'button', class: 'stab step loadall' + (S.loadAll ? ' busy' : ''), id: 'loadall', 'data-act': 'loadall', 'data-ic': 'openall', 'aria-label': 'Open closed accounts', disabled: !!S.loadAll || !closedCount,
        title: S.loadAll ? 'Opening closed accounts…' : (closedCount ? 'Open closed accounts' : 'Open closed accounts (none are closed)'), onclick: () => call('tab:loadall', ws.id) }, icon('openall', 16)),
      step(-1, 'back', 'Back to the previous account', tr.back), step(1, 'forward', 'Forward to the next account', tr.forward)));
  // The All notes list: grouped by account, searched by the note or the account name. Only the list is redrawn while typing, so the box keeps its focus.
  const notesView = () => {
    const all = S.allNotes || [], hiddenTotal = all.filter(n => n.hidden).length, items = notesShowHidden ? all : all.filter(n => !n.hidden), ul = el('ul', { class: 'nlist' }), empty = el('p', { class: 'sub nempty', style: 'padding:6px 8px' });
    const draw = () => {
      const q = notesQuery.trim().toLowerCase(), shown = q ? items.filter(n => n.text.toLowerCase().includes(q) || n.label.toLowerCase().includes(q)) : items;
      const kids = []; let last = null;
      for (const n of shown) {
        if (n.sessionId !== last) kids.push(el('li', { class: 'ngroup', 'aria-hidden': 'true' }, el('span', { class: 'avatar nav', style: `background:hsl(${hue(n.sessionId)} 45% 38%)` }, n.label.slice(0, 1).toUpperCase()), el('span', { class: 'ngname' }, n.label)));
        last = n.sessionId;
        kids.push(el('li', { class: n.hidden ? 'nhid' : '' }, el('button', { type: 'button', class: 'nitem' + (n.linked ? ' linked' : '') + (n.hidden ? ' hid' : ''), title: n.label + ': ' + n.text, 'aria-label': n.label + ': ' + n.text, onclick: () => call('notes:pick', n.sessionId, n.linked ? n.noteId : '') }, el('span', { class: 't' }, n.text)),
          n.hidden ? el('button', { type: 'button', class: 'btn nunhide', title: 'Show this note in the hover window again', 'aria-label': 'Unhide note: ' + n.text.slice(0, 40), onclick: () => call('notes:unhide', n.sessionId, n.noteId) }, 'Unhide') : null));
      }
      fill(ul, ...kids); empty.textContent = items.length ? (shown.length ? '' : 'No notes match your search.') : (hiddenTotal ? 'All the notes are hidden. Tick “Include hidden notes” to see them.' : 'No notes yet. Point at an account to add one.'); empty.hidden = !empty.textContent;
    };
    const q = el('input', { type: 'search', class: 'nsearch', placeholder: 'Search notes', 'aria-label': 'Search notes', value: notesQuery, autocomplete: 'off', spellcheck: 'false' });
    q.oninput = () => { notesQuery = q.value; draw(); };
    q.onkeydown = e => { if (e.key === 'Escape' && notesQuery) { e.stopPropagation(); notesQuery = ''; q.value = ''; draw(); } };
    draw();
    return el('div', { class: 'nview', id: 'spanel', role: 'tabpanel', 'aria-labelledby': 'stab-notes' }, el('div', { class: 'nsrow' }, q, el('label', { class: 'nhidtoggle', title: 'Search the notes you hid from the hover window as well' }, el('input', { type: 'checkbox', checked: notesShowHidden, 'aria-label': 'Include hidden notes', onchange: e => { notesShowHidden = e.target.checked; renderSidebar(); } }), el('span', {}, `Include hidden notes${hiddenTotal ? ` (${hiddenTotal})` : ''}`))), el('div', { class: 'acclist nscroll' }, ul, empty));
  };
  // While recording a timed action the steps box is its own draggable window above the page (v64: recorder.html), not part of this panel.
  fill(side,
    header,
    onNotes ? notesView() : el('div', { class: 'acclist', id: 'spanel', role: 'tabpanel', 'aria-labelledby': 'stab-accounts' }, unassigned(), ...(assigned.length ? assigned.map(item) : [el('div', { class: 'sub', style: 'padding:2px 8px' }, 'No accounts yet. Sign in under Unassigned session and it is named and saved here automatically.')])),
    alarmLine(), buildLine());
  const nl = side.querySelector('.acclist'); if (nl && keepTop) nl.scrollTop = keepTop;
}

function renderStage() {
  const ws = S.workspaces.find(w => w.id === S.activeWorkspaceId);
  const has = ws && S.sessions.some(s => s.id === ws.lastSessionId);
  if (has && S.nav && S.nav.blankLoading) { fill($('#stage'), el('div', { class: 'spinwrap', role: 'status' }, el('div', { class: 'spinner', 'aria-hidden': 'true' }), el('p', {}, 'Loading…'))); return; }
  fill($('#stage'), ...(has ? [] : !ws
    ? [el('div', {}, el('img', { class: 'applogo', src: 'logo.png', alt: '', width: '72', height: '72' }), el('h2', {}, 'Add your first website'), el('p', {}, 'Each website gets its own tab. Inside it you can stay signed in to as many accounts as you like.'), el('button', { class: 'btn primary', onclick: addWebsite }, 'Add website'))]
    : [el('div', {}, el('h2', {}, 'No session open'), el('p', {}, 'Pick an account on the left, or open the Unassigned session and sign in. It is named and saved automatically.'), el('button', { class: 'btn primary', onclick: () => call('sess:new', ws.id) }, 'Open unassigned session'))]));
}

// Same page as the tab's default address? (ignores www, query, hash and a trailing slash)
const addrKey = u => { try { const x = new URL(u); return x.host.replace(/^www\./, '').toLowerCase() + x.pathname.replace(/\/+$/, ''); } catch { return ''; } };
function renderToolbar() {
  const n = S.nav, addr = $('#address'), home = $('#home');
  $('#back').disabled = !n.canBack; $('#forward').disabled = !n.canForward;
  $('#reload').replaceChildren(icon(n.loading ? 'x' : 'reload', 16));
  $('#reload').setAttribute('aria-label', n.loading ? 'Loading' : 'Reload');
  addr.placeholder = `Search ${Engines.label(S.ui)} or enter address`;
  const hasHome = !!n.home && n.home !== 'about:blank', locked = !!n.locked;
  const onHome = hasHome && (!n.url || addrKey(n.url) === addrKey(n.home));
  // Until an account is signed in the address is free to edit. After that the tab's default address is fixed: the bar is read-only on it,
  // and elsewhere the default sits beside the real address (click it to return).
  addr.readOnly = locked && onHome;
  addr.title = addr.readOnly ? 'This tab has an account, so its default address is fixed. Use + to open another site.' : '';
  home.hidden = !(locked && hasHome && !onHome);
  if (!home.hidden) {
    let host = ''; try { host = new URL(n.home).host.replace(/^www\./, ''); } catch {}
    home.textContent = '⌂ ' + host; home.title = `Default address: ${n.home}\nClick to return to it`;
  }
  // The text is only left alone while the person is typing in the SAME tab. When the tab changes (a new tab, or switching tabs) it is always
  // redrawn, even if the address bar has focus, so the previous tab's address never stays behind.
  const wsNow = S.workspaces.find(w => w.id === S.activeWorkspaceId), tabKey = wsNow ? wsNow.id + '|' + wsNow.lastSessionId : '';
  const firstDraw = lastAddrTab === null, tabChanged = tabKey !== lastAddrTab; lastAddrTab = tabKey;
  if (tabChanged) addrDirty = false;
  const shown = (locked && onHome) ? n.home : (n.url || (hasHome ? n.home : ''));
  if (!addrDirty) addr.value = shown;   // follow the page, unless the person has typed in the box on this tab
  renderPageNote();
  if (tabChanged && !firstDraw && !shown && !addr.readOnly) { addr.focus(); addr.select(); }   // a blank new tab: ready to type an address
}
let lastAddrTab = null, addrDirty = false;
const pn = () => $('#pagenote');
function renderPageNote() {
  const b = pn(), st = S.nav.noteHere || '';
  b.hidden = !st;
  if (!st) return;
  b.classList.toggle('has', st !== 'none');
  b.dataset.state = st;
  const label = st === 'none' ? 'Save this page as a note' : st === 'shown' ? 'Hide this page\'s note' : 'Unhide this page\'s note';
  b.title = label; b.setAttribute('aria-label', label);
  b.replaceChildren(icon(st === 'none' ? 'note' : st === 'shown' ? 'eyeoff' : 'eye', 16));
  const d = $('#pagenotedel'); d.hidden = st === 'none'; d.title = 'Delete this page\'s note'; d.setAttribute('aria-label', 'Delete this page\'s note'); if (!d.firstChild) d.replaceChildren(icon('trash', 16));
}
async function pageNoteDelete() {
  const r = await call('note:deletepage'); if (!r.ok) return;
  toast('Note deleted.', async () => { await call('note:undeletepage'); });
}
$('#pagenotedel').addEventListener('click', pageNoteDelete);
async function pageNoteClick() {
  const st = S.nav.noteHere;
  if (st === 'none') {
    const v = await ask({ title: 'Save page as a note', confirm: 'Save', fields: [{ name: 'name', label: 'Note name', value: (S.nav.title || '').slice(0, 120) }] });
    if (!v) return;
    const r = await call('note:savepage', v.name); if (r.ok) toast('Saved as a note.');
  } else if (st) { const r = await call('note:togglepage'); if (r.ok) toast(r.value.hidden ? 'Note hidden.' : 'Note shown.'); }
}
$('#pagenote').addEventListener('click', pageNoteClick);
// The all-notes panel lights up the account of the note you point at, as if you were pointing at the account itself.
let hlId = null;
const applyHl = () => { for (const e of document.querySelectorAll('.item.hl')) e.classList.remove('hl'); if (hlId) { const n = document.querySelector(`.item[data-sid="${CSS.escape(hlId)}"]`); if (n) n.classList.add('hl'); } };
sb.on('notes-highlight', id => { hlId = id; applyHl(); });
new MutationObserver(() => { if (hlId) applyHl(); }).observe(document.querySelector('#sidebar'), { childList: true });   // the panel is redrawn often
// What the account's page is doing right now (see activity.js): a small chip beside its name.
const ACTIVITY = { limited: ['Limit reached', 'The page says you are out of messages, credits or usage for now. It usually clears when the limit resets.'], working: ['Working', 'The page is loading or busy'], waiting: ['Waiting', 'It finished something, or its title changed, while you were elsewhere. Open the account to clear this'],
  idle: ['Idle', 'Open, and nothing is happening'], inactive: ['Inactive', 'Not open'] };
// The notes popover opens while the pointer (or keyboard focus) is on an account row. The main process draws it above the page.
// The collapsed accounts column (v60): at or under 70 px wide the list is avatars only, and hovering or focusing a row asks the app to draw that row, grown to the
// right, in a window above the page (it cannot be drawn here: the page covers this one).
const miniOn = () => !!S.sidebarOpen && Number(S.sidebarWidth) <= 70;
// v77: the picked accounts (see pick() where the list is built)
const picked = new Set(); let pickFrom = null, pickNow = () => {};
const tellPicked = () => sb.invoke('sess:picked', [...picked]);
function clearPicked() { if (!picked.size) return; picked.clear(); tellPicked(); renderSidebar(); }
sb.on('acct-pick', id => pickNow(String(id)));
addEventListener('keydown', e => { if (e.key === 'Escape' && $('#scrim').hidden) clearPicked(); });
// v78: hovering the clock shows when the timed action runs and on which page, nothing else
function taskTip(s) {
  const sc = s.task && s.task.schedule && s.task.schedule.enabled ? s.task.schedule : null;
  const day = sc && sc.kind === 'days' ? sc.days.map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ') + ' ' : sc && sc.kind === 'once' ? sc.date.split('-').reverse().join('/') + ' ' : '';
  return [sc ? day + Tasks.fmtTime(sc.time, Alarm.use12h()) : '', s.taskPage || ''].filter(Boolean).join(' · ');
}
function miniShow(row, s, wsId) {
  const item = row.closest('.item'), av = row.querySelector('.avatar'), dot = row.querySelector('.dot'), sub = row.querySelector('.sub'), cs = getComputedStyle;
  const r = item.getBoundingClientRect();
  call('mini:show', { kind: s ? 'acct' : 'un', id: s ? s.id : null, wsId, label: s ? s.label : 'Unassigned session', sub: sub ? sub.textContent : '', err: !!(sub && sub.classList.contains('err')),
    initial: av ? av.textContent : '?', avBg: av ? cs(av).backgroundColor : '', ring: s ? cs(item).getPropertyValue('--c').trim() : '', dashed: !!(s && item.classList.contains('st-inactive')),
    dot: dot ? cs(dot).backgroundColor : '', sel: item.classList.contains('sel'), closed: item.classList.contains('closed'), home: s ? (S.workspaces.find(w => w.id === wsId) || {}).startUrl || '' : '', task: !!row.querySelector('.tkicon'), taskTip: (row.querySelector('.tkicon') || {}).title || '', taskRun: !!row.querySelector('.tkicon.run') }, { top: r.top, bottom: r.bottom });
}
// v63: the wheel over a collapsed row (its card is a window above the list) scrolls the list, then the row now under the pointer shows its card.
sb.on('rail-wheel', p => {
  const list = document.querySelector('#sidebar .acclist'); if (!list || !p) return;
  list.scrollTop += Number(p.dy) || 0;
  requestAnimationFrame(() => { const t = document.elementFromPoint(p.x, p.y), row = t && t.closest('.item, .line'); if (row && miniOn()) row.dispatchEvent(new MouseEvent('mouseenter')); });
});
// The collapsed panel's header (v61): only the selected tab shows. Pointing at it (or focusing it) draws the header above the page, to the right: the other buttons as icons (v63; their names are tooltips).
function miniHead(btn) {
  const head = btn.closest('.ghead'); if (!head) return;
  const items = [...head.querySelectorAll('button[data-act]')].map(b => ({ id: b.dataset.act, ic: b.dataset.ic, label: b.getAttribute('aria-label') || '', dis: !!b.disabled, sel: b.getAttribute('aria-selected') === 'true' }));
  const r = btn.getBoundingClientRect(), ws = S.workspaces.find(w => w.id === S.activeWorkspaceId);
  call('mini:show', { kind: 'head', wsId: ws ? ws.id : '', items }, { top: r.top - 4, bottom: r.bottom + 4 });
}
function hoverNotes(s, row) {
  if (!s) return call('notes:hover', null);
  if (dragSess) return;   // not while an account is being dragged to a new place
  const r = row.getBoundingClientRect();
  call('notes:hover', s.id, { top: r.top, bottom: r.bottom });
}

function renderLayout() {
  document.documentElement.dataset.platform = S.platform || '';
  applyAppearance(S.appearance);
  document.body.classList.toggle('nosb', !S.sidebarOpen);
  document.body.classList.toggle('sbmini', miniOn());
  document.body.dataset.sel = selList(S.ui).join(' ');
  if (S.ui && /^#[0-9a-f]{6}$/i.test(S.ui.selAccent || '')) document.body.style.setProperty('--selA', S.ui.selAccent); else document.body.style.removeProperty('--selA');
  if (S.sidebarWidth) document.documentElement.style.setProperty('--sbw-user', S.sidebarWidth + 'px');
  document.body.classList.toggle('dlopen', !!S.sidePanel);
  // v61: three states, hidden -> collapsed -> expanded -> hidden. The picture shows the state and the tooltip says what a press does.
  { const b = $('#accounts'), m = S.sidebarMode || (S.sidebarOpen ? 'expanded' : 'hidden'), next = { hidden: 'collapsed', collapsed: 'expanded', expanded: 'hidden' }[m];
    b.setAttribute('aria-pressed', String(m !== 'hidden')); b.dataset.state = m;
    b.title = `Accounts: ${m}. Click to ${next === 'hidden' ? 'hide' : 'show ' + next}`; b.setAttribute('aria-label', `Accounts panel, ${m}`);
    const strip = { hidden: '', collapsed: '<path d="M6 5.5h2.2v13H6a2.5 2.5 0 0 1-2.5-2.5V8A2.5 2.5 0 0 1 6 5.5z" fill="currentColor" stroke="none"/>', expanded: '<path d="M6 5.5h3.5v13H6a2.5 2.5 0 0 1-2.5-2.5V8A2.5 2.5 0 0 1 6 5.5z" fill="currentColor" stroke="none"/>' }[m];
    const x = { hidden: 9.5, collapsed: 8.2, expanded: 9.5 }[m], key = m;
    if (b.dataset.drawn !== key) { b.dataset.drawn = key; b.querySelector('svg').innerHTML = `<rect x="3.5" y="5" width="17" height="14" rx="2.5"${m === 'hidden' ? ' stroke-dasharray="3 2.4"' : ''}/>` + (m === 'hidden' ? '' : `<path d="M${x} 5v14"/>`) + strip; } }

  $('#downloads').setAttribute('aria-pressed', String(!!S.downloadsOpen));
  // Developer console (v59): pressed while it is open for the page in front; the corner number is that page's errors since it loaded.
  $('#trafficbtn').hidden = !(S.traffic && S.traffic.on);
  { const b = $('#devbtn'), n = Number(S.nav && S.nav.errors) || 0, bad = $('#devbadge'); b.setAttribute('aria-pressed', String(!!S.devOpen));
    bad.hidden = n < 1; bad.textContent = n > 99 ? '99+' : String(n); b.title = n ? `Developer console (F12): ${n} error${n === 1 ? '' : 's'} on this page` : 'Developer console (F12)'; b.setAttribute('aria-label', n ? `Developer console, ${n} error${n === 1 ? '' : 's'}` : 'Developer console'); }
  // Header readouts (Settings > Resources > Header): CPU is off and RAM is on until chosen otherwise. With both off the whole readout goes.
  const showCpu = S.ui && S.ui.showCpu === true, showRam = !(S.ui && S.ui.showRam === false);
  $('#hm-cpu').hidden = !showCpu; $('#hm-mem').hidden = !showRam; $('#res').hidden = !showCpu && !showRam;
  $('#keys').setAttribute('aria-pressed', String(S.sidePanel === 'passwords'));
  $('#sessions').setAttribute('aria-pressed', String(S.sidePanel === 'sessions'));
}
function render() {
  renderLayout(); renderTabs(); renderSidebar(); renderStage(); renderToolbar(); syncRing();
  if (typeof window.tkLogRefresh === 'function') window.tkLogRefresh();   // Settings > Timed actions log, while it is open
  if (S.recovered && !render.warned) { render.warned = true; toast('Saved website list was unreadable. A backup was kept and the list was reset.'); }
}

async function addWebsite() {
  await call('ws:add', '', (S && S.homeUrl) || '', { fresh: true });
}

async function closeWebsite(ws) {
  // Closing keeps the website's accounts (see store.closeWorkspace): adding the site again brings them back, so there is nothing to confirm.
  await call('ws:close', ws.id);
}
async function renameSession(s) {
  const v = await ask({ title: 'Rename account', confirm: 'Save', fields: [{ name: 'label', label: 'Name', value: s.label }] });
  if (v) await call('sess:rename', s.id, v.label);
}
async function removeGoogle(g) {
  const v = await ask({ title: `Remove ${g.label}?`, danger: true, confirm: 'Remove',
    body: 'This forgets the saved Google account in this app. Sessions that already used it stay signed in. Your Google account is not deleted.' });
  if (v) await call('google:remove', g.id);
}
// Chrome-style "Choose an account": the saved Google accounts, shown over the window whenever the current session
// reaches a Google sign-in page. Tick one, several or all. Accounts already signed in on another session of this
// website are not listed again.
function chooseGoogle(p) {
  const sid = p.sid, prov = p.provider || 'google';
  const scrim = $('#scrim'), form = $('#dialog');
  const s = S && S.sessions.find(x => x.id === sid), ws = s && S.workspaces.find(w => w.id === s.workspaceId);
  if (!scrim.hidden || !s) { if (s) sb.invoke('google:another', sid); return; }
  // Every signed-in saved account is listed, including ones whose session is Closed. Picking one that already has a
  // session on this website switches to (reopens) it.
  const accts = S.googleAccounts.filter(g => g.signedIn && (g.provider || 'google') === prov);
  const have = g => S.sessions.find(x => x.workspaceId === s.workspaceId && x.status === 'assigned' && x.googleId === g.id);
  if (!accts.length) { sb.invoke('google:another', sid); return; }
  const boxes = accts.map(g => el('input', { type: 'checkbox', value: g.id, 'aria-label': g.label }));
  const go = el('button', { type: 'button', class: 'btn primary', disabled: true }, 'Continue');
  const all = el('button', { type: 'button', class: 'lnk' }, 'Select all');
  const picked = () => boxes.filter(b => b.checked).map(b => b.value);
  const sync = () => {
    const n = picked().length;
    go.disabled = !n; go.textContent = n > 1 ? `Sign in to ${n} accounts` : 'Continue';
    all.textContent = n === boxes.length ? 'Clear all' : 'Select all';
  };
  const done = fn => { scrim.hidden = true; form.onkeydown = null; form.onsubmit = null; sb.invoke('ui:modal', false); if (fn) fn(); };
  boxes.forEach(b => b.addEventListener('change', sync));
  all.onclick = () => { const on = picked().length !== boxes.length; boxes.forEach(b => { b.checked = on; }); sync(); };
  go.onclick = () => { const ids = picked(); if (ids.length) done(() => call('sess:useGoogleMany', sid, ids)); };
  const another = () => done(() => sb.invoke('google:another', sid));   // continue on Google's own sign-in to add a new account
  const cancel = () => done(() => sb.invoke('google:cancel', sid));
  fill(form,
    el('h3', { id: 'dlg-title' }, 'Choose an account'),
    el('p', {}, `${p.label || 'Google'} · to continue to ${ws ? ws.label : 'this site'}`),
    el('div', { class: 'gscroll' }, ...accts.map((g, i) => {
      const h = have(g);
      return el('label', { class: 'gcheck' }, boxes[i],
        el('div', { class: 'avatar sm', style: `background:hsl(${hue(g.id)} 45% 38%)` }, g.label.slice(0, 1).toUpperCase()),
        el('div', { class: 'text' }, el('div', { class: 'label', title: g.label }, g.label),
          h ? el('div', { class: 'sub' }, h.open ? 'Open on this website' : 'Closed. Will reopen') : null));
    })),
    accts.length > 1 ? el('div', { class: 'picklinks' }, all) : null,
    el('div', { class: 'buttons' }, el('button', { type: 'button', class: 'btn', onclick: cancel }, 'Cancel'),
      el('button', { type: 'button', class: 'btn', onclick: another }, 'Use another account'), go));
  form.onsubmit = e => { e.preventDefault(); go.click(); };
  form.onkeydown = e => { if (e.key === 'Escape') cancel(); };
  sb.invoke('ui:modal', true).then(() => { scrim.hidden = false; boxes[0].focus(); });
}
// The alarm window (v51: the highlight colour has its own window, highlightDialog below). Time: None, In (minutes from now) or At (a time of day, the way
// the alarm is saved and shown). Sound: needs a time. The account's highlight colour is kept exactly as it is.
// "Reuse" lists the alarms already set on other accounts and the ones used lately; choosing one fills the form (nothing is set until Set is pressed).
// No time chosen and Set pressed clears the alarm's time (and the highlight stays).
function alarmDialog(s) {
  const scrim = $('#scrim'), form = $('#dialog');
  if (!scrim.hidden) return;
  const now = Date.now(), cur = s.alarm || {}, h12 = Alarm.use12h(), pad = Alarm.pad;
  const live = cur.at && cur.at > now;
  let mode = live ? 'at' : 'none', pm = false;
  const color = cur.color || null, keep = cur.keep === true;   // not changed here
  const start = live ? Alarm.clockOf(cur.at) : Alarm.suggest(now);
  const err = el('div', { class: 'serr alarmerr', role: 'alert' });
  const hourSel = el('select', { class: 'tsel', 'aria-label': 'Hour' }, ...(h12 ? Array.from({ length: 12 }, (_, i) => i + 1) : Array.from({ length: 24 }, (_, i) => i)).map(v => el('option', { value: String(v) }, h12 ? String(v) : pad(v))));
  const minSel = el('select', { class: 'tsel', 'aria-label': 'Minute' }, ...Array.from({ length: 60 }, (_, i) => el('option', { value: String(i) }, pad(i))));
  const apBtns = [['am', 'AM'], ['pm', 'PM']].map(([v, t]) => el('button', { type: 'button', class: 'seg ap', 'data-v': v, onclick: () => { pm = v === 'pm'; paint(); } }, t));
  const readClock = () => { let h = Number(hourSel.value); if (h12) h = (h % 12) + (pm ? 12 : 0); return pad(h) + ':' + pad(Number(minSel.value)); };
  const setClock = ({ h, m }) => { hourSel.value = String(h12 ? (h % 12 || 12) : h); minSel.value = String(m); pm = h >= 12; };
  setClock(start);
  const when = el('div', { class: 'shint alarmwhen', role: 'status' });
  const mins = el('input', { type: 'number', class: 'minsin', min: '1', max: String(Alarm.MAX_MINUTES), step: '1', inputmode: 'numeric', placeholder: 'minutes', 'aria-label': 'Minutes from now', autocomplete: 'off' });
  const sound = el('input', { type: 'checkbox', checked: !!cur.sound, 'aria-label': 'Play a sound when the time is reached' });
  const chipsIn = [5, 10, 15, 30, 60, 120].map(n => el('button', { type: 'button', class: 'chip', onclick: () => { mins.value = String(n); err.textContent = ''; paint(); } }, n < 60 ? n + ' min' : (n / 60) + ' h'));
  const modeBtns = [['none', 'No time'], ['in', 'In'], ['at', 'At']].map(([v, t]) => el('button', { type: 'button', class: 'seg', role: 'radio', 'data-v': v, onclick: () => { mode = v; err.textContent = ''; paint(); } }, t));
  const paneNone = el('div', { class: 'pane' }, el('p', { class: 'shint' }, 'No alarm time. Choose In or At to set one.'));
  const paneIn = el('div', { class: 'pane' }, el('div', { class: 'chips' }, ...chipsIn), el('label', { class: 'minsrow' }, el('span', {}, 'or'), mins, el('span', {}, 'minutes from now')));
  const paneAt = el('div', { class: 'pane' }, el('div', { class: 'timebox' }, hourSel, el('span', { class: 'tcolon', 'aria-hidden': 'true' }, ':'), minSel, h12 ? el('div', { class: 'apwrap', role: 'group', 'aria-label': 'AM or PM' }, ...apBtns) : null), when);
  const panes = { none: paneNone, in: paneIn, at: paneAt };
  // Alarms to reuse: set on other accounts (still waiting) first, then used lately.
  const reuse = []; const seen = new Set();
  const addReuse = (e, who) => { const k = e.clock + '|' + (e.sound ? 1 : 0); if (!seen.has(k) && reuse.length < 8) { seen.add(k); reuse.push({ ...e, who }); } };
  for (const x of S.sessions) if (x.id !== s.id && x.status === 'assigned' && x.alarm && x.alarm.at && x.alarm.at > now) addReuse({ clock: Alarm.hm(x.alarm.at), sound: !!x.alarm.sound }, x.label);
  for (const e of ((S.ui && S.ui.recentAlarms) || [])) addReuse(e, '');
  const paint = () => {
    for (const b of modeBtns) b.setAttribute('aria-checked', String(b.dataset.v === mode));
    for (const [k, p] of Object.entries(panes)) p.hidden = k !== mode;
    for (const b of apBtns) b.setAttribute('aria-pressed', String(b.dataset.v === (pm ? 'pm' : 'am')));
    chipsIn.forEach((b, i) => b.setAttribute('aria-pressed', String(mins.value === String([5, 10, 15, 30, 60, 120][i]))));
    sound.disabled = mode === 'none'; if (mode === 'none') sound.checked = false;
    if (mode === 'at') { const at = Alarm.atOf(readClock(), Date.now()); when.textContent = at ? `Rings ${Alarm.dayWord(at, Date.now())} at ${Alarm.fmt(readClock(), h12)}` : ''; }
  };
  hourSel.addEventListener('change', paint); minSel.addEventListener('change', paint); mins.addEventListener('input', paint);
  const done = fn => { scrim.hidden = true; form.onsubmit = null; form.onkeydown = null; sb.invoke('ui:modal', false); if (fn) fn(); };
  const clearBtn = (cur.at ? el('button', { type: 'button', class: 'btn', onclick: () => done(() => color ? call('alarm:set', s.id, { color, keep: false }) : call('alarm:clear', s.id)) }, 'Clear alarm') : null);
  const useReuse = e => { mode = 'at'; const [h, m] = e.clock.split(':').map(Number); setClock({ h, m }); sound.checked = !!e.sound; err.textContent = ''; paint(); };
  const status = live ? `Set for ${Alarm.fmt(Alarm.hm(cur.at), h12)} (${Alarm.dayWord(cur.at, now)}, in ${Alarm.minutesLeft(cur.at, now)} min).` : '';
  fill(form,
    el('h3', { id: 'dlg-title' }, `Alarm: ${s.label}`),
    status ? el('p', { class: 'alarmstatus' }, status) : null,
    el('div', { class: 'segs', role: 'radiogroup', 'aria-label': 'When' }, ...modeBtns),
    paneNone, paneIn, paneAt,
    reuse.length ? el('div', { class: 'reuse' }, el('span', { class: 'alarmlbl' }, 'Reuse an alarm'),
      el('div', { class: 'chips' }, ...reuse.map(e => el('button', { type: 'button', class: 'chip reusechip', title: `${Alarm.fmt(e.clock, h12)}${e.sound ? ', with sound' : ''}${e.who ? ' (set on ' + e.who + ')' : ''}`, onclick: () => useReuse(e) },
        Alarm.fmt(e.clock, h12), e.sound ? el('span', { class: 'cs', 'aria-hidden': 'true' }, ' ♪') : null)))) : null,
    el('label', { class: 'gcheck alarmsound' }, sound, el('span', {}, 'Play a sound when the time is reached')),
    err,
    el('div', { class: 'buttons' }, clearBtn, el('button', { type: 'button', class: 'btn', onclick: () => done() }, 'Cancel'), el('button', { type: 'submit', class: 'btn primary' }, 'Set')));
  paint();
  form.onsubmit = async e => {
    e.preventDefault();
    if (mode === 'in' && !mins.value) { err.textContent = 'Enter the minutes, or pick one above.'; return; }
    const input = mode === 'at' ? { clock: readClock(), color, keep, sound: sound.checked } : mode === 'in' ? { minutes: mins.value, color, keep, sound: sound.checked } : { color };
    const r = await sb.invoke('alarm:set', s.id, input);
    if (r.ok) done(); else err.textContent = r.error || 'Could not set the alarm.';
  };
  form.onkeydown = e => { if (e.key === 'Escape') done(); };
  sb.invoke('ui:modal', true).then(() => { scrim.hidden = false; (mode === 'at' ? hourSel : mode === 'in' ? mins : form.querySelector('.seg')).focus(); });
}

// The highlight window (v51): the row's background colour. It is removed when the alarm goes off, unless "Remove the highlight when the alarm goes off" is
// unticked (then it stays until cleared). With no alarm time the highlight always stays until cleared. Saving keeps the alarm's time and sound as they are.
function highlightDialog(s, ids) {   // ids (v77): several picked accounts get the same colour
  const scrim = $('#scrim'), form = $('#dialog');
  if (!scrim.hidden) return;
  const cur = s.alarm || {}; let color = cur.color || null;
  const hasTime = cur.at != null;
  const err = el('div', { class: 'serr alarmerr', role: 'alert' });
  const picker = el('input', { type: 'color', class: 'swcustom', value: color || '#3e63dd', 'aria-label': 'Choose another colour', title: 'Another colour' });
  const remove = el('input', { type: 'checkbox', checked: cur.keep !== true, disabled: !hasTime, 'aria-label': 'Remove the highlight when the alarm goes off' });
  const swatches = [];
  const recentCols = Alarm.cleanColors((S.ui && S.ui.recentColors) || []);
  const swatch = (name, hex) => { const b = el('button', { type: 'button', class: 'sw' + (hex ? '' : ' none'), title: name, 'aria-label': name, 'data-c': hex || '', style: hex ? `background:${hex}` : null, onclick: () => { color = hex; paint(); } }, hex ? null : '×'); swatches.push(b); return b; };
  picker.addEventListener('input', () => { color = picker.value; paint(); });
  const paint = () => {
    for (const b of swatches) b.setAttribute('aria-pressed', String(b.dataset.c === (color || '')));
    picker.classList.toggle('on', !!color && !Alarm.PALETTE.some(p => p[1] === color) && !recentCols.includes(color));
  };
  const done = fn => { scrim.hidden = true; form.onsubmit = null; form.onkeydown = null; sb.invoke('ui:modal', false); if (fn) fn(); };
  const sameTime = c => (hasTime ? { at: cur.at, sound: cur.sound === true, color: c } : { color: c });
  const clearBtn = cur.color ? el('button', { type: 'button', class: 'btn', onclick: () => done(() => hasTime ? call('alarm:set', s.id, sameTime(null)) : call('alarm:clear', s.id)) }, 'Clear highlight') : null;
  fill(form,
    el('h3', { id: 'dlg-title' }, ids ? `Highlight ${ids.length} accounts` : `Highlight: ${s.label}`),
    cur.color ? el('p', { class: 'alarmstatus' }, 'A highlight colour is set.') : null,
    el('div', { class: 'alarmcolor' }, el('span', { class: 'alarmlbl' }, 'Highlight colour'),
      el('div', { class: 'swatches', role: 'group', 'aria-label': 'Highlight colour' }, swatch('No colour', null), ...Alarm.PALETTE.map(([n, h]) => swatch(n, h)), picker),
      recentCols.length ? el('div', { class: 'recentcols' }, el('span', { class: 'alarmlbl' }, 'Recent colours'), el('div', { class: 'swatches', role: 'group', 'aria-label': 'Recent colours' }, ...recentCols.map(h => swatch('Recent colour ' + h, h)))) : null),
    el('label', { class: 'gcheck alarmsound' }, remove, el('span', {}, 'Remove the highlight when the alarm goes off')),
    el('div', { class: 'shint' }, hasTime ? 'Unticked: the highlight stays after the alarm, until you clear it.' : 'This account has no alarm time, so the highlight stays until you clear it.'),
    err,
    el('div', { class: 'buttons' }, clearBtn, el('button', { type: 'button', class: 'btn', onclick: () => done() }, 'Cancel'), el('button', { type: 'submit', class: 'btn primary' }, 'Set')));
  paint();
  form.onsubmit = async e => {
    e.preventDefault();
    const r = await sb.invoke('alarm:set', s.id, { ...sameTime(color), keep: hasTime && color ? !remove.checked : false });
    if (r.ok) for (const other of (ids || []).filter(x => x !== s.id)) await call('alarm:set', other, { color, keep: false });
    if (r.ok) done(); else err.textContent = r.error || 'Could not set the highlight.';
  };
  form.onkeydown = e => { if (e.key === 'Escape') done(); };
  sb.invoke('ui:modal', true).then(() => { scrim.hidden = false; (form.querySelector('.sw[aria-pressed=true]') || form.querySelector('.sw')).focus(); });
}
// The sound: two soft tones, repeated every two seconds while an alarm that asked for sound is ringing. Drawn with Web Audio (no file to load).
// It starts when the page is told an alarm is ringing, and stops when none is.
let ringTimer = null, audioCtx = null;
function ringOnce() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime;
    [[880, 0], [1175, 0.22]].forEach(([f, d]) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.25, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.35);
      o.start(t0 + d); o.stop(t0 + d + 0.4);
    });
  } catch { /* no audio device: the pulse and the taskbar flash still show it */ }
}
function syncRing() {
  const want = !!S && S.sessions.some(x => x.alarmState === 'ringing' && x.alarm && x.alarm.sound);
  if (want && !ringTimer) { ringOnce(); ringTimer = setInterval(ringOnce, 2000); }
  else if (!want && ringTimer) { clearInterval(ringTimer); ringTimer = null; }
}

async function removeSessions(ids) {
  const names = S.sessions.filter(x => ids.includes(x.id)).map(x => x.label);
  const v = await ask({ title: `Remove ${names.length} accounts?`, danger: true, confirm: 'Remove accounts',
    body: `${names.join(', ')}. This deletes their saved data from this computer and signs you out of them here. The online accounts are not deleted.` });
  if (v) { for (const id of ids) await call('sess:remove', id); clearPicked(); }
}
async function removeSession(s) {
  const pending = s.status === 'pending';
  const v = await ask({ title: pending ? 'Discard this session?' : `Remove ${s.label}?`, danger: true, confirm: pending ? 'Discard' : 'Remove account',
    body: 'This deletes the session’s saved data from this computer and signs you out of it here. The online account is not deleted.' });
  if (v) await call('sess:remove', s.id);
}

$('#home').onclick = () => { if (S && S.nav.home) call('nav:go', S.nav.home); };
$('#toolbar').addEventListener('submit', async e => { e.preventDefault(); if ($('#address').readOnly) return; const r = await call('nav:go', $('#address').value); if (r.ok) $('#address').blur(); });
$('#back').onclick = () => call('nav:back');
$('#forward').onclick = () => call('nav:forward');
$('#back').replaceChildren(icon('back')); $('#forward').replaceChildren(icon('forward')); $('#reload').replaceChildren(icon('reload'));
$('#reload').onclick = () => call('nav:reload');
$('#downloads').onclick = () => call('dl:toggle');
$('#accounts').onclick = () => call('sidebar:toggle');
// mousedown is cancelled so the menu button does not take focus: Cut/Copy/Paste then act on whatever had it.
$('#menu').addEventListener('mousedown', e => e.preventDefault());
$('#keys').addEventListener('mousedown', e => e.preventDefault());
$('#searchbtn').onclick = () => openSearch();
$('#devbtn').onclick = () => call('dev:console');
$('#keys').onclick = () => call('side:toggle', 'passwords');
$('#trafficbtn').onclick = () => call('side:toggle', 'downloads');   // v69: shown only while capturing
$('#sessions').onclick = () => call('side:toggle', 'sessions');
$('#menu').onclick = () => { const r = $('#menu').getBoundingClientRect(); call('menu:open', { x: r.right - 4, y: r.bottom + 2 }); };
function renderDownloads(p) {
  const b = $('#downloads'), bar = b.querySelector('.bar');
  b.classList.toggle('busy', p.active > 0);
  bar.hidden = !p.active;
  bar.style.setProperty('--p', Math.round((p.progress || 0) * 100) + '%');
  b.title = p.active ? `Downloads: ${p.active} in progress (Ctrl+J)` : 'Downloads (Ctrl+J)';
}
$('#address').addEventListener('focus', e => e.target.select());
$('#address').addEventListener('input', () => { addrDirty = true; });
$('#address').addEventListener('blur', () => { addrDirty = false; if (S) renderToolbar(); });
window.addEventListener('keydown', e => {
  if (e.key === 'F12') { e.preventDefault(); call('dev:console'); return; }
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.shiftKey && e.key.toLowerCase() === 'i') { e.preventDefault(); call('dev:console'); return; }
  if (e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); call('pm:suggest'); return; }
  if (e.key === 'l') { e.preventDefault(); $('#address').focus(); }
  else if (e.key === 't') { e.preventDefault(); addWebsite(); }
  else if (e.key === 'r') { e.preventDefault(); call('nav:reload'); }
  else if (e.key === 'f') { e.preventDefault(); call('find:open'); }
  else if (e.key === 'j') { e.preventDefault(); call('dl:toggle'); }
  else if (e.key === 'k') { e.preventDefault(); openSearch(); }
});
sb.on('state', s => { S = s; render(); });
sb.on('notice', toast);
sb.on('ctx', async ({ action, id, ids, steps }) => {
  if (action === 'starturl') {   // a website tab, not an account
    const ws = S && S.workspaces.find(x => x.id === id); if (!ws) return;
    const v = await ask({ title: 'Change start address', confirm: 'Save', body: 'The address this website tab starts on. Notes and links must be on the same website as this address.', fields: [{ name: 'url', label: 'Address', value: ws.startUrl === 'about:blank' ? '' : ws.startUrl }] });
    if (v) { const r = await call('ws:starturl', id, v.url); if (r && r.ok) toast('Start address changed.'); }
    return;
  }
  const s = S && S.sessions.find(x => x.id === id); if (!s) return;
  if (action === 'removemany') return removeSessions(ids); if (action === 'rename') renameSession(s); else if (action === 'remove') removeSession(s); else if (action === 'alarm') alarmDialog(s); else if (action === 'highlight') highlightDialog(s, ids); else if (action === 'watch') watchDialog(s); else if (action === 'tasks') taskDialog(s, Array.isArray(steps) ? steps : null);
});
sb.on('downloads', renderDownloads);
// Drag the edge of the accounts panel to resize it. The page shows the new width at once; the app moves the page views to match and keeps
// the width when the mouse is let go (arrow keys also work).
(function () {
  const grip = $('#sbgrip'), MIN = 64, MAX = 460, MINI = 64, FULL_MIN = 180;
  let raf = 0, last = 0;
  const apply = (w, commit) => {
    w = Math.round(w); w = w < 140 ? MINI : Math.max(FULL_MIN, Math.min(MAX, w)); last = w;   // narrower than 140: the avatar column
    document.documentElement.style.setProperty('--sbw-user', w + 'px');
    if (commit) { cancelAnimationFrame(raf); raf = 0; call('layout:sidebar', w, true); }
    else if (!raf) raf = requestAnimationFrame(() => { raf = 0; call('layout:sidebar', last, false); });
  };
  grip.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('drag'); });
  grip.addEventListener('pointermove', e => { if (grip.hasPointerCapture(e.pointerId)) apply(e.clientX, false); });
  const end = e => { if (!grip.hasPointerCapture(e.pointerId)) return; grip.releasePointerCapture(e.pointerId); grip.classList.remove('drag'); apply(e.clientX, true); };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  grip.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); const now = last || parseInt(getComputedStyle(document.body).getPropertyValue('--sbw')) || 240;
    apply(e.key === 'ArrowLeft' && now <= FULL_MIN ? MINI : e.key === 'ArrowRight' && now <= MINI ? FULL_MIN : now + (e.key === 'ArrowRight' ? 16 : -16), true);
  });
})();
$('#res').setAttribute('role', 'button'); $('#res').tabIndex = 0; $('#res').setAttribute('aria-label', 'App resource use. Open the breakdown in Settings');
$('#res').addEventListener('click', () => openSettings('resources'));
$('#res').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSettings('resources'); } });
const mb = n => n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(1) + ' GB' : Math.round(n / 1024 ** 2) + ' MB';
// The colour behind CPU and RAM. It is blended over whatever the toolbar's colour is, so the text colour is picked against that blend.
function toolbarRgb() {
  for (let n = $('#res'); n; n = n.parentElement) { const m = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/.exec(getComputedStyle(n).backgroundColor); if (m && (m[4] === undefined || +m[4] > 0.5)) return { r: +m[1], g: +m[2], b: +m[3] }; }
  return { r: 255, g: 255, b: 255 };
}
function paintHeat(id, load, base) {
  const h = Heat.heat(load, base), e = $(id);
  e.style.backgroundColor = h.bg; e.style.color = h.fg; e.classList.toggle('hot', !!h.fg);
}
sb.on('res', r => {
  const share = r.sys && r.sys.total ? r.mem / r.sys.total * 100 : null;   // the app's share of this computer's memory
  const all = r.sys ? Math.round(r.sys.mem) : null, fmt = v => v >= 10 ? Math.round(v) + '%' : v.toFixed(1) + '%';
  $('#res-cpu').textContent = Math.round(r.cpu) + '%' + (r.sys ? ' of ' + Math.round(r.sys.cpu) + '%' : '');   // this app, then the whole computer
  $('#res-mem').textContent = share == null ? mb(r.mem) : fmt(share) + (all == null ? '' : ' of ' + all + '%');
  if (r.sys) {
    paintHeat('#hm-cpu', r.sys.cpu, toolbarRgb());
    // The bar under RAM: the coloured part is this app, the grey part is everything else using memory, the rest is free.
    const mine = Math.max(0, Math.min(100, share || 0)), used = Math.max(mine, Math.min(100, r.sys.mem)), t = Math.min(1, r.sys.mem / 100);
    const a = $('#mb-app'), o = $('#mb-other');
    a.style.width = mine + '%'; a.style.backgroundColor = `hsl(${Math.round(120 * (1 - t))} 80% 45%)`;
    o.style.width = (used - mine) + '%';
  }
  $('#res').title = `Whole app, all tabs and accounts (${r.procs} processes)\nCPU: ${r.cpu.toFixed(1)}% of this computer\nMemory: ${share == null ? mb(r.mem) : share.toFixed(1) + '% of this computer (' + mb(r.mem) + ')'}\n` +
    Object.entries(r.by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${k}: ${mb(v)}`).join('\n') +
    (r.sys ? `\n\nComputer memory: ${all}% used in total (${share == null ? '?' : share.toFixed(1)}% by this app, ${share == null ? '?' : Math.max(0, all - share).toFixed(1)}% by other programs)\nIn the RAM bar: colour = this app, grey = other programs, empty = free.\nThe colour behind CPU is the whole computer: clear = plenty of room, red = none left.` : '');
});
sb.on('focus-address', () => $('#address').focus());
sb.on('google-chooser', p => chooseGoogle(p));
sb.on('new-website', addWebsite);
sb.on('open-settings', () => openSettings());
sb.on('open-search', () => openSearch());
sb.invoke('state:get').then(r => { if (r.ok) { S = r.value; render(); } });
sb.invoke('dl:list').then(r => { if (r.ok) renderDownloads(r.value); });

// State change: watch the account's page for an element to appear, disappear or change, then act. Separate from Timed actions (v53).
async function watchDialog(s) {
  const r = await call('watch:get', s.id); const w = (r.ok && r.value) || {};
  const form = $('#dialog'), scrim = $('#scrim');
  const locText = w.loc ? (w.loc.css || w.loc.text || w.loc.label || w.loc.id || '') : '';
  const what = el('input', { name: 'what', value: locText, placeholder: 'Words on the element, or a selector such as #banner or .toast', maxlength: 300, autocomplete: 'off' });
  const kind = el('select', { name: 'kind' }, ...[['appears', 'appears'], ['disappears', 'disappears'], ['changes', 'changes (its text or state)']].map(([v, t]) => el('option', { value: v, selected: (w.kind || 'appears') === v }, t)));
  const box = (name, text, on) => { const c = el('input', { type: 'checkbox', name }); c.checked = !!on; return { c, row: el('label', { class: 'chk' }, c, el('span', {}, text)) }; };
  const run = box('run', 'Run this account’s timed action steps', w.run), msg = box('message', 'Show a message', w.kind ? w.message : true),
    alm = box('alarm', 'Ring the alarm (with sound)', w.alarm), keep = box('keep', 'Keep watching after it fires (otherwise it switches off)', w.keep);
  const color = el('input', { type: 'color', name: 'color', value: w.color || '#e5a50a' }), useColor = box('usecolor', 'Highlight the account', !!w.color);
  const on = box('on', 'Watching is on', w.kind ? w.on : true);
  const err = el('div', { class: 'err', role: 'alert' });
  const done = fn => { scrim.hidden = true; form.onsubmit = null; form.onkeydown = null; sb.invoke('ui:modal', false); if (fn) fn(); };
  const css = /^[#.\[]|[>\[]/;
  fill(form, el('h3', { id: 'dlg-title' }, `State change: ${s.label}`),
    el('p', { class: 'hint' }, 'Watches this account’s page (while it is open) and acts when the element below appears, disappears or changes. What is on the page when you save is the starting point, so something already there does not fire “appears”.'),
    el('label', {}, el('span', {}, 'Element'), what), el('label', {}, el('span', {}, 'Fire when it'), kind),
    el('div', { class: 'tklbl' }, 'Then'), run.row, msg.row, alm.row, el('label', { class: 'chk' }, useColor.c, el('span', {}, 'Highlight the account'), color), keep.row, on.row,
    el('div', { class: 'hint' }, 'At most once a minute. It does not open closed accounts.'), err,
    el('div', { class: 'buttons' },
      w.kind ? el('button', { type: 'button', class: 'btn', onclick: async () => { await call('watch:clear', s.id); done(); } }, 'Remove') : null,
      el('button', { type: 'button', class: 'btn', onclick: () => done() }, 'Cancel'),
      el('button', { type: 'submit', class: 'btn primary' }, 'Save')));
  form.onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    const t = what.value.trim(); if (!t) { err.textContent = 'Say which element to watch for.'; return; }
    const res = await sb.invoke('watch:set', s.id, { on: on.c.checked, kind: kind.value, loc: css.test(t) ? { css: t } : { text: t }, run: run.c.checked, message: msg.c.checked, alarm: alm.c.checked, color: useColor.c.checked ? color.value : null, keep: keep.c.checked });
    if (!res.ok) { err.textContent = res.error; return; }
    done(() => toast('State change saved.'));
  };
  form.onkeydown = e => { if (e.key === 'Escape') done(); };
  sb.invoke('ui:modal', true).then(() => { scrim.hidden = false; what.focus(); });
}

// Copied time or date (v53, v58): the offer itself is a small window above the page (main.js, toast kind 'clip'). Its "Edit…" and "Open Timed actions" buttons land here.
sb.on('clip:edit', p => {
  if (!$('#scrim').hidden) return;
  const s = S.sessions && S.sessions.find(x => x.id === p.id); if (!s) return;
  taskDialog(s, null, p.time, p.date);
});
