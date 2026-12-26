'use strict';
// The only privileged surface. Loaded into the app's own UI, never into websites.
const { contextBridge, ipcRenderer, webFrame } = require('electron');
const CH = ['state:get','ws:add','ws:close','ws:select','sess:new','sess:select','sess:home','sess:picked','sess:assign','sess:remove','sess:close',
  'sess:rename','sess:moveTo','sess:logout','sess:login','google:rename','side:tab','side:hide','sess:useGoogle','ws:move','pm:fill','pm:autofill','pm:unlock','pm:lock','hello:set','notes:hover','side:toggle','sess:openPage','history:clear','history:list','dl:choose','dl:folder','pm:list','pm:remove','pm:clear','pm:answer','theme:preview','google:another','google:cancel','google:add','google:signin','google:remove',
  'menu:open','ctx:account','ctx:site','task:when','dev:panel','dev:undock','dev:close','layout:dev','layout:devhover','mini:show','mini:size','mini:hide','mini:act','ws:starturl','sidebar:toggle','settings:save','sess:useGoogleMany','nav:go','nav:back','nav:forward','nav:reload','nav:external','ui:modal',
  'dl:revertnames','ex:open','ex:close','ex:list','ex:view','ex:launch','ex:show','ex:drag','ex:files','ex:zip','ex:delete','site:finish','site:cancel','site:state','ex:copy','ex:menu','ex:openhtml','tr:start','tr:reload','tr:stop','tr:clear','tr:list','tr:detail','tr:export','tr:raise','tr:hideSite','site:again','tr:timeline','ss:list','ss:save','ss:enable','ss:delete','tr:copy','tr:save','ex:rename','dl:toggle','dl:hide','dl:menu','dl:copylink','dl:delete','dl:drag','sidebar:tab','notes:pick','notes:unhide','watch:set','watch:clear','watch:get','note:savepage','note:togglepage','note:deletepage','note:undeletepage','trail:step','find:open','dl:rename','dl:swapnames','spell:languages','dl:extract','dl:trashzip','dl:zipfolder','pm:reveal','dl:list','dl:pause','dl:resume','dl:cancel','dl:remove','dl:clear','dl:open','dl:show','dl:folder','dl:grab','pm:suggest','dev:console','layout:sidebar','layout:panel','res:detail','res:free','diag:signin','dict:list','dict:add','dict:remove','alarm:set','alarm:clear','alarm:ack','tab:loadall','task:set','task:clear','task:run','task:stop','task:stopall','task:recstart','task:recstop','rec:size','rec:move','rec:drag','task:recadd','task:pageurl','task:survey','task:openpage','task:shotlist','task:shots','task:shotsave','spell:log','spell:logclear','spell:logexport','task:log','task:logclear'];
contextBridge.exposeInMainWorld('sb', {
  invoke: (ch, ...args) => CH.includes(ch) ? ipcRenderer.invoke(ch, ...args) : Promise.reject(new Error('bad channel')),
  on: (ev, cb) => { if (['state','notice','clip:edit','focus-address','new-website','google-chooser','downloads','ctx','open-settings','pm-offer','pm-manage','side-tab','open-search','side-note','notes-highlight','dl-rename','dl-explore','ex-view','ex-rename','ex-loose','ex-changed','site-warn','site-cap','traffic','res','dev-state','mini-row','rail-wheel','acct-pick','rec-state'].includes(ev)) ipcRenderer.on(ev, (_e, p) => cb(p)); }
});
// The right-click menu asks whether a selected word is spelled correctly (yes/no only goes back).
ipcRenderer.on('spell:ask', (_e, token, word) => {
  let bad = null;
  try { bad = !!webFrame.isWordMisspelled(String(word).slice(0, 60)); } catch { /* spell checker not available */ }
  ipcRenderer.send('spell:reply', token, bad);
});
