'use strict';
// Runs the steps of a timed action against one account's page (v38). It has no Electron import: the page (a webContents), the clock and the way to
// talk to the page's preload are passed in, so the tests can run it against fakes and a probe can run it against the real thing.
//
// What reaches the page is REAL input from the app (webContents.sendInputEvent / insertText): the page sees trusted mouse and key events, exactly as if
// a person had used the mouse and keyboard, even while the account is hidden and another account has the focus (checked in Electron). Nothing is
// injected into the page's own scripts. Elements are found again every time (sitepreload.js, op "find") and a step that cannot find its element stops
// the run with a message; it never clicks a remembered position.
const Tasks = require('./ui/tasks.js');

const sleepMs = ms => new Promise(r => setTimeout(r, ms));
const jitter = (a, b) => a + Math.floor(Math.random() * (b - a));

// Asks the page's preload to do something small and answer (find an element, read back what was typed...). Only the page's main frame is believed.
function createPageOps(ipcMain) {
  const waits = new Map(); let tok = 0;
  ipcMain.on('task:reply', (e, token, res) => {
    const w = waits.get(token);
    if (!w || w.id !== e.sender.id || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
    waits.delete(token); w.done(res && typeof res === 'object' ? res : { ok: false, error: 'No answer.' });
  });
  return function pageOp(wc, op, arg, timeout = 8000) {
    return new Promise(resolve => {
      const token = ++tok;
      const timer = setTimeout(() => { waits.delete(token); resolve({ ok: false, error: 'The page did not answer.' }); }, timeout);
      waits.set(token, { id: wc.id, done: r => { clearTimeout(timer); resolve(r); } });
      try { wc.send('task:op', token, op, arg || {}); } catch { clearTimeout(timer); waits.delete(token); resolve({ ok: false, error: 'The page is not there.' }); }
    });
  };
}

async function runSteps(ctx) {
  const { wc, steps, pageOp } = ctx;
  const aborted = ctx.aborted || (() => false), sleep = ctx.sleep || sleepMs, now = ctx.now || Date.now, report = ctx.report || (() => {}), maxMs = ctx.maxMs || Tasks.MAX_RUN_MS;
  const C = { wc, pageOp, aborted, sleep, now };
  const t0 = now(); let done = 0;
  const fail = (i, msg) => ({ ok: false, done: i, message: `Step ${i + 1} (${Tasks.describe(steps[i])}): ${msg}` });
  for (let i = 0; i < steps.length; i++) {
    if (aborted()) return { ok: false, done: i, message: 'Stopped.', stopped: true };
    if (now() - t0 > maxMs) return fail(i, 'The run took too long and was stopped.');
    report(i);
    let r;
    try { r = await doStep(C, steps[i]); } catch (e) { r = { ok: false, error: e && e.message ? e.message : 'Something went wrong.' }; }
    if (ctx.shot) { try { await ctx.shot(i, !!r.ok || !!r.skipped, r); } catch { /* a screenshot is never worth failing a run for */ } }
    if (r.blocked) return { ...fail(i, r.error), blocked: true, retrySafe: steps.slice(0, i).every(x => ['wait', 'waitfor', 'goto'].includes(x.type)) };   // nothing typed or clicked yet, so it can be run again
    if (!r.ok) return r.stopped ? { ok: false, done: i, message: 'Stopped.', stopped: true } : { ...fail(i, r.error), cover: r.cover };
    done = i + 1;
    await sleep(jitter(250, 600));   // a short natural pause between steps
  }
  return { ok: true, done, message: '' };
}

// Waits (up to `seconds`) for the element, scrolled into view and ready to be used. { ok, x, y } with the point in the page's own pixels.
async function findWait(C, loc, seconds, { ready = true } = {}) {
  const end = C.now() + seconds * 1000; let last = null;
  do {
    if (C.aborted()) return { ok: false, stopped: true };
    const r = await C.pageOp(C.wc, 'find', { loc });
    if (r && r.ok && r.found && (!ready || (!r.covered && !r.disabled))) return r;
    last = r;
    await C.sleep(400);
  } while (C.now() < end);
  const why = last && last.found ? (last.covered ? `something else is covering it${last.cover ? ` (${last.cover})` : ''}` : last.disabled ? 'it is switched off' : 'it is not showing') : 'it was not found on the page';
  return { ok: false, error: `could not use “${Tasks.locName(loc)}”: ${why}.`, cover: last && last.covered ? (last.cover || 'something') : undefined };
}

// A real click. Returns false when the page never received it (a page that is not in view might not take input): the run then reports it, and the app
// shows the account and tries again if nothing had been done yet.
async function nativeClick(C, x, y, count = 1) {
  const z = (C.wc.getZoomFactor && C.wc.getZoomFactor()) || 1, px = Math.round(x * z), py = Math.round(y * z);
  await C.pageOp(C.wc, 'probe', { arm: true });
  C.wc.sendInputEvent({ type: 'mouseMove', x: px, y: py }); await C.sleep(jitter(60, 140));
  for (let c = 1; c <= count; c++) {
    C.wc.sendInputEvent({ type: 'mouseDown', x: px, y: py, button: 'left', clickCount: c }); await C.sleep(jitter(40, 110));
    C.wc.sendInputEvent({ type: 'mouseUp', x: px, y: py, button: 'left', clickCount: c }); await C.sleep(60);
  }
  const r = await C.pageOp(C.wc, 'probe', {});
  return !!(r && r.ok && r.hit);
}
const NOT_DELIVERED = { ok: false, blocked: true, error: 'the page did not receive the click while it was out of view. Choose “Show the account while it runs” for this account.' };
async function pause(C, seconds) {   // a wait that notices Stop
  const end = C.now() + seconds * 1000;
  while (C.now() < end) { if (C.aborted()) return false; await C.sleep(Math.min(250, Math.max(1, end - C.now()))); }
  return true;
}

// Up to three passes: click the close-like button of a dialog, or press Escape when it has none. Never fails.
async function closeDialogs(C) {
  for (let pass = 0; pass < 3; pass++) {
    if (C.aborted()) return;
    const r = await C.pageOp(C.wc, 'closebtn');
    if (!r || !r.ok || !r.dialog) return;
    if (r.found) await nativeClick(C, r.x, r.y);
    else for (const e of Tasks.keyEvents({ key: 'Escape' })) { C.wc.sendInputEvent(e); await C.sleep(jitter(30, 80)); }
    await C.sleep(500);
  }
}

async function doStep(C, s) {
  const { wc } = C;
  // "Skip if it isn't there": a short wait (3 s unless the step says otherwise); a missing or covered element is then not an error. Stop is still honoured.
  const wait = s.timeout || (s.optional ? 3 : Tasks.DEFAULT_TIMEOUT);
  const skip = f => (s.optional && !f.stopped ? { ok: true, skipped: true } : f);
  switch (s.type) {
    case 'closedialog': await closeDialogs(C); return C.aborted() ? { ok: false, stopped: true } : { ok: true };
    case 'click': {
      const f = await findWait(C, s.loc, wait); if (!f.ok) return skip(f);
      return (await nativeClick(C, f.x, f.y)) ? { ok: true } : NOT_DELIVERED;
    }
    case 'waitfor': {
      const f = await findWait(C, s.loc, wait, { ready: false }); return f.ok ? { ok: true } : skip(f);
    }
    case 'type': {
      if (s.loc) {
        const f = await findWait(C, s.loc, wait); if (!f.ok) return skip(f);
        if (!(await nativeClick(C, f.x, f.y))) return NOT_DELIVERED;
        await C.sleep(200);
        let a = await C.pageOp(wc, 'active');
        if (!a.ok || !a.editable) { await C.pageOp(wc, 'focusloc', { loc: s.loc }); a = await C.pageOp(wc, 'active'); }   // the click did not give it the cursor: focus it directly
        if (!a.ok || !a.editable) return { ok: false, error: `“${Tasks.locName(s.loc)}” is not a box that takes text.` };
      } else {
        const a = await C.pageOp(wc, 'active');
        if (!a.ok || !a.editable) return { ok: false, error: 'no box has the cursor. Put a Click step on the box before this one.' };
      }
      if (s.clear) await C.pageOp(wc, 'selectall');
      wc.insertText(s.text); await C.sleep(250);
      let v = await C.pageOp(wc, 'typed', { text: s.text });
      if (!v.ok || !v.typed) {   // the page took no notice of the typed text: put it in the way an editor's own paste would
        await C.pageOp(wc, 'insert', { text: s.text }); await C.sleep(250);
        v = await C.pageOp(wc, 'typed', { text: s.text });
        if (!v.ok || !v.typed) return { ok: false, error: 'the text did not appear in the box.' };
      }
      return { ok: true };
    }
    case 'key': {
      for (const e of Tasks.keyEvents(s)) { wc.sendInputEvent(e); await C.sleep(jitter(30, 80)); }
      return { ok: true };
    }
    case 'wait': return (await pause(C, s.seconds)) ? { ok: true } : { ok: false, stopped: true };
    case 'goto': {
      if (!Tasks.sameSite(wc.getURL(), s.url)) return { ok: false, error: 'only addresses on this account’s own website are allowed.' };
      try { await wc.loadURL(s.url); } catch (e) { if (!(e && /ERR_ABORTED/.test(String(e.message)))) return { ok: false, error: 'the address did not load.' }; }
      const end = C.now() + 30000;
      while (wc.isLoading() && C.now() < end) { if (C.aborted()) return { ok: false, stopped: true }; await C.sleep(300); }
      await C.sleep(800); return { ok: true };
    }
    case 'scroll': { const r = await C.pageOp(wc, 'scroll', { dy: s.dy }); await C.sleep(300); return r && r.ok ? { ok: true } : { ok: false, error: 'the page could not be scrolled.' }; }
  }
  return { ok: false, error: 'unknown step.' };
}

module.exports = { closeDialogs, createPageOps, runSteps, findWait, doStep };
