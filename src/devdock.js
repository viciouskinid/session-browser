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
  window.__sbHead = h;   // v61: kept, so the next checks do not search the whole DevTools page again
  const tabs = [...h.querySelectorAll('.tabbed-pane-header-tab')], on = tabs.find(x => x.classList.contains('selected'));
  return { ok: true, present: tabs.map(x => x.id.replace(/^tab-/, '')), current: on ? on.id.replace(/^tab-/, '') : null };
})()`;
// v61: the same answer as probe() from the header found last time. Searching every element of DevTools (the DOM tree of a big page is in there) twice a second made
// the console slow to show a page's HTML; now the search runs once, and again only if DevTools redrew and the saved header is gone. null = search again.
const fast = () => `(() => { const h = window.__sbHead; if (!h || !h.isConnected || h.dataset.sbhidden !== '1') return null;
  const tabs = [...h.querySelectorAll('.tabbed-pane-header-tab')], on = tabs.find(x => x.classList.contains('selected'));
  return { ok: true, present: tabs.map(x => x.id.replace(/^tab-/, '')), current: on ? on.id.replace(/^tab-/, '') : null };
})()`;
const press = `for (const ty of ['mousedown','mouseup','click']) n.dispatchEvent(new MouseEvent(ty,{bubbles:true,composed:true,cancelable:true,button:0,view:window}));`;
const tabScript = tabId => `(() => { ${DEEP} const n = deep('[id="tab-' + ${JSON.stringify(String(tabId).replace(/[^a-z-]/g, ''))} + '"]'); if (!n) return false; ${press} return true; })()`;
const buttonScript = label => `(() => { ${DEEP} const n = deep('button[aria-label^=' + ${JSON.stringify(JSON.stringify(label))} + ']'); if (!n) return false; ${press} return true; })()`;
// The Elements panel's own row of tabs (Styles, Computed, Layout, Event Listeners, DOM breakpoints, Properties, Accessibility) becomes a rail of icons
// down the left of that pane, drawn inside the DevTools page: Chromium's row is moved off-screen (every tab stays in the page) and each icon presses the
// real tab. A hovered icon grows to the right over the pane to show its name. It is rebuilt if DevTools redraws, and skipped if the layout is not recognised.
const SIDE_ICONS = {
  'styles': 'M4 20l4-1 10-10-3-3L5 16zM14 6l3 3', 'computed': 'M5 4h14v16H5zM5 9h14M10 9v11', 'elements.layout': 'M4 4h16v16H4zM4 10h16M10 10v10',
  'elements.event-listeners': 'M13 3L5 14h6l-1 7 8-11h-6z', 'elements.dom-breakpoints': 'M12 5a7 7 0 100 14 7 7 0 000-14zM12 10a2 2 0 100 4 2 2 0 000-4z',
  'elements.dom-properties': 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', 'accessibility.view': 'M12 3a2 2 0 100 4 2 2 0 000-4zM5 9h14M12 9v6M9 21l3-6 3 6'
};
const side = () => `(() => { ${DEEP}
  const S = window.__sbSide;   // the Elements rail found last time: when it is still in the page and nothing changed, only the highlighted icon is updated
  if (S && S.rail.isConnected && S.box.isConnected && S.h.isConnected) {
    const tabs = [...S.h.querySelectorAll('.tabbed-pane-header-tab')];
    if (tabs.map(x => x.id).join(',') === S.rail.dataset.key && getComputedStyle(S.box).flexDirection === 'row') {
      for (const b of S.rail.querySelectorAll('button')) { const r = tabs.find(x => x.id === b.dataset.tab); b.classList.toggle('on', !!(r && r.classList.contains('selected'))); }
      return 'ok';
    }
  }
  const ICONS = ${JSON.stringify(SIDE_ICONS)};
  const t = deep('[id="tab-styles"]'); if (!t) return 'none';
  let h = t; while (h && !(h.classList && h.classList.contains('tabbed-pane-header'))) h = h.parentNode || h.host;
  if (!h || !h.parentNode) return 'none';
  const box = h.parentNode, content = [...box.children].find(c => c !== h && c.classList && c.classList.contains('tabbed-pane-content'));
  if (!content || getComputedStyle(box).display !== 'flex') return 'unrecognised';
  const tabs = [...h.querySelectorAll('.tabbed-pane-header-tab')];
  // v61: this has its own flag. probe() hides the same header first and marks it, so the header's mark said "done" before the box was ever turned into a row:
  // the rail sat above the content in a column, with the content squeezed underneath it.
  if (h.dataset.sbhidden !== '1') { h.style.cssText = 'position:fixed;left:-6000px;top:0;width:2400px;height:30px;opacity:0;pointer-events:none'; h.dataset.sbhidden = '1'; }
  // DevTools' .vbox rule says column !important, so only an important rule beats it.
  if (box.dataset.sbrow !== '1' || getComputedStyle(box).flexDirection !== 'row') {
    box.style.setProperty('flex-direction', 'row', 'important'); box.dataset.sbrow = '1'; content.style.minWidth = '0'; content.style.flex = '1 1 auto'; content.style.minHeight = '0'; window.dispatchEvent(new Event('resize'));
  }
  let rail = box.querySelector(':scope > .sb-erail');
  const key = tabs.map(x => x.id).join(',');
  if (rail && rail.dataset.key !== key) { rail.remove(); rail = null; }
  const NS = 'http://www.w3.org/2000/svg', real = id => tabs.find(x => x.id === id);
  if (!rail) {
    rail = document.createElement('div'); rail.className = 'sb-erail'; rail.dataset.key = key;
    const css = document.createElement('style');
    css.textContent = '.sb-erail{box-sizing:border-box;flex:none;position:relative;z-index:6;width:38px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:6px 0 6px 3px;background:var(--sys-color-cdt-base-container,#f3f3f3);border-right:1px solid var(--sys-color-divider,#c8c8c8)}'
      + '.sb-erail button{box-sizing:border-box;flex:none;display:inline-flex;align-items:center;height:30px;width:30px;padding:0;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--sys-color-on-surface-subtle,#555);cursor:pointer;white-space:nowrap;overflow:hidden;max-width:30px;transition:max-width .16s ease;font:12px system-ui,sans-serif}'
      + '.sb-erail svg{flex:none;width:18px;height:18px;margin:0 5px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}'
      + '.sb-erail .nm{display:none;padding-right:10px;pointer-events:none}'
      + '.sb-erail button.on{background:var(--sys-color-tonal-container,#d3e3fd);color:var(--sys-color-on-tonal-container,#0b57d0)}'
      + '.sb-erail button:hover,.sb-erail button:focus-visible{width:auto;max-width:260px;position:relative;z-index:7;background:var(--sys-color-surface,#fff);color:var(--sys-color-on-surface,#1f1f1f);border-color:var(--sys-color-divider,#c8c8c8);box-shadow:0 2px 10px rgba(0,0,0,.28);outline:0}'
      + '.sb-erail button.on:hover{background:var(--sys-color-tonal-container,#d3e3fd)}'
      + '.sb-erail button:hover .nm,.sb-erail button:focus-visible .nm{display:inline}';
    rail.appendChild(css);
    for (const tab of tabs) {
      const id = tab.id.replace(/^tab-/, ''), name = (tab.getAttribute('aria-label') || tab.textContent || id).trim();
      const b = document.createElement('button'); b.type = 'button'; b.dataset.tab = tab.id; b.title = ''; b.setAttribute('aria-label', name);
      const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
      const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICONS[id] || 'M12 8a4 4 0 100 8 4 4 0 000-8z'); s.appendChild(p); b.appendChild(s);
      const n = document.createElement('span'); n.className = 'nm'; n.textContent = name; b.appendChild(n);
      b.addEventListener('click', () => { const r = real(tab.id); if (r) for (const ty of ['mousedown', 'mouseup', 'click']) r.dispatchEvent(new MouseEvent(ty, { bubbles: true, composed: true, cancelable: true, button: 0, view: window })); });
      rail.appendChild(b);
    }
    box.insertBefore(rail, content);
  }
  for (const b of rail.querySelectorAll('button')) { const r = real(b.dataset.tab); b.classList.toggle('on', !!(r && r.classList.contains('selected'))); }
  window.__sbSide = { h, box, rail };
  return 'ok';
})()`;
const tabIdOf = railId => { const p = PANELS.find(x => x[0] === railId); return p ? p[1] : null; };
const railIdOf = tabId => { const p = PANELS.find(x => x[1] === tabId); return p ? p[0] : null; };
module.exports = { PANELS, BUTTONS, SIDE_ICONS, probe, fast, side, tabScript, buttonScript, tabIdOf, railIdOf };
