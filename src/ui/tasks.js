'use strict';
// Timed actions (v38). Pure: shared by the main process, the store, the page and the tests. It holds the rules for steps, schedules, "is it due",
// the run log, and the key presses a step turns into. Nothing here touches the page or the clock except through the `now` it is given.
//
// A task belongs to one account:  { steps: [step...], schedule: schedule|null, show: null|true|false, log: [entry...] }
// A step is one of:
//   { type:'click',   loc, timeout? }                      press an element with the mouse (a real click)
//   { type:'type',    text, loc?, clear? }                 type text (into the element named by loc after clicking it, or into whatever has focus)
//   { type:'key',     key, ctrl?, shift?, alt? }           press a key
//   { type:'wait',    seconds }                            pause
//   { type:'waitfor', loc, timeout? }                      pause until an element appears
//   { type:'goto',    url }                                open an address on the same website
//   { type:'scroll',  dy }                                 scroll the page (pixels, positive = down)
// loc names the element the way a person would: { tag?, role?, label?, text?, id?, name?, placeholder?, css?, nth? }. The page looks it up again
// every time a step runs, so a changed page still works when the element still has its name.
// A schedule is { kind:'daily'|'days'|'once', time:'HH:MM', days:[0-6], date:'YYYY-MM-DD', enabled, lastKey }.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tasks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TYPES = ['click', 'type', 'key', 'wait', 'waitfor', 'goto', 'scroll', 'closedialog'];
  const KEYS = ['Enter', 'Tab', 'Escape', 'Space', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];
  const TAGS = ['button', 'a', 'input', 'textarea', 'select', 'div', 'span', 'li', 'label', 'summary', 'p', 'img', 'svg', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'tr', 'option'];
  const MAX_STEPS = 60, MAX_TEXT = 5000, MAX_WAIT = 600, MAX_TIMEOUT = 120, DEFAULT_TIMEOUT = 10, MAX_RUN_MS = 10 * 60 * 1000, LOG_KEEP = 20, MAX_SCROLL = 5000;
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const num = v => (v === undefined || v === null || v === '' ? NaN : Number(v));
  const pad = n => String(n).padStart(2, '0');

  // ---- Locators
  function normalizeLoc(l) {
    if (!l || typeof l !== 'object') return null;
    const o = {};
    const tag = str(l.tag, 20).toLowerCase(); if (TAGS.includes(tag)) o.tag = tag;
    for (const [k, n] of [['role', 30], ['label', 120], ['text', 120], ['id', 80], ['name', 80], ['placeholder', 120], ['css', 240]]) { const v = str(l[k], n); if (v) o[k] = k === 'role' ? v.toLowerCase() : v; }
    const nth = num(l.nth); if (Number.isInteger(nth) && nth > 0 && nth <= 50) o.nth = nth;
    return o.label || o.text || o.id || o.name || o.placeholder || o.css || o.role ? o : null;   // a locator that names nothing finds nothing
  }
  // How a person would call the element: "Send", "Message box"...
  const locName = l => (l && (l.label || l.text || l.placeholder || l.name || l.id || l.role || l.css)) || 'the element';
  const locKind = l => ({ button: 'button', a: 'link', input: 'box', textarea: 'box', select: 'list' }[l && l.tag] || (l && l.role) || 'element');

  // ---- Steps
  function normalizeStep(s) {
    if (!s || typeof s !== 'object' || !TYPES.includes(s.type)) return { ok: false, error: 'Unknown step.' };
    const timeout = () => { const t = num(s.timeout); return Number.isFinite(t) ? Math.min(MAX_TIMEOUT, Math.max(1, Math.round(t))) : undefined; };
    switch (s.type) {
      case 'click': case 'waitfor': {
        const loc = normalizeLoc(s.loc); if (!loc) return { ok: false, error: 'Say which element (its name or text).' };
        const t = timeout(); return { ok: true, step: { type: s.type, loc, ...(t ? { timeout: t } : {}), ...(s.optional ? { optional: true } : {}) } };
      }
      case 'type': {
        const text = typeof s.text === 'string' ? s.text.replace(/\r\n?/g, '\n').slice(0, MAX_TEXT) : '';
        if (!text) return { ok: false, error: 'Type step: enter the text.' };
        const loc = s.loc ? normalizeLoc(s.loc) : null, t = timeout();
        return { ok: true, step: { type: 'type', text, ...(loc ? { loc } : {}), ...(s.clear ? { clear: true } : {}), ...(t && loc ? { timeout: t } : {}), ...(loc && s.optional ? { optional: true } : {}) } };
      }
      case 'closedialog': return { ok: true, step: { type: 'closedialog' } };
      case 'key': {
        const key = KEYS.includes(s.key) ? s.key : null; if (!key) return { ok: false, error: 'Choose a key.' };
        return { ok: true, step: { type: 'key', key, ...(s.ctrl ? { ctrl: true } : {}), ...(s.shift ? { shift: true } : {}), ...(s.alt ? { alt: true } : {}) } };
      }
      case 'wait': {
        const n = num(s.seconds); if (!(n >= 0.5 && n <= MAX_WAIT)) return { ok: false, error: `Wait: seconds from 0.5 to ${MAX_WAIT}.` };
        return { ok: true, step: { type: 'wait', seconds: Math.round(n * 10) / 10 } };
      }
      case 'goto': {
        let u; try { u = new URL(String(s.url || '').trim()); } catch { return { ok: false, error: 'Go to: enter a full address starting with https://' }; }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, error: 'Go to: only http and https addresses.' };
        return { ok: true, step: { type: 'goto', url: u.href.slice(0, 2000) } };
      }
      case 'scroll': {
        const n = num(s.dy); if (!Number.isFinite(n) || n === 0) return { ok: false, error: 'Scroll: a number of pixels (negative scrolls up).' };
        return { ok: true, step: { type: 'scroll', dy: Math.max(-MAX_SCROLL, Math.min(MAX_SCROLL, Math.round(n))) } };
      }
    }
  }
  const keyLabel = s => [s.ctrl ? 'Ctrl' : '', s.alt ? 'Alt' : '', s.shift ? 'Shift' : '', s.key].filter(Boolean).join('+');
  const clip = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
  function describe(s) { const d = describe0(s); return s && s.optional ? d + ' (skip if not there)' : d; }
  function describe0(s) {
    switch (s && s.type) {
      case 'closedialog': return 'Close any dialog that is in the way';
      case 'click': return `Click “${clip(locName(s.loc), 40)}” (${locKind(s.loc)})`;
      case 'type': return `Type “${clip(String(s.text || '').replace(/\n/g, ' ⏎ '), 50)}”` + (s.loc ? ` into “${clip(locName(s.loc), 30)}”` : '') + (s.clear ? ', replacing what is there' : '');
      case 'key': return `Press ${keyLabel(s)}`;
      case 'wait': return `Wait ${s.seconds} s`;
      case 'waitfor': return `Wait for “${clip(locName(s.loc), 40)}” to appear (up to ${s.timeout || DEFAULT_TIMEOUT} s)`;
      case 'goto': return `Go to ${clip(String(s.url || '').replace(/^https?:\/\//, ''), 50)}`;
      case 'scroll': return `Scroll ${s.dy < 0 ? 'up' : 'down'} ${Math.abs(s.dy || 0)} px`;
      default: return 'Unknown step';
    }
  }

  // The real key presses for a key step, as Electron's sendInputEvent wants them. Enter and Space also send the "char" event (the one that submits a form
  // or types the space); a key pressed with Ctrl or Alt does not.
  const KEYCODE = { Enter: 'Enter', Tab: 'Tab', Escape: 'Escape', Space: 'Space', Backspace: 'Backspace', Delete: 'Delete', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End' };
  function keyEvents(s) {
    const modifiers = [s.ctrl ? 'control' : null, s.shift ? 'shift' : null, s.alt ? 'alt' : null].filter(Boolean), code = KEYCODE[s.key];
    if (!code) return [];
    const ev = [{ type: 'keyDown', keyCode: code, modifiers }];
    if (!s.ctrl && !s.alt) { if (s.key === 'Enter') ev.push({ type: 'char', keyCode: '\r', modifiers }); else if (s.key === 'Space') ev.push({ type: 'char', keyCode: ' ', modifiers }); }
    ev.push({ type: 'keyUp', keyCode: code, modifiers });
    return ev;
  }

  // ---- Websites: a "go to" step may only stay on the account's own website (same registered domain, roughly).
  function siteOf(host) {
    const h = String(host || '').toLowerCase().replace(/\.$/, ''), p = h.split('.');
    if (p.length <= 2) return h;
    const sld = ['co', 'com', 'org', 'net', 'gov', 'edu', 'ac'].includes(p[p.length - 2]) && p[p.length - 1].length === 2;
    return p.slice(sld ? -3 : -2).join('.');
  }
  // The same page for "load the saved page first": the # part and a trailing slash do not count; the path and the query do.
  function samePage(a, b) {
    try { const f = u => { const x = new URL(u); x.hash = ''; return x.origin + x.pathname.replace(/\/+$/, '') + x.search; }; return f(a) === f(b); } catch { return false; }
  }
  function sameSite(a, b) { try { return siteOf(new URL(a).hostname) === siteOf(new URL(b).hostname); } catch { return false; } }

  // ---- Schedules
  const HM = /^([01]?\d|2[0-3]):([0-5]\d)$/, YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
  function normalizeSchedule(s) {
    if (!s || typeof s !== 'object') return null;
    const m = HM.exec(String(s.time || '').trim()); if (!m) return null;
    const o = { kind: ['daily', 'days', 'once'].includes(s.kind) ? s.kind : 'daily', time: pad(+m[1]) + ':' + m[2], enabled: s.enabled !== false, lastKey: typeof s.lastKey === 'string' ? s.lastKey.slice(0, 24) : '' };
    if (o.kind === 'days') { o.days = [...new Set((Array.isArray(s.days) ? s.days : []).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort(); if (!o.days.length) return null; }
    if (o.kind === 'once') { const d = YMD.exec(String(s.date || '')); if (!d) return null; o.date = d[0]; }
    return o;
  }
  const atOn = (date, time) => { const m = HM.exec(time), d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), +m[1], +m[2], 0, 0); return d.getTime(); };
  // The most recent moment (not after `now`) the schedule asks for, or null.
  function scheduledAt(s, now) {
    if (!s) return null;
    if (s.kind === 'once') { const d = YMD.exec(s.date || ''); if (!d) return null; const t = atOn(new Date(+d[1], +d[2] - 1, +d[3]), s.time); return t <= now ? t : null; }
    for (let back = 0; back <= 7; back++) {
      const day = new Date(now); day.setDate(day.getDate() - back);
      if (s.kind === 'days' && !(s.days || []).includes(day.getDay())) continue;
      const t = atOn(day, s.time); if (t <= now) return t;
    }
    return null;
  }
  // The next moment after `now`, or null (a "once" that has passed).
  function nextAt(s, now) {
    if (!s || s.enabled === false) return null;
    if (s.kind === 'once') { const d = YMD.exec(s.date || ''); if (!d) return null; const t = atOn(new Date(+d[1], +d[2] - 1, +d[3]), s.time); return t > now ? t : null; }
    for (let ahead = 0; ahead <= 8; ahead++) {
      const day = new Date(now); day.setDate(day.getDate() + ahead);
      if (s.kind === 'days' && !(s.days || []).includes(day.getDay())) continue;
      const t = atOn(day, s.time); if (t > now) return t;
    }
    return null;
  }
  // Saving a schedule counts the moment just passed as already handled, so a task set at 6 pm for 7 am does not run "late" at once.
  function arm(s, now) { if (!s) return s; const t = scheduledAt(s, now); return { ...s, lastKey: t === null ? '' : String(t) }; }
  // Is a run due? Within 90 seconds of the moment it just runs. Later than that (the computer was asleep, the app was closed) it runs only if the
  // catch-up allowance (minutes, 0 = never) covers it; otherwise it is reported as missed. Either way the moment is handled once.
  function due(s, now, { graceMin = 0 } = {}) {
    if (!s || s.enabled === false) return { fire: false };
    const t = scheduledAt(s, now); if (t === null) return { fire: false };
    const key = String(t); if (s.lastKey === key) return { fire: false };
    const late = now - t;
    if (late <= 90000) return { fire: true, key, late, catchUp: false };
    if (graceMin > 0 && late <= graceMin * 60000) return { fire: true, key, late, catchUp: true };
    return { fire: false, missed: true, key, late };
  }
  // ---- Dates and times as people read them. The caller says whether the clock is 12-hour.
  const fmtTime = (hm, h12) => { const m = HM.exec(hm); if (!m) return hm; const h = +m[1]; return h12 ? `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'pm' : 'am'}` : pad(h) + ':' + m[2]; };
  function dayWord(t, now) {
    const a = new Date(now), b = new Date(t), mid = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diff = Math.round((mid(b) - mid(a)) / 86400000);
    return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : DAYS[b.getDay()] + ' ' + b.getDate() + '/' + (b.getMonth() + 1);
  }
  function describeSchedule(s, h12) {
    if (!s) return 'Not scheduled';
    const t = fmtTime(s.time, h12);
    if (s.kind === 'once') return `Once, ${s.date} at ${t}`;
    if (s.kind === 'days') return `${s.days.map(d => DAYS[d]).join(', ')} at ${t}`;
    return `Every day at ${t}`;
  }
  const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const hm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };

  // ---- Log: what happened on each run (twenty kept)
  function normalizeLog(l) {
    return (Array.isArray(l) ? l : []).filter(e => e && Number.isFinite(e.at)).slice(0, LOG_KEEP).map(e => ({
      at: e.at, ok: !!e.ok, how: ['schedule', 'manual', 'test', 'missed'].includes(e.how) ? e.how : 'manual', steps: Math.max(0, Math.min(MAX_STEPS, e.steps | 0)), total: Math.max(0, Math.min(MAX_STEPS, e.total | 0)), message: str(e.message, 600), ...(typeof e.rid === 'string' && /^[\w-]{1,40}$/.test(e.rid) ? { rid: e.rid } : {}) }));
  }
  const pushLog = (log, e) => normalizeLog([e, ...(Array.isArray(log) ? log : [])]);
  const HOW = { schedule: 'scheduled', manual: 'run now', test: 'test', missed: 'missed' };
  // A time found in pasted text ("9:15 pm", "at 9am", "21:30"), as 'HH:MM', or null. Dates such as 2026-12-05 are not mistaken for times.
  function timeIn(text) {
    const t = String(text || ''); let m, h, mi;
    const to24 = (hh, ap) => { hh = +hh; if (hh < 1 || hh > 12) return null; return ap === 'p' ? (hh === 12 ? 12 : hh + 12) : (hh === 12 ? 0 : hh); };
    if ((m = /(?:^|[^\d:])(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*([ap])\.?m\b\.?/i.exec(t))) { h = to24(m[1], m[3].toLowerCase()); mi = m[2]; }
    else if ((m = /(?:^|[^\d:.])(\d{1,2})(?:\.([0-5]\d))?\s*([ap])\.?m\b\.?/i.exec(t))) { h = to24(m[1], m[3].toLowerCase()); mi = m[2] || '00'; }
    else if ((m = /(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/.exec(t))) { h = +m[1]; mi = m[2]; }
    return h === null || h === undefined ? null : pad(h) + ':' + mi;
  }
  // A date found in copied text, as 'YYYY-MM-DD', or null (v56). Day first for 14/12/2026 (not 12/14); "14 Dec", "Mon 14th December 2026", "December 14, 2026",
  // 2026-12-14, "today" and "tomorrow". With no year it is the next time that day comes round. Impossible dates (30 Feb) are not dates.
  const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function dateIn(text, now = Date.now()) {
    const t = String(text || ''), y0 = new Date(now).getFullYear(), todayKey = ymd(now);
    const mk = (y, m, d) => { const dt = new Date(y, m - 1, d); return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? ymd(dt.getTime()) : null; };
    const fill = (m, d, y) => { if (y !== undefined && y !== null && y !== '') { y = +y; return mk(y < 100 ? 2000 + y : y, m, d); } const r = mk(y0, m, d); return r && r < todayKey ? mk(y0 + 1, m, d) : r; };
    let m;
    if ((m = /(?:^|[^\d])(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(t))) return mk(+m[1], +m[2], +m[3]);
    if ((m = new RegExp('(?:^|[^\\d])(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MON + '\\b\\.?(?:,?\\s+(\\d{4}))?', 'i').exec(t))) return fill(MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1], m[3]);
    if ((m = new RegExp('\\b' + MON + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?', 'i').exec(t))) return fill(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2], m[3]);
    if ((m = /(?:^|[^\d/.:-])(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?![\d:/])/.exec(t))) return fill(+m[2], +m[1], m[3]);
    if ((m = /(?:^|[^\d/.:-])(\d{1,2})[.-](\d{1,2})[.-](\d{2}|\d{4})(?![\d:])/.exec(t))) return fill(+m[2], +m[1], m[3]);
    if (/\btomorrow\b/i.test(t)) return ymd(now + 86400000);
    if (/\btoday\b/i.test(t)) return todayKey;
    return null;
  }
  // "Mon 14 Dec 2026", for the card.
  function fmtDate(key) { const m = YMD.exec(key || ''); if (!m) return ''; return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  // Could the run have already SENT something before the step that failed (an Enter, or a click after text was typed)? If not, starting again from the top is safe.
  function retrySafe(steps, failIndex) {
    let typed = false;
    for (let j = 0; j < Math.min(failIndex, (steps || []).length); j++) {
      const s = steps[j];
      if (s.type === 'type') typed = true;
      else if (s.type === 'key' && /^(Enter|NumpadEnter|Return)$/.test(s.key)) return false;
      else if (s.type === 'click' && typed) return false;
    }
    return true;
  }
  const tomorrow = t => { const d = new Date(t); d.setDate(d.getDate() + 1); return ymd(d.getTime()); };
  const describeRun = (e, h12) => `${ymd(e.at)} ${fmtTime(hm(e.at), h12)} · ${HOW[e.how]} · ${e.ok ? 'done' : 'stopped'} (${e.steps}/${e.total} steps)${e.message ? ' · ' + e.message : ''}`;

  // ---- The page's dialogs as they were when the timed action was set up: [{ key, label, text, buttons[] }], compact (never the page's HTML).
  const cl = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  function normalizeBase(b) {
    if (!b || typeof b !== 'object' || !Array.isArray(b.dialogs)) return null;
    const dialogs = b.dialogs.slice(0, 10).map(d => d && typeof d === 'object' ? { key: cl(d.key, 80), label: cl(d.label, 160), text: cl(d.text, 160), buttons: (Array.isArray(d.buttons) ? d.buttons : []).slice(0, 8).map(x => cl(x, 40)).filter(Boolean) } : null).filter(Boolean);
    return { dialogs, limit: cl(b.limit, 160) };
  }
  // What is new now compared with set-up: a sentence for the failure message, plus whether the page is showing a usage limit.
  function diagnose(base, now, cover) {
    const known = new Set(((base && base.dialogs) || []).map(d => d.key)), fresh = ((now && now.dialogs) || []).filter(d => !known.has(d.key));
    const parts = [];
    for (const d of fresh.slice(0, 3)) {
      const name = d.label || d.text || 'a dialog';
      let t = `New: dialog ‘${clip(name, 60)}’` + (d.text && d.text !== name && !(now && now.limit && now.limit.includes(d.text.slice(0, 40))) ? ` (‘${clip(d.text, 120)}’)` : '') + '.';
      if (cover) t += ` It was covering ‘${clip(cover, 50)}’.`;
      if (d.buttons && d.buttons.length) t += ` Buttons: ${d.buttons.join(', ')}.`;
      parts.push(t);
    }
    const limit = (now && now.limit) || '';
    return { text: parts.join(' '), limit: limit || (fresh.map(d => d.limit).find(Boolean) || '') };
  }

  // ---- A whole task. Returns null when there is nothing to keep (no steps and no schedule).
  function normalizeTask(t) {
    if (!t || typeof t !== 'object') return null;
    const steps = [];
    for (const s of (Array.isArray(t.steps) ? t.steps : []).slice(0, MAX_STEPS)) { const r = normalizeStep(s); if (r.ok) steps.push(r.step); }
    const schedule = normalizeSchedule(t.schedule);
    if (!steps.length && !schedule) return null;
    const url = typeof t.url === 'string' && /^https?:\/\/\S{1,1990}$/i.test(t.url) ? t.url : null;   // the page the account was on when the timed action window was opened
    const base = normalizeBase(t.base);
    const title = str(t.title, 80);   // v78: the page's name, for the hover text on the clock icon
    return { steps, schedule, show: t.show === true ? true : t.show === false ? false : null, url, ...(title ? { title } : {}), ...(base ? { base } : {}), log: normalizeLog(t.log) };
  }
  // For the Save button: the first problem, or { ok: true, task }.
  function check(t, now = Date.now()) {
    if (!t || !Array.isArray(t.steps)) return { ok: false, error: 'Nothing to save.' };
    if (t.steps.length > MAX_STEPS) return { ok: false, error: `At most ${MAX_STEPS} steps.` };
    const steps = [];
    for (let i = 0; i < t.steps.length; i++) { const r = normalizeStep(t.steps[i]); if (!r.ok) return { ok: false, error: `Step ${i + 1}: ${r.error}` }; steps.push(r.step); }
    let schedule = null;
    if (t.schedule) {
      schedule = normalizeSchedule(t.schedule);
      if (!schedule) return { ok: false, error: t.schedule.kind === 'days' && !(t.schedule.days || []).length ? 'Choose at least one day.' : t.schedule.kind === 'once' && !YMD.test(String(t.schedule.date || '')) ? 'Choose the date.' : 'Choose the time.' };
      if (schedule.enabled && !steps.length) return { ok: false, error: 'A schedule needs at least one step.' };
      if (schedule.kind === 'once' && schedule.enabled && nextAt(schedule, now) === null) return { ok: false, error: 'That date and time has already passed.' };
    }
    return { ok: true, task: { steps, schedule, url: typeof t.url === 'string' && /^https?:\/\/\S{1,1990}$/i.test(t.url) ? t.url : null, base: normalizeBase(t.base) || undefined, show: t.show === true ? true : t.show === false ? false : null, log: normalizeLog(t.log) } };
  }

  return { normalizeBase, diagnose, TYPES, KEYS, TAGS, DAYS, MAX_STEPS, MAX_TEXT, MAX_WAIT, MAX_TIMEOUT, DEFAULT_TIMEOUT, MAX_RUN_MS, LOG_KEEP, normalizeLoc, normalizeStep, normalizeTask, normalizeSchedule, normalizeLog, check,
    describe, locName, locKind, keyLabel, keyEvents, siteOf, sameSite, samePage, scheduledAt, nextAt, arm, due, fmtTime, dayWord, describeSchedule, ymd, hm, pushLog, describeRun, timeIn, dateIn, fmtDate, retrySafe, tomorrow, pad };
});
