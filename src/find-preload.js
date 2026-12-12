'use strict';
// Preload for the find-in-page bar. It can search the page that is showing, step through matches, and close.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('finder', {
  query: (text, opts) => ipcRenderer.send('find:query', String(text || ''), { forward: opts && opts.forward !== false, next: !!(opts && opts.next), matchCase: !!(opts && opts.matchCase) }),
  close: () => ipcRenderer.send('find:close'),
  on: (ev, cb) => { if (ev === 'show' || ev === 'result') ipcRenderer.on('find:' + ev, (_e, p) => cb(p)); }
});
