'use strict';
// Preload for the notes popover. It can only read and change the notes of the account the popover is showing,
// and tell the main process whether the mouse is over it, whether a note is being edited, and how tall it wants to be.
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('notes', {
  add: text => call('notes:add', text),
  edit: (id, text) => call('notes:edit', id, text),
  setLink: (id, link) => call('notes:link', id, link),
  go: id => ipcRenderer.send('notes:go', String(id)),
  remove: id => call('notes:remove', id),
  restore: (note, index) => call('notes:restore', note, index),
  hide: (id, hide) => call('notes:hide', id, hide !== false),
  reorder: ids => call('notes:reorder', ids),
  over: b => ipcRenderer.send('notes:over', !!b),
  editing: b => ipcRenderer.send('notes:editing', !!b),
  size: h => ipcRenderer.send('notes:size', Number(h) || 0),
  close: () => ipcRenderer.send('notes:close'),
  on: (ev, cb) => { if (ev === 'show' || ev === 'focus-add') ipcRenderer.on('notes:' + ev, (_e, p) => cb(p)); }
});
