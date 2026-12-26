'use strict';
// v78: what a Web Worker loads is reported on the worker's own DevTools channel, not the tab's. This attaches to each worker (and workers started
// by workers) and holds it until everyone listening (the file saver, the traffic recorder) has switched recording on for it. Their events then
// arrive on debugger 'message' with that channel's id as the fourth argument. Shared workers belong to the browser, not the tab, and are not reached.
const TYPES = new Set(['worker', 'iframe', 'worklet']);   // v80: audio worklets   // v79: frames from another website run apart from the tab, like workers
const AUTO = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };
const taps = new WeakMap();   // debugger -> { users: Set<setup>, sessions: Set<id>, listener, gone }

function create(dbg) {
  const t = { users: new Set(), sessions: new Set() };
  const send = (m, a, sid) => dbg.sendCommand(m, a, sid);
  t.listener = async (_e, method, p, parent) => {
    if (method === 'Target.detachedFromTarget') return void t.sessions.delete(p.sessionId);
    if (method !== 'Target.attachedToTarget') return;
    const sid = p.sessionId;
    if (!TYPES.has(p.targetInfo.type)) {   // anything else: let it run and leave it alone
      await send('Runtime.runIfWaitingForDebugger', {}, sid).catch(() => {});
      return void send('Target.detachFromTarget', { sessionId: sid }, parent || undefined).catch(() => {});
    }
    t.sessions.add(sid);
    try {
      for (const setup of t.users) await setup((m, a) => send(m, a, sid)).catch(() => {});
      await send('Target.setAutoAttach', AUTO, sid).catch(() => {});
    } finally { send('Runtime.runIfWaitingForDebugger', {}, sid).catch(() => {}); }   // never leave a worker paused
  };
  t.gone = () => drop(dbg);
  dbg.on('message', t.listener); dbg.on('detach', t.gone);
  taps.set(dbg, t);
  return t;
}
function drop(dbg) { const t = taps.get(dbg); if (!t) return; taps.delete(dbg); dbg.removeListener('message', t.listener); dbg.removeListener('detach', t.gone); }

// setup(send) switches recording on for one worker. Returns a function that stops listening.
async function join(dbg, setup) {
  const had = taps.get(dbg), t = had || create(dbg);
  t.users.add(setup);
  for (const sid of t.sessions) await setup((m, a) => dbg.sendCommand(m, a, sid)).catch(() => {});
  if (!had) await dbg.sendCommand('Target.setAutoAttach', AUTO).catch(() => {});
  return () => {
    if (taps.get(dbg) !== t || !t.users.delete(setup) || t.users.size) return;
    drop(dbg);
    try { if (dbg.isAttached()) dbg.sendCommand('Target.setAutoAttach', { autoAttach: false, waitForDebuggerOnStart: false, flatten: true }).catch(() => {}); } catch { /* the tab is gone */ }
  };
}
// Sends a command to every worker attached now.
const each = (dbg, method, args) => { const t = taps.get(dbg); for (const sid of t ? t.sessions : []) dbg.sendCommand(method, args, sid).catch(() => {}); };
module.exports = { join, each };
