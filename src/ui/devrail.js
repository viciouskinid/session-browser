'use strict';
// The icon column of the docked developer console (v55). Each icon asks the app to show that DevTools panel (main.js: dev:panel). The app reports
// which panels exist and which is open ('dev-state'); if it could not take over DevTools' own tabs (ok:false) only Undock and Close are offered.
const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  elements: 'M8 7l-5 5 5 5M16 7l5 5-5 5', console: 'M4 7l5 5-5 5M12 18h8', sources: 'M6 3h8l4 4v14H6zM14 3v4h4',
  network: 'M3 12h4l3-8 4 16 3-8h4', performance: 'M4 18a8 8 0 1116 0M12 18l4-6', memory: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
  application: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  security: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', lighthouse: 'M10 3h4l1 6H9zM8.5 9L7 21h10l-1.5-12M9 14h6', recorder: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9a3 3 0 100 6 3 3 0 000-6z',
  inspect: 'M4 4h9M4 4v9M10 10l10 4-4 2-2 4z', device: 'M7 3h10v18H7zM11 18h2', settings: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  undock: 'M14 4h6v6M20 4l-9 9M10 6H5v13h13v-5', close: 'M6 6l12 12M18 6L6 18'
};
const NAMES = { elements: 'Elements', console: 'Console', sources: 'Sources', network: 'Network', performance: 'Performance', memory: 'Memory', application: 'Application', security: 'Security', lighthouse: 'Lighthouse', recorder: 'Recorder',
  inspect: 'Select element', device: 'Device toolbar', settings: 'Settings', undock: 'Undock', close: 'Close (F12)' };
const HINTS = { inspect: ' (Ctrl+Shift+C)', device: ' (Ctrl+Shift+M)', settings: ' (F1)' };
const icon = k => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', PATHS[k]); s.appendChild(p); return s; };
const label = (b, k) => { const n = document.createElement('span'); n.className = 'nm'; n.textContent = NAMES[k]; b.appendChild(n); b.setAttribute('aria-label', NAMES[k] + (HINTS[k] || '')); };
const btn = (k, host) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ib'; b.dataset.k = k; b.appendChild(icon(k)); label(b, k); b.onclick = () => sb.invoke('dev:panel', k); host.appendChild(b); return b; };
const panels = document.getElementById('panels'), tools = document.getElementById('tools');
for (const k of ['elements', 'console', 'sources', 'network', 'performance', 'memory', 'application', 'security', 'lighthouse', 'recorder']) btn(k, panels);
for (const k of ['inspect', 'device', 'settings']) btn(k, tools);
for (const k of ['undock', 'close']) { const b = document.getElementById(k); b.dataset.k = k; b.appendChild(icon(k)); label(b, k); }
document.getElementById('undock').onclick = () => sb.invoke('dev:undock');
document.getElementById('close').onclick = () => sb.invoke('dev:close');
panels.hidden = tools.hidden = true;   // shown once the app has taken over DevTools' tabs
sb.on('dev-state', st => {
  const ok = !!(st && st.ok); panels.hidden = tools.hidden = !ok;
  for (const b of panels.querySelectorAll('button')) { const here = ok && st.present.includes(b.dataset.k); b.disabled = !here; const on = here && st.current === b.dataset.k; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
});
sb.on('state', s => applyAppearance(s.appearance));
sb.invoke('state:get').then(r => { if (r.ok) applyAppearance(r.value.appearance); });
// Hover or focus a button: its name comes out of the icon (railhover.js). The app widens this see-through page to fit while it is out; the column itself never changes.
RailHover.attach(document.querySelectorAll('.ib'), { base: 34, max: 260, widen: w => sb.invoke('layout:devhover', w) });
// Drag the left edge to resize the console (the app moves the page as it goes and keeps the width when you let go).
(function () {
  const grip = document.getElementById('grip');
  let startX = 0, startW = 0, raf = 0, last = 0;
  const send = (w, commit) => { last = w; if (commit) { cancelAnimationFrame(raf); raf = 0; sb.invoke('layout:dev', w, true); } else if (!raf) raf = requestAnimationFrame(() => { raf = 0; sb.invoke('layout:dev', last, false); }); };
  let total = 560;   // the whole console's width (the column plus DevTools), kept in the app's settings data
  const take = s => { const w = s && s.ui && Number(s.ui.devWidth); if (Number.isFinite(w)) total = w; };
  sb.on('state', take); sb.invoke('state:get').then(r => { if (r.ok) take(r.value); });
  grip.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('drag'); startX = e.screenX; startW = total; });
  grip.addEventListener('pointermove', e => { if (grip.hasPointerCapture(e.pointerId)) send(startW + (startX - e.screenX), false); });
  const end = e => { if (!grip.hasPointerCapture(e.pointerId)) return; grip.releasePointerCapture(e.pointerId); grip.classList.remove('drag'); send(startW + (startX - e.screenX), true); };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
})();
