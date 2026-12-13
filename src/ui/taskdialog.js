'use strict';
// The "Timed actions" dialog (v38): the steps of one account's timed action, its schedule, and its log. Opened from the account's right-click menu.
// Uses the page's shared helpers from ui.js ($, el, fill, icon, call, toast, S, sb) and the pure rules in tasks.js.
// What the person has typed into the dialog but not saved yet. It survives the trip to the website while recording (the dialog closes then reopens), so
// Cancel really does throw away everything, and only Save sets it on the account.
let tkDraft = null, tkPaste = null;

// Screenshots of a failed timed action (v48): the whole run, one picture per step, kept in memory by the app. Used by the account's Recent runs and by Settings.
function addShotLink(li, rid, title) {
  if (!rid) return;
  sb.invoke('task:shotlist').then(r => {
    if (!(r.ok && Array.isArray(r.value) && r.value.includes(rid))) return;
    li.append(' ', el('button', { type: 'button', class: 'btn tkshotbtn', onclick: () => openShots(rid, title) }, 'Screenshots'));
  });
}
async function openShots(rid, title) {
  const r = await sb.invoke('task:shots', rid);
  if (!r.ok || !r.value || !r.value.frames.length) { toast('Those screenshots are no longer kept. They are cleared when the app closes.'); return; }
  const data = r.value; let i = 0;
  const img = el('img', { class: 'shotimg', alt: '' }), cap = el('div', { class: 'shotcap', role: 'status' }), count = el('span', { class: 'shint' });
  const note = el('div', { class: 'shint' }, data.message || '');
  const paint = () => { const f = data.frames[i]; img.src = f.url; img.alt = f.label; cap.textContent = (f.attempt > 1 ? `Try ${f.attempt}: ` : '') + f.label; cap.className = 'shotcap' + (f.ok ? '' : ' bad'); count.textContent = `${i + 1} of ${data.frames.length}`; prev.disabled = i === 0; next.disabled = i === data.frames.length - 1; };
  const prev = el('button', { type: 'button', class: 'btn', onclick: () => { if (i > 0) { i--; paint(); } } }, '‹ Previous');
  const next = el('button', { type: 'button', class: 'btn', onclick: () => { if (i < data.frames.length - 1) { i++; paint(); } } }, 'Next ›');
  const close = () => { ov.remove(); };
  const save = el('button', { type: 'button', class: 'btn', onclick: async () => { const s = await sb.invoke('task:shotsave', rid); if (s.ok && s.value) toast('Saved all the screenshots as one web page.'); else if (!s.ok) toast(s.error); } }, 'Save all as a web page');
  const ov = el('div', { class: 'shotview', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Screenshots of the run', tabindex: '-1', onkeydown: e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === 'ArrowRight') { e.preventDefault(); next.click(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); prev.click(); } } },
    el('div', { class: 'shotbox' }, el('div', { class: 'shothead' }, el('strong', {}, title || data.label), el('button', { type: 'button', class: 'btn', onclick: close }, 'Close')), note, cap, img,
      el('div', { class: 'buttons' }, prev, count, next, save)));
  document.body.append(ov); paint(); ov.focus();
}
// The clock icon on an account (v50): go to the account and the page its timed action runs on.
async function openTaskPage(id) {
  const r = await sb.invoke('task:openpage', id); if (!r.ok) { toast(r.error); return; }
  const MSG = { nopage: 'This timed action has no saved page, so the account was just opened.', othersite: 'The saved page is on a different website from the one this account is on, so it was left where it is.', loaded: 'Opened the page the timed action runs on.', there: 'Already on the page the timed action runs on.' };
  if (MSG[r.value]) toast(MSG[r.value]);
}
let tkTimer = null;
const unhook = () => { if (tkTimer) { clearInterval(tkTimer); tkTimer = null; } if (tkPaste) { document.removeEventListener('paste', tkPaste, true); tkPaste = null; } };
function taskDialog(s, recorded, prefillTime, prefillDate) {
  const scrim = $('#scrim'), form = $('#dialog');
  if (!scrim.hidden) return;
  unhook(); const dr = tkDraft && tkDraft.id === s.id ? tkDraft : null; if (!dr) tkDraft = null;
  const now = Date.now(), h12 = Alarm.use12h(), t0 = s.task || { steps: [], schedule: null, show: null, log: [] };
  const steps = (dr ? dr.steps : t0.steps).map(x => JSON.parse(JSON.stringify(x)));
  if (recorded && recorded.length) { for (const x of recorded) if (steps.length < Tasks.MAX_STEPS) steps.push(x); }
  let openAt = -1, show = dr ? dr.show : t0.show;
  // The page this account is on when the window is opened is saved with the action (kept until you use another page or clear it). A retry after a failure loads it again.
  let pageUrl = dr ? dr.url : (t0.url || null);
  const urlText = el('span', { class: 'tkurl' });
  const paintUrl = () => { urlText.textContent = pageUrl || 'None saved. A retry will just reload the page.'; urlText.title = pageUrl || ''; if (typeof paintWarn === 'function') paintWarn(); };
  // The dialogs showing on the page now, kept compactly with the action so a failure can say what is new (v47).
  let base = dr ? dr.base : (t0.base || null);
  const grabBase = async () => { const r = await sb.invoke('task:survey', s.id); if (r.ok && r.value) base = r.value; };
  const grabUrl = async () => { const r = await sb.invoke('task:pageurl', s.id); if (r.ok && r.value) { pageUrl = r.value; paintUrl(); grabBase(); } };
  if (!pageUrl) grabUrl(); else if (!base) grabBase();
  // v49: say plainly when the saved page is not the page the account is on now (checked on opening and every 2 seconds while the window is open).
  const urlWarn = el('div', { class: 'tkwarn', role: 'status' });
  let nowUrl = null;
  const paintWarn = () => {
    const same = pageUrl && nowUrl && Tasks.samePage(nowUrl, pageUrl);
    let msg = '', cls = 'tkwarn';
    if (!pageUrl) { msg = 'No page saved. A run will use whatever page the account is on.'; cls += ' info'; }
    else if (!nowUrl) { msg = ''; }
    else if (same) { msg = 'Matches the page this account is on.'; cls += ' info'; }
    else if (!Tasks.sameSite(nowUrl, pageUrl)) msg = `Warning: the saved page is on a different website from the one this account is on now (${nowUrl}). It will not be loaded, so the run will use the page the account is on.`;
    else msg = `Warning: this account is on a different page now (${nowUrl}). When this runs it will load the saved page first.`;
    urlWarn.textContent = msg; urlWarn.className = cls; urlWarn.hidden = !msg;
  };
  const checkNow = async () => { const r = await sb.invoke('task:pageurl', s.id); nowUrl = r.ok && r.value ? r.value : null; paintWarn(); };
  checkNow(); tkTimer = setInterval(() => { if (scrim.hidden) { clearInterval(tkTimer); tkTimer = null; } else checkNow(); }, 2000);
  const sched0 = t0.schedule;
  const err = el('div', { class: 'serr alarmerr', role: 'alert' });
  const done = fn => { tkDraft = null; unhook(); scrim.hidden = true; form.classList.remove('tkwide'); form.onsubmit = null; form.onkeydown = null; sb.invoke('ui:modal', false); if (fn) fn(); };

  // ---- Schedule
  // The schedule is on once it has a time and the dialog is saved. It starts as "Once"; "No schedule" takes it away (the steps stay).
  const d0 = dr ? dr.sched : null;
  const kind = el('select', { 'aria-label': 'How often' }, ...[['once', 'Once'], ['daily', 'Every day'], ['days', 'Chosen days'], ['off', 'No schedule']].map(([v, t]) => el('option', { value: v, selected: (d0 ? d0.kind : prefillDate ? 'once' : sched0 ? sched0.kind : 'once') === v }, t)));
  const days = new Set(d0 ? d0.days : sched0 && sched0.days ? sched0.days : [1, 2, 3, 4, 5]);
  const dayBtns = Tasks.DAYS.map((d, i) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(days.has(i)), onclick: e => { if (days.has(i)) days.delete(i); else days.add(i); e.currentTarget.setAttribute('aria-pressed', String(days.has(i))); paintSched(); } }, d));
  const dateIn = el('input', { type: 'date', 'aria-label': 'Date', value: d0 ? d0.date : prefillDate ? prefillDate : sched0 && sched0.date ? sched0.date : (() => { if (!prefillTime) return Tasks.ymd(now); const [ph, pm] = prefillTime.split(':').map(Number), nd = new Date(now); return (ph * 60 + pm) <= (nd.getHours() * 60 + nd.getMinutes()) ? Tasks.ymd(now + 86400000) : Tasks.ymd(now); })() });
  const timeIn = el('input', { type: 'time', 'aria-label': 'Time', value: d0 ? d0.time : prefillTime ? prefillTime : sched0 ? sched0.time : '' });
  const when = el('div', { class: 'shint', role: 'status' });
  const clearTime = el('button', { type: 'button', class: 'btn', title: 'Take the time away. The schedule is removed when you Save; the steps stay.', onclick: () => { timeIn.value = ''; paintSched(); timeIn.focus(); } }, 'Clear time');
  const todayBtn = el('button', { type: 'button', class: 'btn', title: 'Set the date to today', onclick: () => { dateIn.value = Tasks.ymd(Date.now()); paintSched(); } }, 'Today');
  const dayRow = el('div', { class: 'chips tkdays' }, ...dayBtns), dateRow = el('div', { class: 'tkdate' }, dateIn, todayBtn);
  const schedOn = () => kind.value !== 'off' && !!timeIn.value;
  const schedFromUi = () => {
    const base = { kind: kind.value, time: timeIn.value, enabled: true, lastKey: sched0 ? sched0.lastKey : '' };
    if (kind.value === 'days') base.days = [...days].sort();
    if (kind.value === 'once') base.date = dateIn.value;
    return base;
  };
  function paintSched() {
    timeIn.hidden = kind.value === 'off'; clearTime.hidden = kind.value === 'off'; clearTime.disabled = !timeIn.value;
    dayRow.hidden = kind.value !== 'days'; dateRow.hidden = kind.value !== 'once';
    const sc = schedOn() ? Tasks.normalizeSchedule(schedFromUi()) : null, nx = sc ? Tasks.nextAt(sc, Date.now()) : null;
    const paused = ((S && S.ui) || {}).taskPause;
    when.textContent = kind.value === 'off' ? 'No schedule. You can still use Run now.' : !timeIn.value ? 'Choose a time to turn the schedule on. Until then it only runs with Run now.' : nx ? `Next run: ${Tasks.dayWord(nx, Date.now())} at ${Tasks.fmtTime(Tasks.hm(nx), h12)}. It is set when you press Save.` + (paused ? ' All timed actions are paused in Settings.' : '') : (kind.value === 'once' ? 'That time has already passed.' : 'Choose at least one day.');
  }
  for (const x of [kind, timeIn, dateIn]) x.addEventListener('change', paintSched);
  const schedBox = el('div', {}, el('div', { class: 'tksched' }, kind, timeIn, clearTime), dayRow, dateRow);

  // ---- Steps
  const list = el('ol', { class: 'tksteps' });
  const KIND = [['', 'Any element'], ['button', 'Button'], ['a', 'Link'], ['input', 'Text box']];
  const nameKey = loc => (loc && (loc.label ? 'label' : loc.text ? 'text' : loc.placeholder ? 'placeholder' : loc.name ? 'name' : 'label')) || 'label';
  const field = (label, input) => el('label', { class: 'tkf' }, el('span', {}, label), input);
  const num = (v, min, max, on, aria) => el('input', { type: 'number', min: String(min), max: String(max), value: v == null ? '' : String(v), 'aria-label': aria, oninput: e => on(e.target.value) });
  function editor(st, i, descEl) {
    const upd = () => { descEl.textContent = Tasks.describe(st); };
    const elemFields = (optional) => {
      st.loc = st.loc || {}; const k = nameKey(st.loc);
      const name = el('input', { type: 'text', value: st.loc[k] || '', placeholder: 'The name or text you see (for example Send)', 'aria-label': 'Name of the element', oninput: e => { const loc = st.loc, kk = nameKey(loc); if (e.target.value) loc[kk] = e.target.value; else delete loc[kk]; upd(); } });
      const kd = el('select', { 'aria-label': 'Kind of element', onchange: e => { if (e.target.value) st.loc.tag = e.target.value; else delete st.loc.tag; upd(); } }, ...KIND.map(([v, t]) => el('option', { value: v, selected: (st.loc.tag || '') === v }, t)));
      return [field(optional ? 'Box to click first (optional)' : 'Element', name), field('Kind', kd)];
    };
    const opt = () => el('label', { class: 'scheck' }, el('input', { type: 'checkbox', checked: !!st.optional, 'aria-label': 'Skip this step if it is not there', onchange: e => { if (e.target.checked) st.optional = true; else delete st.optional; upd(); } }), el('span', {}, 'Skip this step if it isn’t there (waits 3 seconds, then carries on)'));
    const rows = [];
    switch (st.type) {
      case 'closedialog': rows.push(el('div', { class: 'shint' }, 'Clicks the Close (or No thanks, Not now, Got it) button of a dialog that is covering the page, or presses Escape if it has none. Does nothing if there is no dialog.')); break;
      case 'click': rows.push(...elemFields(false), field('Wait up to (seconds)', num(st.timeout || Tasks.DEFAULT_TIMEOUT, 1, Tasks.MAX_TIMEOUT, v => { st.timeout = Number(v) || undefined; upd(); }, 'Seconds to wait')), opt()); break;
      case 'waitfor': rows.push(...elemFields(false), field('Wait up to (seconds)', num(st.timeout || Tasks.DEFAULT_TIMEOUT, 1, Tasks.MAX_TIMEOUT, v => { st.timeout = Number(v) || undefined; upd(); }, 'Seconds to wait')), opt()); break;
      case 'type': {
        const ta = el('textarea', { rows: '3', maxlength: String(Tasks.MAX_TEXT), 'aria-label': 'Text to type', oninput: e => { st.text = e.target.value; upd(); } }); ta.value = st.text || '';
        const clr = el('input', { type: 'checkbox', checked: !!st.clear, onchange: e => { st.clear = e.target.checked; upd(); } });
        rows.push(field('Text', ta));
        if (st.loc) rows.push(...elemFields(true), opt());
        else rows.push(el('div', { class: 'shint' }, 'Types into the box that has the cursor, so put a Click step on the box before this one.'));
        rows.push(el('label', { class: 'scheck' }, clr, el('span', {}, 'Replace what is already in the box')));
        break;
      }
      case 'key': {
        const ks = el('select', { 'aria-label': 'Key', onchange: e => { st.key = e.target.value; upd(); } }, ...Tasks.KEYS.map(k => el('option', { value: k, selected: st.key === k }, k)));
        const mod = (p, t) => el('label', { class: 'scheck' }, el('input', { type: 'checkbox', checked: !!st[p], onchange: e => { if (e.target.checked) st[p] = true; else delete st[p]; upd(); } }), el('span', {}, t));
        rows.push(field('Key', ks), el('div', { class: 'tkmods' }, mod('ctrl', 'Ctrl'), mod('shift', 'Shift'), mod('alt', 'Alt'))); break;
      }
      case 'wait': rows.push(field('Seconds', num(st.seconds, 0.5, Tasks.MAX_WAIT, v => { st.seconds = Number(v); upd(); }, 'Seconds to wait'))); break;
      case 'goto': rows.push(field('Address (on this website)', el('input', { type: 'text', value: st.url || '', placeholder: 'https://', 'aria-label': 'Address', oninput: e => { st.url = e.target.value; upd(); } }))); break;
      case 'scroll': rows.push(field('Pixels (negative scrolls up)', num(st.dy, -5000, 5000, v => { st.dy = Number(v); upd(); }, 'Pixels to scroll'))); break;
    }
    return el('div', { class: 'tkedit' }, ...rows);
  }
  function paintSteps() {
    fill(list, ...steps.map((st, i) => {
      const d = el('span', { class: 'tkd' }, Tasks.describe(st));
      const btn = (t, label, fn, dis) => el('button', { type: 'button', class: 'tkb', 'aria-label': label, title: label, disabled: !!dis, onclick: fn }, t);
      return el('li', { class: 'tkstep' + (openAt === i ? ' open' : '') },
        el('div', { class: 'tkrow' }, el('span', { class: 'tkn' }, String(i + 1)), d,
          btn('↑', 'Move up', () => { [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; if (openAt === i) openAt = i - 1; paintSteps(); }, i === 0),
          btn('↓', 'Move down', () => { [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]; if (openAt === i) openAt = i + 1; paintSteps(); }, i === steps.length - 1),
          btn('✎', 'Edit this step', () => { openAt = openAt === i ? -1 : i; paintSteps(); }),
          btn('✕', 'Delete this step', () => { steps.splice(i, 1); openAt = -1; paintSteps(); })),
        openAt === i ? editor(st, i, d) : null);
    }));
    if (!steps.length) list.appendChild(el('li', { class: 'shint' }, 'No steps yet. Use Record, or add steps below.'));
  }
  const DEFAULTS = { click: () => ({ type: 'click', loc: { tag: 'button', text: '' } }), type: () => ({ type: 'type', text: '' }), key: () => ({ type: 'key', key: 'Enter' }), wait: () => ({ type: 'wait', seconds: 3 }),
    waitfor: () => ({ type: 'waitfor', loc: { text: '' } }), goto: () => ({ type: 'goto', url: '' }), scroll: () => ({ type: 'scroll', dy: 400 }), closedialog: () => ({ type: 'closedialog' }) };
  // Steps copied from another account's timed action are added to the end of this list.
  const others = ((S && S.sessions) || []).filter(x => x.id !== s.id && x.task && x.task.steps && x.task.steps.length);
  const copySel = others.length ? el('select', { 'aria-label': 'Copy steps from another account', onchange: e => {
    const src = others.find(x => x.id === e.target.value); e.target.value = ''; if (!src) return;
    let n = 0; for (const x of src.task.steps) { if (steps.length >= Tasks.MAX_STEPS) break; steps.push(JSON.parse(JSON.stringify(x))); n++; }
    openAt = -1; paintSteps(); toast(n ? `Copied ${n} step${n === 1 ? '' : 's'} from ${src.label || 'that account'}. Press Save to keep them.` : 'No room for more steps.');
  } }, el('option', { value: '' }, 'Copy steps from…'), ...others.map(x => el('option', { value: x.id }, `${x.label || 'Account'} (${x.task.steps.length} step${x.task.steps.length === 1 ? '' : 's'})`))) : null;
  const addSel = el('select', { 'aria-label': 'Add a step', onchange: e => { const v = e.target.value; e.target.value = ''; if (!v || steps.length >= Tasks.MAX_STEPS) return; steps.push(DEFAULTS[v]()); openAt = steps.length - 1; paintSteps(); } },
    el('option', { value: '' }, 'Add a step…'), ...[['click', 'Click'], ['type', 'Type text'], ['key', 'Press a key'], ['wait', 'Wait'], ['waitfor', 'Wait for an element'], ['goto', 'Go to an address'], ['scroll', 'Scroll'], ['closedialog', 'Close any dialog']].map(([v, t]) => el('option', { value: v }, t)));
  const showSel = el('select', { 'aria-label': 'While it runs', onchange: e => { show = e.target.value === 'show' ? true : e.target.value === 'hide' ? false : null; } },
    ...[['', 'Use the setting in Settings'], ['show', 'Show this account while it runs'], ['hide', 'Keep this account hidden']].map(([v, t]) => el('option', { value: v, selected: (show === true ? 'show' : show === false ? 'hide' : '') === v }, t)));

  // ---- Saving, running, recording
  const build = () => ({ steps, schedule: schedOn() ? schedFromUi() : null, show, url: pageUrl, base });
  async function save() {
    err.textContent = '';
    const r = await sb.invoke('task:set', s.id, build());
    if (!r.ok) { err.textContent = r.error || 'Could not save.'; return false; }
    return true;
  }
  const act = fn => async () => { if (await save()) fn(); };
  const run = how => act(async () => { const r = await sb.invoke('task:run', s.id, how); if (r.ok) done(() => toast(how === 'test' ? 'Testing: every step but the last. You will get a message when it ends.' : 'Running. You will get a message when it ends.')); else err.textContent = r.error; });
  // Recording changes only the draft. The dialog closes while you use the website and comes back with the new steps added; Save then sets everything, Cancel sets nothing.
  const quiet = el('input', { type: 'checkbox', checked: true, 'aria-label': 'Do not send my clicks and typing to the website while recording' });
  const startRec = async () => {
    err.textContent = '';
    const draft = { id: s.id, url: pageUrl, base, steps: steps.map(x => JSON.parse(JSON.stringify(x))), show, sched: { kind: kind.value, time: timeIn.value, date: dateIn.value, days: [...days].sort() } };
    const pick = quiet.checked;
    // The dialog goes away at once; the website may take a moment to be ready, and the toast says so. If it cannot start, the dialog comes back with the draft.
    tkDraft = draft; unhook(); scrim.hidden = true; form.classList.remove('tkwide'); form.onsubmit = null; form.onkeydown = null; sb.invoke('ui:modal', false);
    toast('Starting the recording…');
    const r = await sb.invoke('task:recstart', s.id, pick);
    if (!r.ok) { toast(r.error || 'Could not start recording.'); taskDialog(s, null); return; }
    toast(pick ? 'Recording. Click and type on the page (the website gets nothing), then press Stop in the accounts panel.' : 'Recording. Use the page as usual, then press Stop in the accounts panel.');
  };
  const running = s.taskRun;
  const status = el('div', { class: 'shint alarmstatus', role: 'status' }, running ? (running.waiting ? 'Waiting for another timed action to finish.' : `Running now: step ${running.step} of ${running.total}.`) : '');
  const log = (t0.log || []).slice(0, 5);
  const logEl = log.length ? el('div', { class: 'tklog' }, el('div', { class: 'alarmlbl' }, 'Recent runs'), el('ul', {}, ...log.map(e => { const li = el('li', { class: e.ok ? '' : 'bad' }, Tasks.describeRun(e, h12)); addShotLink(li, e.rid, s.label || 'Account'); return li; }))) : null;

  form.classList.add('tkwide');
  fill(form,
    el('h3', {}, `Timed actions: ${s.label}`),
    el('p', { class: 'note' }, 'Steps run in this account at the time you choose, using real clicks and typing. Passwords are never recorded. A step that cannot find its element stops the run and tells you. Press Save to set it; Cancel sets nothing.'),
    // v53: when it runs and where on the left; the steps and "While it runs" on the right, behind a divider.
    el('div', { class: 'tkcols' },
      el('div', { class: 'tkleft' },
        el('div', { class: 'alarmlbl' }, 'Schedule'),
        schedBox, when,
        el('div', { class: 'tkf tkpage', style: 'margin-top:10px' }, el('span', {}, 'Page address'), urlText,
          el('button', { type: 'button', class: 'btn', title: 'Save the page this account is on now', onclick: grabUrl }, 'Use this page'),
          el('button', { type: 'button', class: 'btn', onclick: () => { pageUrl = null; paintUrl(); } }, 'Clear')), urlWarn),
      el('div', { class: 'tkright' },
        el('div', { class: 'alarmlbl' }, 'Steps'),
        list,
        el('div', { class: 'tkadd' }, addSel, copySel, el('button', { type: 'button', class: 'btn', title: 'Your clicks and typing on the website become steps', onclick: startRec }, '● Record steps…')),
        el('label', { class: 'scheck' }, quiet, el('span', {}, 'Do not send my clicks and typing to the website while recording')),
        el('label', { class: 'tkf', style: 'margin-top:10px' }, el('span', {}, 'While it runs'), showSel),
        el('div', { class: 'shint' }, 'Show: the account’s page appears so you can watch. Hidden: it runs in the background without disturbing the account you are using (a few pages ignore clicks while hidden; then choose Show).'))),
    status, err,
    el('div', { class: 'buttons tkbuttons' },
      s.task ? el('button', { type: 'button', class: 'btn', onclick: () => done(() => call('task:clear', s.id)) }, 'Clear') : null,
      running ? el('button', { type: 'button', class: 'btn', onclick: () => done(() => call('task:stop', s.id)) }, 'Stop') : el('button', { type: 'button', class: 'btn', title: 'Runs every step except the last, so you can check it without pressing Send', onclick: run('test') }, 'Test'),
      running ? null : el('button', { type: 'button', class: 'btn', onclick: run('manual') }, 'Run now'),
      el('button', { type: 'button', class: 'btn', onclick: () => done() }, 'Cancel'),
      el('button', { type: 'submit', class: 'btn primary' }, 'Save')),
    logEl);
  // Pasting while not in a text box (the Time box or the dialog itself has the cursor) looks for a time in the text and sets the time field.
  const onPaste = e => {
    if (scrim.hidden) return;
    const t = e.target; if (t && t.matches && t.matches('textarea, input:not([type=time]):not([type=date]):not([type=checkbox]), [contenteditable=true]')) return;
    const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || ''; const hm = Tasks.timeIn(text); if (!hm) return;
    e.preventDefault(); if (kind.value === 'off') kind.value = 'once'; timeIn.value = hm;
    // An AM time pasted for today that has already passed means tomorrow morning.
    let moved = false; const nowMs = Date.now();
    if (kind.value === 'once' && dateIn.value === Tasks.ymd(nowMs) && Number(hm.slice(0, 2)) < 12 && hm <= Tasks.hm(nowMs)) { dateIn.value = Tasks.tomorrow(nowMs); moved = true; }
    paintSched(); toast(`Time set to ${Tasks.fmtTime(hm, h12)}${moved ? ' tomorrow' : ''}.`);
  };
  tkPaste = onPaste; document.addEventListener('paste', onPaste, true);
  paintSched(); paintSteps(); paintUrl();
  form.onsubmit = async e => { e.preventDefault(); if (await save()) done(); };
  form.onkeydown = e => { if (e.key === 'Escape') done(); };
  sb.invoke('ui:modal', true).then(() => { scrim.hidden = false; (steps.length ? form.querySelector('.tkb:not([disabled])') : addSel).focus(); });
}
