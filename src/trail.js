'use strict';
// Back and Forward through the accounts you selected, one trail for each website tab (workspace). In memory only: it starts empty when the app opens.
// Selecting an account adds it after the current place and drops anything that was ahead, like a browser's history. An account that has been
// removed (or moved to another tab) is skipped. Pure: main.js tells it which accounts still exist.
const MAX = 60;
class Trails {
  // exists(workspaceId, sessionId) -> true while that account is still in that website tab
  constructor(exists) { this.exists = exists; this.map = new Map(); }
  _of(ws) { let t = this.map.get(ws); if (!t) { t = { list: [], at: -1 }; this.map.set(ws, t); } return t; }
  _prune(ws) {
    const t = this._of(ws), keep = [];
    let at = -1;
    t.list.forEach((id, i) => { if (!this.exists(ws, id)) return; if (keep[keep.length - 1] !== id) keep.push(id); if (i <= t.at) at = keep.length - 1; });
    t.list = keep; t.at = keep.length ? Math.max(0, at) : -1;
    return t;
  }
  record(ws, id) {
    const t = this._prune(ws);
    if (t.list[t.at] === id) return;
    t.list.length = t.at + 1; t.list.push(id); t.at = t.list.length - 1;
    if (t.list.length > MAX) { t.list.shift(); t.at--; }
  }
  state(ws) { if (!ws) return { back: false, forward: false }; const t = this._prune(ws); return { back: t.at > 0, forward: t.at >= 0 && t.at < t.list.length - 1 }; }
  // dir -1 = Back, +1 = Forward. Returns the account to select, or null when there is nowhere to go.
  step(ws, dir) {
    if (!ws) return null;
    const t = this._prune(ws), j = t.at + (dir < 0 ? -1 : 1);
    if (j < 0 || j >= t.list.length) return null;
    t.at = j; return t.list[j];
  }
  drop(ws) { this.map.delete(ws); }
}
module.exports = { Trails, MAX };
