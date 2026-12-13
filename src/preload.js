'use strict';
// The only privileged surface. Loaded into the app's own UI, never into websites.
const { contextBridge, ipcRenderer, webFrame } = require('electron');
const CH = ['state:get','ws:add','ws:close','ws:select','sess:new','sess:select','sess:assign','sess:remove','sess:close',
  'sess:rename','sess:moveTo','sess:logout','sess:login','google:rename','side:tab','side:hide','sess:useGoogle','ws:move','pm:fill','pm:autofill','pm:unlock','pm:lock','hello:set','notes:hover','side:toggle','sess:openPage','history:clear','history:list','dl:choose','dl:folder','pm:list','pm:remove','pm:clear','pm:answer','theme:preview','google:another','google:cancel','google:add','google:signin','google:remove',
  'menu:open','ctx:account','ctx:site','task:when','dev:panel','dev:undock','dev:close','layout:dev','ws:starturl','sidebar:toggle','settings:save','sess:useGoogleMany','nav:go','nav:back','nav:forward','nav:reload','nav:external','ui:modal',
  'dl:toggle','dl:hide','dl:menu','dl:copylink','dl:delete','dl:drag','sidebar:tab','notes:pick','notes:unhide','watch:set','watch:clear','watch:get','note:savepage','note:togglepage','trail:step','find:open','dl:rename','dl:swapnames','spell:languages','dl:extract','dl:trashzip','pm:reveal','dl:list','dl:pause','dl:resume','dl:cancel','dl:remove','dl:clear','dl:open','dl:show','dl:folder','dl:grab','pm:suggest','dev:console','layout:sidebar','layout:panel','res:detail','res:free','diag:signin','dict:list','dict:add','dict:remove','alarm:set','alarm:clear','alarm:ack','tab:loadall','task:set','task:clear','task:run','task:stop','task:stopall','task:recstart','task:recstop','task:recadd','task:pageurl','task:survey','task:openpage','task:shotlist','task:shots','task:shotsave','spell:log','spell:logclear','spell:logexport','task:log','task:logclear'];
contextBridge.exposeInMainWorld('sb', {
  invoke: (ch, ...args) => CH.includes(ch) ? ipcRenderer.invoke(ch, ...args) : Promise.reject(new Error('bad channel')),
  on: (ev, cb) => { if (['state','notice','clip:time','focus-address','new-website','google-chooser','downloads','ctx','open-settings','pm-offer','pm-manage','side-tab','open-search','side-note','notes-highlight','dl-rename','res','dev-state'].includes(ev)) ipcRenderer.on(ev, (_e, p) => cb(p)); }
});
// The right-click menu asks whether a selected word is spelled correctly (yes/no only goes back).
ipcRenderer.on('spell:ask', (_e, token, word) => {
  let bad = null;
  try { bad = !!webFrame.isWordMisspelled(String(word).slice(0, 60)); } catch { /* spell checker not available */ }
  ipcRenderer.send('spell:reply', token, bad);
});
