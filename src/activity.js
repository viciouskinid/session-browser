'use strict';
// What is each account's page doing? Idle, Working, Waiting or Inactive. Pure: the main process feeds it a reading once a second.
//   Inactive: the account is not open (no page is loaded for it).
//   Working : the page is loading, or playing sound, or its process is busy (CPU use) for two readings running. It stays Working until
//             two quiet readings, so a short pause does not make it flicker.
//   Waiting : it finished a spell of real work, or changed its title (for example "(3) Inbox"), while you were looking at something else.
//             It stays Waiting until you view that account.
//   Idle    : open, and nothing is happening.
const CPU_BUSY = 5;        // percent of one core
const START_TICKS = 2;     // busy readings in a row before Working
const STOP_TICKS = 2;      // quiet readings in a row before Working ends
const REAL_WORK_TICKS = 3; // Working with no page load, this long, counts as work worth coming back to
const TITLE_QUIET_MS = 5000; // a title set while a page is still loading is not news

class ActivityTracker {
  constructor() { this.m = new Map(); }
  _s(id) { let s = this.m.get(id); if (!s) { s = { busy: 0, quiet: 0, working: false, realWork: 0, waiting: false, loadedAt: 0, state: 'inactive' }; this.m.set(id, s); } return s; }
  forget(id) { this.m.delete(id); }
  state(id) { const s = this.m.get(id); return s ? s.state : 'inactive'; }
  noteLoaded(id, now = Date.now()) { this._s(id).loadedAt = now; }
  noteTitle(id, viewed, now = Date.now()) { const s = this._s(id); if (!viewed && s.state !== 'inactive' && now - s.loadedAt > TITLE_QUIET_MS) { s.waiting = true; if (!s.working) s.state = 'waiting'; } }
  // r: { hasView, loading, audible, cpu, viewed, pageBusy }. pageBusy: the page itself says it is working (a chat that is streaming a reply,
  // a Stop button showing), which CPU use alone misses because streaming text is light work. Returns the state.
  update(id, r) {
    const s = this._s(id);
    if (!r.hasView) { Object.assign(s, { busy: 0, quiet: 0, working: false, realWork: 0, waiting: false, state: 'inactive' }); return s.state; }
    const busy = !!r.loading || !!r.audible || !!r.pageBusy || (Number(r.cpu) || 0) >= CPU_BUSY;
    if (busy) { s.busy++; s.quiet = 0; } else { s.quiet++; s.busy = 0; }
    if (!r.loading && busy) s.realWork++;
    if (!s.working && (r.loading || s.busy >= START_TICKS)) s.working = true;
    else if (s.working && s.quiet >= STOP_TICKS) {
      s.working = false;
      if (!r.viewed && s.realWork >= REAL_WORK_TICKS) s.waiting = true;   // it did something and you were not looking
      s.realWork = 0;
    }
    if (r.viewed) s.waiting = false;
    s.state = s.working ? 'working' : s.waiting ? 'waiting' : 'idle';
    return s.state;
  }
}
module.exports = { ActivityTracker, CPU_BUSY, START_TICKS, STOP_TICKS, REAL_WORK_TICKS, TITLE_QUIET_MS };
