'use strict';
// Which account page should "free memory automatically" unload next? Pure: the main process describes each account and this picks one.
//   Only an account that is open, signed in (something is saved to come back to), not the page in view and not busy is eligible.
//   Busy means loading, playing sound, or a chat streaming a reply. An account viewed in the last PROTECT_MS is left alone, so the page you
//   just switched away from is not unloaded under you.
//   The one used longest ago goes first. An account with no recorded use counts as the longest ago.
const PROTECT_MS = 2 * 60 * 1000;   // not unloaded within two minutes of being used
const COOLDOWN_MS = 8000;           // after one unload, wait this long for the system to give the memory back before measuring again
const MIN_PERCENT = 50, MAX_PERCENT = 98, DEFAULT_PERCENT = 85;   // in half-percent steps: the limit is a last resort against the computer becoming unresponsive
const FAST_FROM = 90, SLOW_MS = 3000, FAST_MS = 1000;           // memory is measured every second once use is at or above 90%, otherwise every 3 seconds
const FREEZE_MINUTES = [2, 5, 10, 15, 30, 60], FREEZE_DEFAULT = 5;

const clampPercent = n => { n = Math.round(Number(n) * 2) / 2; return Number.isFinite(n) ? Math.max(MIN_PERCENT, Math.min(MAX_PERCENT, n)) : DEFAULT_PERCENT; };
const pollDelay = used => (Number(used) >= FAST_FROM ? FAST_MS : SLOW_MS);
const eligible = (a, now) => !!(a && a.open && a.assigned && !a.current && !a.busy && !(a.lastUsed && now - a.lastUsed < PROTECT_MS));
// accts: [{ id, open, assigned, current, busy, lastUsed (ms, 0 when unknown) }]. Returns the full order, first to unload first.
function order(accts, now = Date.now()) {
  return (accts || []).filter(a => eligible(a, now)).sort((x, y) => (x.lastUsed || 0) - (y.lastUsed || 0) || String(x.id).localeCompare(String(y.id)));
}
const pickNext = (accts, now) => order(accts, now)[0] || null;
// Should anything be unloaded now? Memory use is at or above the limit, the feature is on, and the cooldown since the last unload has passed.
const shouldRun = ({ on, usedPercent, limit, now, lastRunAt }) => !!on && usedPercent >= clampPercent(limit) && !(lastRunAt && now - lastRunAt < COOLDOWN_MS);

// Which accounts should be frozen now? An account that is open, signed in, not in view, not busy (loading, playing sound, a chat writing a reply),
// not already frozen, and not used for `minutes` minutes. (Freezing stops its scripts and timers but keeps the page as it is. See main.js.)
// accts: [{ id, open, assigned, current, busy, frozen, lastUsed }]. Oldest-used first.
const freezeMinutes = m => (FREEZE_MINUTES.includes(Number(m)) ? Number(m) : FREEZE_DEFAULT);
const freezable = (accts, now, minutes) => (accts || []).filter(a => a && a.open && a.assigned && !a.current && !a.busy && !a.frozen && a.lastUsed && now - a.lastUsed >= freezeMinutes(minutes) * 60000)
  .sort((x, y) => x.lastUsed - y.lastUsed || String(x.id).localeCompare(String(y.id)));

module.exports = { FREEZE_MINUTES, FREEZE_DEFAULT, freezeMinutes, freezable, pollDelay, FAST_FROM, PROTECT_MS, COOLDOWN_MS, MIN_PERCENT, MAX_PERCENT, DEFAULT_PERCENT, clampPercent, eligible, order, pickNext, shouldRun };
