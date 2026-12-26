'use strict';
// One row of the collapsed accounts column, drawn above the page (v60). The app sends the hovered row's look ('mini-row'); this page draws it, reports how wide
// the card is so the app can place the window, and turns a click into "select this account" (or "open the unassigned session"). Right-click is the account menu.
const $ = id => document.getElementById(id);
let cur = null;
// The few icons the header card needs (the same pictures as the panel's own buttons)
const HIC = { people: '<circle cx="6" cy="5.5" r="2.3"/><path d="M1.8 13c.3-2.4 2.1-3.8 4.2-3.8s3.9 1.4 4.2 3.8"/><circle cx="11.5" cy="6" r="1.8"/><path d="M11.2 9.4c1.7.1 3 1.2 3.3 3.1"/>',
  note: '<path d="M3 2.5h10v8l-3 3H3z"/><path d="M10 13.5v-3h3"/><path d="M5.5 6h5M5.5 8.5h3"/>', openall: '<rect x="2.5" y="3.5" width="11" height="9" rx="1.6"/><path d="M8 6v4M6 8h4"/>',
  back: '<path d="M10 3 5 8l5 5"/>', forward: '<path d="M6 3l5 5-5 5"/>' };
const hicon = name => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.6'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.innerHTML = HIC[name] || ''; return s; };
// v63: the wheel over the card scrolls the accounts list underneath (this window sits above it and would otherwise swallow the wheel)
const wheelFwd = e => { e.preventDefault(); sb.invoke('mini:act', { act: 'wheel', dy: e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY }); };
document.addEventListener('wheel', wheelFwd, { passive: false });
const drawHead = info => {
  cur = info; if (info.appearance) applyAppearance(info.appearance);
  document.body.classList.add('ishead');
  const box = $('head'); box.style.width = ''; box.classList.remove('grown');
  box.replaceChildren(...(info.items || []).slice(0, 8).map(it => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'hrow' + (it.sel ? ' sel' : ''); b.disabled = !!it.dis; b.setAttribute('aria-label', it.label || '');
    const ic = document.createElement('span'); ic.className = 'hic'; ic.appendChild(hicon(it.ic));
    b.title = it.label || ''; b.append(ic); b.addEventListener('click', () => sb.invoke('mini:act', { act: 'head', id: it.id, wsId: info.wsId })); return b;
  }));
  const r = box.getBoundingClientRect(), full = Math.ceil(r.width), h = Math.ceil(r.height);
  sb.invoke('mini:size', full, h);
  RailHover.slide(box, 64, full);
};
const draw = info => {
  if (info && info.kind === 'head') return drawHead(info);
  document.body.classList.remove('ishead');
  cur = info; if (info.appearance) applyAppearance(info.appearance);
  const av = $('avatar'); av.textContent = info.initial || '?'; av.className = info.kind === 'un' ? 'pending' : '';
  av.style.background = info.kind === 'un' ? '' : info.avBg || '';
  const ring = $('ring'); ring.style.setProperty('--c', info.ring || 'transparent'); ring.toggleAttribute('data-dashed', !!info.dashed);
  const tk = $('tk'); tk.classList.toggle('on', !!info.task); tk.classList.toggle('run', !!info.taskRun); tk.title = info.taskTip || '';
  const dot = $('dot'); dot.hidden = !info.dot; dot.style.setProperty('--d', info.dot || 'transparent');
  $('label').textContent = info.label || ''; $('sub').textContent = info.sub || ''; $('sub').className = info.err ? 'err' : '';
  $('av').title = info.kind !== 'un' && /^https?:/i.test(info.home || '') ? 'Go to ' + info.home : '';
  document.body.classList.toggle('sel', !!info.sel); document.body.classList.toggle('closed', !!info.closed);
  $('card').setAttribute('aria-label', [info.label, info.sub].filter(Boolean).join('. '));
  const card = $('card'); card.style.width = ''; const full = Math.ceil(card.getBoundingClientRect().width);
  sb.invoke('mini:size', full);                      // the window is made wide enough first; the card then grows out of the avatar (railhover.js)
  card.classList.remove('grown'); RailHover.slide(card, 64, full); requestAnimationFrame(() => card.classList.add('grown'));
};
sb.on('mini-row', draw);
// v76: on the avatar itself, a click goes to the tab's starting address; anywhere else it just shows the account.
$('card').addEventListener('click', e => { if (cur && cur.kind !== 'head') sb.invoke('mini:act', { act: cur.kind === 'un' ? 'new' : e.ctrlKey || e.metaKey ? 'pick' : e.target.closest('#av') ? 'home' : 'select', id: cur.id, wsId: cur.wsId }); });
$('card').addEventListener('contextmenu', e => { e.preventDefault(); if (cur && cur.kind !== 'un') sb.invoke('mini:act', { act: 'ctx', id: cur.id }); });
