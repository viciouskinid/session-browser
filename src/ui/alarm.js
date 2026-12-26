'use strict';
// Account alarms and colours (v35). Pure: shared by the main process, the store, the page and the tests.
// An alarm is { at, color, sound }, all optional:
//   at     when it goes off (milliseconds since 1970), or null for "colour only"
//   color  the row's background (#rrggbb) while the alarm is waiting, or null. With no time, the colour simply stays until it is cleared.
//   sound  play a sound when it goes off (needs a time)
// Nothing is stored about an alarm that has gone off: it rings until the person touches the account, then the record is removed.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Alarm = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_MINUTES = 7 * 24 * 60;
  const HEX = /^#[0-9a-f]{6}$/i;
  const PALETTE = [['Red', '#e5484d'], ['Orange', '#f08a24'], ['Yellow', '#f2cf1d'], ['Green', '#30a46c'], ['Teal', '#12a594'], ['Blue', '#3e63dd'], ['Purple', '#8e4ec6'], ['Pink', '#d6409f']];
  // v81: the second and third columns of the Highlight panel
  const PASTELS = [['Pastel red', '#f4a9a8'], ['Pastel orange', '#f9c79a'], ['Pastel yellow', '#f9e9a0'], ['Pastel green', '#b4e3c1'], ['Pastel teal', '#a8dfd8'], ['Pastel blue', '#b3c5f5'], ['Pastel purple', '#d3bbee'], ['Pastel pink', '#f5b8da']];
  const EXTRAS = [['Factory blue', '#284a8a'], ['Ember red', '#b62b22'], ['Glacier ice', '#c1e3ee'], ['Saguaro green', '#22544a'], ['Saguaro sand', '#e9c690'], ['White', '#edefec'], ['Trailer orange', '#ff732f'],
    ['Ember dark', '#251f29'], ['Glacier navy', '#16304b'], ['Silver', '#c9ced6'], ['Ember amber', '#ffba39'], ['Glacier teal', '#08b8c2'], ['Saguaro orange', '#e87732'], ['Trailer black', '#161b21']];
  // v83: a fourth column, as tall as "More"
  const NEONS = [['Neon red', '#ff073a'], ['Neon rose', '#ff1493'], ['Neon magenta', '#ff00ff'], ['Neon purple', '#bc13fe'], ['Neon violet', '#7d12ff'], ['Neon blue', '#1f51ff'], ['Neon sky', '#00b7ff'],
    ['Neon cyan', '#00fff7'], ['Neon mint', '#00ffab'], ['Neon green', '#39ff14'], ['Neon lime', '#ccff00'], ['Neon yellow', '#fff01f'], ['Neon amber', '#ffae00'], ['Neon orange', '#ff5f1f']];
  const COLUMNS = [['Standard', PALETTE], ['Pastel', PASTELS], ['More', EXTRAS], ['Neon', NEONS]];

  // input: { minutes, clock, color, sound }.  minutes: whole minutes from now.  clock: "HH:MM", the next time it is that time.
  // Returns { ok: true, alarm } (alarm is null when nothing was chosen, which means "no alarm") or { ok: false, error }.
  function make(input, now = Date.now()) {
    const i = input || {};
    const has = v => v !== undefined && v !== null && String(v).trim() !== '';
    if (has(i.minutes) && has(i.clock)) return { ok: false, error: 'Choose minutes from now or a time, not both.' };
    let at = null;
    if (has(i.minutes) && has(i.at)) return { ok: false, error: 'Choose minutes from now or a time, not both.' };
    if (has(i.minutes)) {
      const n = Number(i.minutes);
      if (!Number.isInteger(n) || n < 1 || n > MAX_MINUTES) return { ok: false, error: `Minutes must be a whole number from 1 to ${MAX_MINUTES} (7 days).` };
      at = now + n * 60000;
    } else if (has(i.clock)) {
      const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(i.clock).trim());
      if (!m) return { ok: false, error: 'Enter the time as hours and minutes, for example 15:30.' };
      const d = new Date(now); d.setHours(+m[1], +m[2], 0, 0);
      if (d.getTime() <= now) d.setDate(d.getDate() + 1);   // that time has passed today: tomorrow
      at = d.getTime();
    } else if (Number.isFinite(i.at) && i.at > 0) at = Math.round(i.at);   // keep an alarm's time exactly as it is (the Highlight window)
    let color = null;
    if (has(i.color)) { if (!HEX.test(String(i.color).trim())) return { ok: false, error: 'That colour is not valid.' }; color = String(i.color).trim().toLowerCase(); }
    const sound = i.sound === true;
    if (sound && at === null) return { ok: false, error: 'A sound needs a time. Set minutes or a time, or untick the sound.' };
    if (at === null && !color) return { ok: true, alarm: null };
    return { ok: true, alarm: { at, color, sound, ...(at !== null && color && i.keep === true ? { keep: true } : {}) } };
  }

  // A record read back from the data file: anything that is not valid is dropped rather than trusted.
  function normalize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const at = Number.isFinite(raw.at) && raw.at > 0 ? Math.round(raw.at) : null;
    const color = typeof raw.color === 'string' && HEX.test(raw.color) ? raw.color.toLowerCase() : null;
    if (at === null && !color) return null;
    return { at, color, sound: at !== null && raw.sound === true, ...(at !== null && color && raw.keep === true ? { keep: true } : {}) };
  }

  // none: no alarm.  color: a colour with no time.  pending: waiting for its time.  ringing: the time has passed and nobody has touched the account yet.
  function state(alarm, now = Date.now()) {
    if (!alarm) return 'none';
    if (alarm.at == null) return alarm.color ? 'color' : 'none';
    return alarm.at > now ? 'pending' : 'ringing';
  }
  // The colour is shown until the alarm goes off; then it is removed.
  const shownColor = (alarm, now = Date.now()) => { const s = state(alarm, now); return (s === 'color' || s === 'pending') && alarm.color ? alarm.color : null; };

  // Black or white text, whichever reads better on the colour (WCAG relative luminance).
  function textOn(hex) {
    const m = HEX.test(hex || '') ? [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16) / 255) : [1, 1, 1];
    const [r, g, b] = m.map(c => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return L > 0.179 ? '#111111' : '#ffffff';   // 0.179 is where black and white have the same contrast
  }

  const minutesLeft = (at, now = Date.now()) => Math.max(1, Math.ceil((at - now) / 60000));

  // The alarm to show beside the build time: one that is ringing first, otherwise the one that goes off soonest.
  // sessions: [{ id, label, alarm }]. Returns { id, label, ringing, minutes } or null.
  function next(sessions, now = Date.now()) {
    let best = null;
    for (const s of sessions || []) {
      const st = state(s.alarm, now); if (st !== 'pending' && st !== 'ringing') continue;
      if (!best || (st === 'ringing' && !best.ringing) || (st === best.state && s.alarm.at < best.at)) best = { id: s.id, label: s.label, state: st, at: s.alarm.at, ringing: st === 'ringing' };
    }
    return best ? { id: best.id, label: best.label, ringing: best.ringing, minutes: best.ringing ? 0 : minutesLeft(best.at, now) } : null;
  }

  // ---- Clock times (v36). An alarm is saved as the time it goes off, and shown as a time of day; the dialog never turns it back into "minutes to".
  const pad = n => String(n).padStart(2, '0');
  const clockOf = ms => { const d = new Date(ms); return { h: d.getHours(), m: d.getMinutes() }; };
  const hm = ms => { const c = clockOf(ms); return pad(c.h) + ':' + pad(c.m); };
  const suggest = now => clockOf(Math.ceil((now + 25 * 60000) / 300000) * 300000);   // about half an hour ahead, on a 5-minute mark
  const atOf = (hhmm, now = Date.now()) => { const r = make({ clock: hhmm }, now); return r.ok && r.alarm ? r.alarm.at : null; };
  const dayWord = (at, now = Date.now()) => { const a = new Date(at), b = new Date(now); return a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear() ? 'today' : 'tomorrow'; };
  function use12h() { try { return !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch { return false; } }
  function fmt(hhmm, h12) { const [h, m] = String(hhmm).split(':').map(Number); return h12 ? `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'am' : 'pm'}` : `${pad(h)}:${pad(m)}`; }
  // The alarms used lately, for the "Reuse" list: { clock: 'HH:MM', color, sound }, newest first, no repeats.
  const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
  const key = e => e.clock + '|' + (e.color || '') + '|' + (e.sound ? 1 : 0);
  function cleanRecent(list, max = 6) {
    const out = [], seen = new Set();
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || typeof e.clock !== 'string' || !CLOCK.test(e.clock)) continue;
      const c = { clock: e.clock, color: typeof e.color === 'string' && HEX.test(e.color) ? e.color.toLowerCase() : null, sound: e.sound === true };
      if (!seen.has(key(c))) { seen.add(key(c)); out.push(c); }
    }
    return out.slice(0, max);
  }
  const pushRecent = (list, e, max = 6) => cleanRecent([e, ...(Array.isArray(list) ? list : [])], max);

  // Colours used lately that are not in the standard row (the colour picker's), newest first, for the "Recent colours" swatches.
  const cleanColors = (list, max = 8) => { const out = []; for (const c of Array.isArray(list) ? list : []) { const h = typeof c === 'string' && HEX.test(c) ? c.toLowerCase() : null; if (h && !COLUMNS.some(c => c[1].some(p => p[1] === h)) && !out.includes(h)) out.push(h); } return out.slice(0, max); };
  const pushColor = (list, c, max = 8) => cleanColors([c, ...(Array.isArray(list) ? list : [])], max);

  // v83: the panel's Recent column: every colour used lately, from any column or the colour picker, newest first.
  const cleanUsed = (list, max = 8) => { const out = []; for (const c of Array.isArray(list) ? list : []) { const h = typeof c === 'string' && HEX.test(c) ? c.toLowerCase() : null; if (h && !out.includes(h)) out.push(h); } return out.slice(0, max); };
  const pushUsed = (list, c, max = 8) => cleanUsed([c, ...(Array.isArray(list) ? list : [])], max);

  return { make, normalize, cleanUsed, pushUsed, cleanColors, pushColor, state, shownColor, textOn, minutesLeft, next, pad, clockOf, hm, suggest, atOf, dayWord, use12h, fmt, cleanRecent, pushRecent, PALETTE, COLUMNS, MAX_MINUTES };
});
