'use strict';
// v72: "Site scripts": the user's own JavaScript for one website, run by the app on pages of that exact origin. Off until the user turns it on, and
// turned off again whenever its code is edited. Kept in site-scripts.json in the app's data folder. Only the side panel can add or change one.
const fs = require('fs'), path = require('path'), vm = require('vm'), { randomUUID } = require('crypto');
const MAX_CODE = 300 * 1024, MAX_SCRIPTS = 100, WORLD_ID = 4711;

const originOf = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : ''; } catch { return ''; } };
const body = code => `(async function (sb) {\n${code}\n})`;

// The helper every script gets as `sb`, and the guard that runs each script once per page.
function wrap(s) {
  return `(() => {
  const done = globalThis.__sbScripts || (globalThis.__sbScripts = new Set());
  if (done.has(${JSON.stringify(s.id)})) return 'already';
  done.add(${JSON.stringify(s.id)});
  const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v); } n.append(...kids.filter(x => x != null)); return n; };
  const panel = title => {
    const host = el('div', { 'data-sbplugin': '', style: 'position:fixed;right:16px;bottom:16px;z-index:2147483647' }), root = host.attachShadow({ mode: 'open' });
    const content = el('div', { style: 'padding:10px;overflow:auto;max-height:60vh' });
    const head = el('div', { style: 'display:flex;gap:8px;align-items:center;padding:6px 10px;background:#0f6b63;color:#fff;cursor:move;user-select:none' }, el('b', { style: 'flex:1' }, title || ${JSON.stringify(s.name)}),
      el('button', { style: 'border:0;background:transparent;color:inherit;cursor:pointer', 'aria-label': 'Hide', onclick: () => { content.style.display = content.style.display === 'none' ? 'block' : 'none'; } }, '–'),
      el('button', { style: 'border:0;background:transparent;color:inherit;cursor:pointer', 'aria-label': 'Close', onclick: () => host.remove() }, '×'));
    head.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const r = host.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top; head.setPointerCapture(e.pointerId);
      head.onpointermove = m => { host.style.left = Math.max(0, Math.min(innerWidth - 60, m.clientX - dx)) + 'px'; host.style.top = Math.max(0, Math.min(innerHeight - 30, m.clientY - dy)) + 'px'; host.style.right = host.style.bottom = 'auto'; };
      head.onpointerup = () => { head.onpointermove = null; }; });
    root.append(el('div', { style: 'width:320px;background:#fff;color:#111;border:1px solid #bbb;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.25);overflow:hidden;font:13px system-ui,sans-serif' }, head, content));
    document.documentElement.append(host); return content;
  };
  const run = ${body(s.code)};
  const p = run({ el, panel, name: ${JSON.stringify(s.name)} }).then(() => 'ok', e => { console.error('Site script ' + ${JSON.stringify(s.name)} + ':', e); return 'error: ' + (e && e.message || e); });
  return Promise.race([p, new Promise(r => setTimeout(() => r('running'), 1500))]);
})()`;
}

function create(file) {
  let list = [];
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(d)) list = d.filter(s => s && s.id && originOf(s.origin) === s.origin && typeof s.code === 'string'); } catch {}
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(list, null, 1), { mode: 0o600 }); fs.renameSync(tmp, file); };
  const get = id => { const s = list.find(x => x.id === id); if (!s) throw new Error('That script is no longer there.'); return s; };
  return {
    list: () => list.map(s => ({ ...s })),
    put({ id, name, site, code }) {
      const origin = originOf(String(site || '').trim()); if (!origin) throw new Error('Enter the website address, such as https://example.com');
      code = String(code || ''); if (!code.trim()) throw new Error('Paste the script first.'); if (code.length > MAX_CODE) throw new Error('That script is too large.');
      try { new vm.Script(body(code)); } catch (e) { throw new Error('The script has a mistake and was not saved: ' + e.message); }   // parsed only, never run here
      name = String(name || '').trim().slice(0, 60) || new URL(origin).hostname;
      let s = id ? get(id) : null;
      if (!s) { if (list.length >= MAX_SCRIPTS) throw new Error('There are too many scripts.'); s = { id: randomUUID(), enabled: false }; list.push(s); }
      else if (s.code !== code || s.origin !== origin) s.enabled = false;   // changed: read it and turn it on again
      Object.assign(s, { name, origin, code }); save(); return { ...s };
    },
    enable(id, on) { const s = get(id); s.enabled = !!on; save(); return { ...s }; },
    remove(id) { get(id); list = list.filter(x => x.id !== id); save(); },
    // Run the switched-on scripts of this page's site. Returns one result per script.
    async run(wc) {
      const origin = originOf(wc.getURL()); if (!origin) return [];
      const out = [];
      for (const s of list.filter(x => x.enabled && x.origin === origin)) {
        try { out.push({ id: s.id, result: await wc.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: wrap(s) }]) }); }
        catch (e) { out.push({ id: s.id, result: 'error: ' + e.message }); }
      }
      return out;
    },
  };
}
module.exports = { create, wrap, originOf, MAX_CODE };
