'use strict';
// The developer console docked beside the page (v55). Chromium's DevTools is shown inside a view of the app (setDevToolsWebContents) and its
// own row of text tabs (Elements, Console, Sources…) is hidden; the app draws a column of icons instead (ui/devrail.js) and tells DevTools which
// panel to show by clicking that tab. These strings run INSIDE the DevTools page. If DevTools changes so they find nothing, probe() says
// ok:false, the tabs are left alone and the column only offers Undock and Close.
const PANELS = [   // rail id, DevTools tab id, name
  ['elements', 'elements', 'Elements'], ['console', 'console', 'Console'], ['sources', 'sources', 'Sources'], ['network', 'network', 'Network'],
  ['performance', 'timeline', 'Performance'], ['memory', 'heap-profiler', 'Memory'], ['application', 'resources', 'Application'],
  ['security', 'security', 'Security'], ['lighthouse', 'lighthouse', 'Lighthouse'], ['recorder', 'chrome-recorder', 'Recorder']
];
const BUTTONS = { inspect: 'Select an element', device: 'Toggle device toolbar', settings: 'Settings' };
const DEEP = `const deep=(sel,root=document)=>{const f=root.querySelector(sel);if(f)return f;for(const e of root.querySelectorAll('*')){if(e.shadowRoot){const r=deep(sel,e.shadowRoot);if(r)return r;}}return null;};`;

// Hides the tab strip once (wide and off-screen, so every tab stays in the page instead of folding into a » menu) and reports which tabs exist and which is open.
const probe = () => `(() => { ${DEEP}
  const t = deep('[id="tab-console"]'); if (!t) return { ok: false };
  let h = t; while (h && !(h.classList && h.classList.contains('tabbed-pane-header'))) h = h.parentNode || h.host;
  if (!h) return { ok: false };
  if (h.dataset.sbhidden !== '1') { h.style.cssText = 'position:fixed;left:-6000px;top:0;width:2400px;height:30px;opacity:0;pointer-events:none'; h.dataset.sbhidden = '1'; window.dispatchEvent(new Event('resize')); }
  const tabs = [...h.querySelectorAll('.tabbed-pane-header-tab')], on = tabs.find(x => x.classList.contains('selected'));
  return { ok: true, present: tabs.map(x => x.id.replace(/^tab-/, '')), current: on ? on.id.replace(/^tab-/, '') : null };
})()`;
const press = `for (const ty of ['mousedown','mouseup','click']) n.dispatchEvent(new MouseEvent(ty,{bubbles:true,composed:true,cancelable:true,button:0,view:window}));`;
const tabScript = tabId => `(() => { ${DEEP} const n = deep('[id="tab-' + ${JSON.stringify(String(tabId).replace(/[^a-z-]/g, ''))} + '"]'); if (!n) return false; ${press} return true; })()`;
const buttonScript = label => `(() => { ${DEEP} const n = deep('button[aria-label^=' + ${JSON.stringify(JSON.stringify(label))} + ']'); if (!n) return false; ${press} return true; })()`;
const tabIdOf = railId => { const p = PANELS.find(x => x[0] === railId); return p ? p[1] : null; };
const railIdOf = tabId => { const p = PANELS.find(x => x[1] === tabId); return p ? p[0] : null; };
module.exports = { PANELS, BUTTONS, probe, tabScript, buttonScript, tabIdOf, railIdOf };
