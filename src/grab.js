'use strict';
// While the pointer is over something that can be dragged out, an inactive window is made unfocusable so that the drag does not raise it (Windows).
// v80: Windows leaves an unfocusable window off the taskbar, so the taskbar button is asked for again, and the safety timer is restarted on every call.
function create(getWin, platform = process.platform, ms = 6000) {
  let grabbing = false, timer = null;
  function setGrab(on) {
    clearTimeout(timer);
    const win = getWin();
    if (!win || win.isDestroyed()) { grabbing = false; return; }
    if (on) {
      if (platform !== 'win32' || (!grabbing && win.isFocused())) return;
      if (!grabbing) { grabbing = true; win.setFocusable(false); win.setSkipTaskbar(false); }
      timer = setTimeout(() => setGrab(false), ms);
    } else if (grabbing) { grabbing = false; win.setFocusable(true); win.setSkipTaskbar(false); }
  }
  return setGrab;
}
module.exports = { create };
