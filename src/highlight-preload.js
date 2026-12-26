'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hl', {
  onData: cb => ipcRenderer.on('hl', (_e, d) => cb(d)),
  pick: p => ipcRenderer.send('hl:pick', p),
  size: s => ipcRenderer.send('hl:size', s),
});
