'use strict';
// v81: the Highlight panel: a small frameless window at the pointer with columns of colours. It closes on a choice, on Escape and when it loses focus.
const path = require('path');
function create({ BrowserWindow, screen, ipcMain, parent, appearance, dark }) {
  let box = null, job = null;
  const close = () => { const b = box; box = null; job = null; if (b && !b.isDestroyed()) b.destroy(); };
  const mine = e => box && !box.isDestroyed() && e.sender === box.webContents;
  ipcMain.on('hl:pick', (e, p) => {
    if (!mine(e) || !job || !p) return;
    const { data, act } = job;
    if (p.action === 'colour') {   // only a colour the panel was given
      const offered = [...data.columns.flatMap(c => c[1].map(x => x[1])), ...data.recent];
      if (!offered.includes(p.hex)) return;
      close(); act.colour(p.hex);
    } else if (p.action === 'other') { close(); act.other(); }
    else close();
  });
  ipcMain.on('hl:size', (e, s) => {
    if (!mine(e) || !s || !Number.isFinite(s.width) || !Number.isFinite(s.height)) return;
    const at = screen.getCursorScreenPoint(), area = screen.getDisplayNearestPoint(at).workArea;
    const w = Math.round(Math.min(Math.max(s.width, 200), area.width)), h = Math.round(Math.min(Math.max(s.height, 100), area.height));
    box.setBounds({ x: Math.max(area.x, Math.min(at.x, area.x + area.width - w)), y: Math.max(area.y, Math.min(at.y, area.y + area.height - h)), width: w, height: h });
    box.show();
  });
  function open(data, act) {
    close();
    const win = parent(); if (!win || win.isDestroyed()) return;
    const b = box = new BrowserWindow({ parent: win, width: 760, height: 460, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, show: false, backgroundColor: dark() ? '#171d26' : '#f5f7fa',
      webPreferences: { preload: path.join(__dirname, 'highlight-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
    job = { data, act };
    b.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); b.webContents.on('will-navigate', e => e.preventDefault());
    b.on('blur', () => { if (box === b) close(); });
    b.webContents.once('did-finish-load', () => { if (!b.isDestroyed()) b.webContents.send('hl', { ...data, appearance: appearance() }); });
    b.loadFile(path.join(__dirname, 'ui', 'highlight.html')).catch(() => {});
  }
  return { open, close, window: () => box };
}
module.exports = { create };
