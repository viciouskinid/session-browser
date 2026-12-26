'use strict';
// v72: what CHANGES ON SCREEN while site traffic is recorded, and what the user clicked, so an export can show "click -> request -> page change".
// PAGE_SOURCE runs in its own isolated world of the recorded page (the page's scripts cannot see or call it). It reports element descriptions and
// text lengths; typed values are never read. Identifiers that look like data are blanked before they go into an export.

const BINDING = '__sbrec', WORLD = 'sbrec';
const PAGE_SOURCE = `(() => {
  if (window !== window.top) return;
  if (window.__sbwatch) window.__sbwatch();   // a watcher left by an earlier recording reports to nothing: replace it
  const send = window.${BINDING}; if (typeof send !== 'function') return;
  const SKIP = /^(script|style|link|meta|noscript|head|title|base)$/i;
  const one = e => ({ tag: e.localName, id: e.id || '', testid: e.getAttribute('data-testid') || e.getAttribute('data-test') || e.getAttribute('data-qa') || '', role: e.getAttribute('role') || '', type: e.getAttribute('type') || '', name: e.getAttribute('name') || '', classes: [...e.classList].slice(0, 3) });
  const describe = e => { const chain = [one(e)]; let p = e.parentElement, steps = 0; while (p && chain.length < 3 && steps++ < 12) { const d = one(p); if (d.id || d.testid || d.role || /^(main|nav|aside|header|footer|form|dialog|ul|ol|table)$/.test(d.tag)) chain.push(d); p = p.parentElement; } return chain; };
  const ours = e => !!(e && e.closest && e.closest('[data-sbplugin]'));
  let queue = new Map(), timer = null;
  const push = (kind, el, extra, more) => {
    if (!el || el.nodeType !== 1 || SKIP.test(el.localName) || ours(el)) return;
    const chain = describe(el), key = kind + '|' + (extra.attr || '') + '|' + JSON.stringify(chain);
    let x = queue.get(key); if (!x) { if (queue.size > 150) return; x = { at: Date.now(), kind, chain, count: 0, ...extra }; queue.set(key, x); }
    x.count++; if (more !== undefined) x.text = more;
    if (!timer) timer = setTimeout(flush, 250);
  };
  const flush = () => { clearTimeout(timer); timer = null; if (!queue.size) return; const batch = [...queue.values()]; queue = new Map(); try { send(JSON.stringify(batch)); } catch {} };
  const textOf = e => (e.textContent || '').trim().slice(0, 100000).length;
  const observer = new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'childList') {
        for (const n of m.addedNodes) { if (n.nodeType === 1) { if (!/^(html|body)$/.test(n.localName)) push('added', n, {}, textOf(n)); } else if (n.nodeType === 3 && n.data.trim()) push('text', m.target, {}, textOf(m.target)); }
        for (const n of m.removedNodes) if (n.nodeType === 1 && !SKIP.test(n.localName) && !ours(n)) push('removed', m.target, { child: one(n) });
      } else if (m.type === 'characterData') { const p = m.target.parentElement; if (p) push('text', p, {}, textOf(p)); }
      else if (m.target.getAttribute(m.attributeName) !== m.oldValue) {
        const v = m.target.getAttribute(m.attributeName), visible = m.target.checkVisibility ? m.target.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : true;
        push('attr', m.target, { attr: m.attributeName, state: /^(true|false|mixed)$/.test(v) ? v : '', visible });
      }
    }
  });
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'style', 'hidden', 'disabled', 'open', 'aria-expanded', 'aria-hidden', 'aria-selected', 'aria-checked', 'aria-busy'] });
  const typed = new WeakMap();
  const target = ev => { const t = ev.composedPath ? ev.composedPath()[0] : ev.target; return t && t.nodeType === 1 ? (t.closest('button,a,[role=button],[role=menuitem],[role=option],[role=tab],input,textarea,select,label,[contenteditable]') || t) : null; };
  const act = (what, el) => { push(what, el, {}); flush(); };
  const on = {
    click: ev => act('click', target(ev)),
    submit: ev => act('submit', ev.target),
    change: ev => act('change', target(ev)),
    input: ev => { const t = target(ev); if (t && Date.now() - (typed.get(t) || 0) > 3000) act('type', t); if (t) typed.set(t, Date.now()); },
    keydown: ev => { if (ev.key === 'Enter' && !ev.shiftKey) act('enter', target(ev)); },
  };
  for (const [k, f] of Object.entries(on)) addEventListener(k, f, true);
  window.__sbwatch = () => { flush(); observer.disconnect(); for (const [k, f] of Object.entries(on)) removeEventListener(k, f, true); delete window.__sbwatch; };
})()`;

const KINDS = new Set(['added', 'removed', 'text', 'attr', 'click', 'submit', 'change', 'type', 'enter']);
const str = (v, n = 80) => typeof v === 'string' ? v.slice(0, n) : '';
const node = d => d && typeof d === 'object' ? { tag: str(d.tag, 40).replace(/[^\w-]/g, ''), id: str(d.id), testid: str(d.testid), role: str(d.role, 40), type: str(d.type, 20), name: str(d.name), classes: Array.isArray(d.classes) ? d.classes.slice(0, 3).map(c => str(c)) : [] } : null;
// What arrives from the page is treated as untrusted: only known fields, short strings.
function clean(payload) {
  let list; try { list = JSON.parse(String(payload).slice(0, 200000)); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.slice(0, 160).filter(x => x && KINDS.has(x.kind) && Array.isArray(x.chain) && x.chain.length).map(x => ({
    at: Number(x.at) || Date.now(), kind: x.kind, chain: x.chain.slice(0, 3).map(node).filter(Boolean), count: Math.max(1, Number(x.count) || 1),
    text: Number.isFinite(x.text) ? x.text : null, attr: str(x.attr, 20).replace(/[^\w-]/g, ''), state: str(x.state, 8), visible: x.visible !== false, child: node(x.child),
  }));
}

// An identifier is kept when it looks like a name a developer wrote; parts that look like data (ids, e-mails, titles) become *.
function ident(s) {
  if (!s) return '';
  if (/[\s@"'\\]/.test(s)) return '*';
  let out = s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '*').replace(/\d{4,}/g, '*');
  out = out.split(/([-_:.])/).map(part => part.length >= 16 && /\d/.test(part) && /[a-z]/i.test(part) ? '*' : part).join('');
  return out.length > 48 ? '*' : out;
}
function selector(n) {
  if (!n) return '?';
  let s = n.tag || '?';
  if (ident(n.id)) s += '#' + ident(n.id);
  if (n.testid) s += `[data-testid="${ident(n.testid)}"]`;
  if (n.role) s += `[role="${ident(n.role)}"]`;
  if (n.name) s += `[name="${ident(n.name)}"]`;
  if (n.type) s += `[type="${ident(n.type)}"]`;
  if (!n.id && !n.testid) for (const c of n.classes) { const v = ident(c); if (v && v !== '*') s += '.' + v; }
  return s;
}
function describe(e) {
  const at = selector(e.chain[0]) + (e.chain.length > 1 ? ' in ' + e.chain.slice(1).map(selector).join(' in ') : '');
  const text = e.text ? ` <text ${e.text} chars>` : '';
  if (e.kind === 'click') return `YOU clicked ${at}`;
  if (e.kind === 'type') return `YOU typed into ${at}`;
  if (e.kind === 'enter') return `YOU pressed Enter in ${at}`;
  if (e.kind === 'submit') return `YOU submitted ${at}`;
  if (e.kind === 'change') return `YOU changed ${at}`;
  if (e.kind === 'added') return `screen: added ${at}${text}`;
  if (e.kind === 'removed') return `screen: removed ${e.child ? selector(e.child) : 'an element'} from ${at}`;
  if (e.kind === 'text') return `screen: text changed in ${at}${text}`;
  return `screen: ${e.attr}${e.state ? '=' + e.state : ''} changed on ${at}${e.visible ? '' : ' (now hidden)'}`;
}
// One list in time order. Requests and screen changes are linked only by their timing.
function timeline(entries, events, urlOf, max = 900) {
  const rows = [];
  for (const e of entries) {
    const name = `${e.type === 'WebSocket' ? 'WS' : e.method} ${urlOf(e.url).split('?')[0]}`;
    rows.push({ at: e.at, line: `${e.type === 'Document' ? 'page load' : 'request'} ${name}` });
    if (e.end) rows.push({ at: e.end, line: `  reply ${e.status || e.error || ''} ${name}` });
    let last = '';
    for (const f of e.frames || []) if (f.at && f.dir !== last) { last = f.dir; rows.push({ at: f.at, line: `  socket message ${f.dir} ${name}` }); }
  }
  for (const e of events) rows.push({ at: e.at, line: describe(e), n: e.count });
  rows.sort((a, b) => a.at - b.at);
  const out = [], t0 = rows.length ? rows[0].at : 0;
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.line === r.line) { last.n += r.n || 1; continue; }
    out.push({ at: r.at, line: r.line, n: r.n || 1 });
  }
  const lines = out.slice(0, max).map(r => `+${((r.at - t0) / 1000).toFixed(1)}s  ${r.line}${r.n > 1 ? ` (x${r.n})` : ''}`);
  if (out.length > max) lines.push(`(${out.length - max} later lines left out)`);
  return lines.join('\n').replace(/```/g, "'''");
}
module.exports = { BINDING, WORLD, PAGE_SOURCE, clean, ident, selector, describe, timeline };
