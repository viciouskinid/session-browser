'use strict';
// v73, v79 ("Capture site"): the page and the files it loaded, written as a folder that can be browsed or opened offline.
// v79 also keeps every page and frame loaded while capturing, and a copy of each different screen in screens/.
// clicked.html is the page as it was left, refreshed.html as it looks after a reload (both with scripts removed, so they cannot blank themselves or
// navigate away); original.html is what the server sent, and site.json lets src/localsite.js serve it like its own website (v75).
// Nothing is blanked out: a page saved while signed in holds whatever it showed.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const Limits = require('./capturelimits');
const tap = require('./workertap');
const MAX_FILES = 2000, WORLD = 4712;   // sizes: src/capturelimits.js (v74, chosen in Settings)
const KEEP = new Set(['Document', 'Stylesheet', 'Script', 'Image', 'Font', 'Media', 'Manifest', 'Other', 'TextTrack']);
// v74: what the page's code fetched (XHR / fetch) is saved only when it is a FILE (a model, picture, sound, font, archive…), not a data reply.
const FILE_EXT = /\.(glb|gltf|bin|obj|mtl|fbx|stl|ply|usdz|3ds|dae|ktx2?|basis|drc|hdr|exr|dds|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp3|wav|ogg|m4a|mp4|webm|pdf|zip|wasm|riv|css|m?js)$/i;
const MAGIC = [['glTF', 0, 'model/gltf-binary'], ['\x89PNG', 0, 'image/png'], ['\xff\xd8\xff', 0, 'image/jpeg'], ['GIF8', 0, 'image/gif'], ['WEBP', 8, 'image/webp'], ['WAVE', 8, 'audio/wav'], ['OggS', 0, 'audio/ogg'], ['ftyp', 4, 'video/mp4'], ['wOFF', 0, 'font/woff'], ['wOF2', 0, 'font/woff2'], ['%PDF', 0, 'application/pdf'], ['PK\x03\x04', 0, 'application/zip'], ['\x00asm', 0, 'application/wasm'], ['\xabKTX', 0, 'image/ktx'], ['Kaydara FBX', 0, 'model/fbx']];
function fileType(url, mime, body) {
  const head = body.subarray(0, 16).toString('latin1');
  for (const [sig, at, type] of MAGIC) if (head.startsWith(sig, at)) return type;
  let ext = ''; try { ext = (FILE_EXT.exec(new URL(url).pathname) || [''])[0]; } catch {}
  const m = String(mime || '').toLowerCase(), start = body.subarray(0, 64).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^[\[{]/.test(start) && body.length < 20 * 1048576) {
    let j; try { j = JSON.parse(body.toString('utf8').replace(/^\uFEFF/, '')); } catch {}
    if (j !== undefined) return j && j.asset && j.asset.version && (j.meshes || j.nodes || j.scenes || j.buffers) ? 'model/gltf+json' : '';   // other JSON is data
  }
  if (/json|html/.test(m)) return '';
  if (ext) return m || 'application/octet-stream';
  return /^(image|audio|video|font|model)\/|^application\/(octet-stream|pdf|zip|wasm)$/.test(m) ? m : '';
}
const EXT = { 'text/css': 'css', 'text/javascript': 'js', 'application/javascript': 'js', 'application/x-javascript': 'js', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'font/woff': 'woff', 'font/woff2': 'woff2', 'font/ttf': 'ttf', 'font/otf': 'otf', 'application/json': 'json', 'application/manifest+json': 'json', 'text/html': 'html', 'model/gltf-binary': 'glb', 'model/gltf+json': 'gltf', 'image/ktx': 'ktx', 'application/pdf': 'pdf', 'application/zip': 'zip', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'application/wasm': 'wasm' };
const noHash = u => { try { const x = new URL(u); x.hash = ''; return x.href; } catch { return ''; } };
const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);

// One safe file or folder name from a piece of an address.
function part(s) {
  try { s = decodeURIComponent(s); } catch {}
  s = s.replace(/[^\p{L}\p{N} ._-]/gu, '_').replace(/^\.+/, '_').replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = '_' + s;
  return s.length > 60 ? s.slice(0, 40) + '~' + hash(s) + path.extname(s).slice(0, 10) : s;
}
// Where each address is saved inside the folder ('files/<host>/<path>'); never outside it, never two addresses in one place.
function namer() {
  const files = new Set(), dirs = new Set();
  return (url, mime) => {
    const u = new URL(url), segs = [part(u.host), ...u.pathname.split('/').map(part).filter(Boolean)];
    let name = segs.length > 1 ? segs.pop() : 'index';
    let ext = path.extname(name).slice(1).toLowerCase(); const want = EXT[String(mime || '').toLowerCase()];
    if (ext) name = name.slice(0, -(ext.length + 1));
    if (want && want !== ext && !(want === 'jpg' && ext === 'jpeg') && !(want === 'js' && ext === 'mjs')) { if (ext) name += '.' + ext; ext = want; }
    if (u.search) name += '~' + hash(u.search);
    let rel = ['files', ...segs, name + (ext ? '.' + ext : '')].join('/');
    const parents = r => r.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/').toLowerCase());
    if (files.has(rel.toLowerCase()) || dirs.has(rel.toLowerCase()) || parents(rel).some(d => files.has(d)) || rel.length > 180) rel = `files/_other/${hash(url)}${ext ? '.' + ext : ''}`;
    files.add(rel.toLowerCase()); parents(rel).forEach(d => dirs.add(d));
    return rel;
  };
}
const relative = (from, to) => path.posix.relative(path.posix.dirname(from), to).split('/').map(encodeURIComponent).join('/');
// An address found in a saved file: the local copy if there is one, else the full address on the website.
function link(ref, base, from, map) {
  const t = String(ref).trim(); if (!t || /^(#|data:|blob:|mailto:|tel:|javascript:|about:)/i.test(t)) return ref;
  let u; try { u = new URL(t, base); } catch { return ref; }
  if (!/^https?:$/.test(u.protocol)) return ref;
  const frag = u.hash; u.hash = '';
  const local = map.get(u.href);
  return (local ? relative(from, local) : u.href) + frag;
}
const rewriteCss = (css, base, from, map) => css
  .replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/gi, (m, a, b, c) => `url("${link(a ?? b ?? c, base, from, map).replace(/"/g, '%22')}")`)
  .replace(/@import\s+(?:"([^"]*)"|'([^']*)')/gi, (m, a, b) => `@import "${link(a ?? b, base, from, map).replace(/"/g, '%22')}"`);

const unent = s => s.replace(/&(amp|quot|#39|apos|lt|gt|#x27|#x2F);/gi, (m, n) => ({ amp: '&', quot: '"', '#39': "'", apos: "'", lt: '<', gt: '>', '#x27': "'", '#x2f': '/' })[n.toLowerCase()]);
const ent = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const TOKEN = /(<!--[\s\S]*?-->)|(<(script|style)\b(?:"[^"]*"|'[^']*'|[^'">])*>)([\s\S]*?)(<\/\3\s*>)|<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
const ATTR = /([^\s"'<>\/=]+)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
function rewriteHtml(html, pageUrl, from, map) {
  const baseTag = /<base\b[^>]*?\shref\s*=\s*["']?([^"'\s>]+)/i.exec(html);
  let base = pageUrl; if (baseTag) { try { base = new URL(unent(baseTag[1]), pageUrl).href; } catch {} }
  const tag = (name, attrs) => {
    const t = name.toLowerCase();
    if (t === 'base') return '';
    if (t === 'meta' && /http-equiv\s*=\s*["']?\s*(content-security-policy|refresh)/i.test(attrs)) return '';
    const out = attrs.replace(ATTR, (m, an, eq, a, b, c) => {
      const k = an.toLowerCase(), raw = a ?? b ?? c;
      if ((t === 'link' || t === 'script') && (k === 'integrity' || k === 'crossorigin' || k === 'nonce')) return '';
      if (raw === undefined) return m;
      const v = unent(raw), set = nv => `${an}="${ent(nv)}"`;
      if (k === 'style') return set(rewriteCss(v, base, from, map));
      if (k === 'srcset' || k === 'imagesrcset' || k === 'data-srcset') return set(v.split(/,(?=\s)|,(?=https?:|\/)/).map(p => { const [u, ...d] = p.trim().split(/\s+/); return [link(u, base, from, map), ...d].join(' '); }).join(', '));
      if (['src', 'href', 'poster', 'data-src', 'xlink:href', 'action'].includes(k)) return set(link(v, base, from, map));
      return m;
    });
    return `<${name}${out}>`;
  };
  return html.replace(TOKEN, (m, comment, open, rawName, inner, close, name, attrs) => {
    if (comment) return m;
    if (open) {
      const o = open.replace(/^<([\w:-]+)([\s\S]*)>$/, (x, n, a) => tag(n, a));
      return o + (rawName.toLowerCase() === 'style' ? rewriteCss(inner, base, from, map) : inner) + close;
    }
    return tag(name, attrs);
  });
}

// Runs in an isolated world of the page: the document as it now looks.
const SNAPSHOT = `(() => {
  const root = document.documentElement, copy = root.cloneNode(true);
  const live = root.querySelectorAll('style'), cloned = copy.querySelectorAll('style');
  const rules = s => { try { return [...s.cssRules].map(r => r.cssText).join('\\n'); } catch { return ''; } };
  live.forEach((s, i) => { if (s.sheet && !s.textContent.trim() && cloned[i]) cloned[i].textContent = rules(s.sheet); });   // styles added by script
  for (const s of document.adoptedStyleSheets || []) { const n = document.createElement('style'); n.textContent = rules(s); (copy.querySelector('head') || copy).append(n); }
  // v75: what is in the boxes and lists right now (never passwords or hidden fields)
  const boxes = root.querySelectorAll('input,textarea,select'), twins = copy.querySelectorAll('input,textarea,select');
  boxes.forEach((b, i) => {
    const t = twins[i]; if (!t) return;
    if (b.localName === 'textarea') t.textContent = b.value;
    else if (b.localName === 'select') [...t.options].forEach((o, n) => o.toggleAttribute('selected', !!(b.options[n] && b.options[n].selected)));
    else if (/^(checkbox|radio)$/.test(b.type)) t.toggleAttribute('checked', b.checked);
    else if (!/^(password|hidden|file|submit|button|reset|image)$/.test(b.type)) t.setAttribute('value', b.value);
  });
  copy.querySelectorAll('script,[data-sbplugin],link[rel=preload][as=script],link[rel=modulepreload]').forEach(n => n.remove());
  copy.querySelectorAll('input[type=password i],input[type=hidden i]').forEach(n => n.removeAttribute('value'));
  for (const n of [copy, ...copy.querySelectorAll('*')]) for (const a of [...n.attributes]) if (/^on/i.test(a.name)) n.removeAttribute(a.name);
  return '<!DOCTYPE html>\\n' + copy.outerHTML;
})()`;
const SCROLL = `(async () => {
  const wait = () => new Promise(r => setTimeout(r, 150));
  const boxes = [document.scrollingElement, ...[...document.querySelectorAll('*')].slice(0, 5000).filter(e => e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY)).slice(0, 3)];
  for (const b of boxes) { if (!b) continue; const was = b.scrollTop; for (let i = 0; i < 30 && b.scrollTop + b.clientHeight < b.scrollHeight - 2; i++) { b.scrollTop += Math.max(200, b.clientHeight); await wait(); } b.scrollTop = was; }
})()`;

// v79: what a screen is made of: the visible elements and the words on headings and buttons (digits dropped, so a clock or score is not a new screen).
const SIGNATURE = `(() => {
  const out = new Set(['@' + location.href]);
  for (const e of [...document.querySelectorAll('body *')].slice(0, 4000)) {
    if (e.checkVisibility && !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    out.add(e.localName + '#' + e.id + '.' + [...e.classList].slice(0, 2).join('.'));
    if (/^(h1|h2|h3|button)$/.test(e.localName)) out.add('=' + (e.textContent || '').replace(/\\d+/g, '').trim().slice(0, 40));
  }
  return [...out];
})()`;
const MAX_SCREENS = 30, MAX_SCREEN_BYTES = 100 * 1048576;
// How alike two signatures are (0 to 1). A different address is always a different screen.
function alike(a, b) {
  const url = s => [...s].filter(x => x[0] === '@').join();
  if (url(a) !== url(b)) return 0;
  let both = 0; for (const x of a) if (b.has(x)) both++;
  return both / (a.size + b.size - both || 1);
}
const childFrames = wc => { try { return wc.mainFrame.framesInSubtree.filter(f => f !== wc.mainFrame && /^https?:/.test(f.url)).slice(0, 8); } catch { return []; } };
// A frame that does not answer is left out rather than waited for.
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms).unref?.())]);
async function signature(wc) {
  const all = new Set(await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: SIGNATURE }]));
  for (const f of childFrames(wc)) for (const x of await within(f.executeJavaScript(SIGNATURE), 1500).catch(() => [])) all.add((x[0] === '@' ? '@' : '') + 'frame ' + x);
  return all;
}
// Keeps a copy of each screen that is unlike every one kept so far.
function screenKeeper(wc) {
  const kept = [], marks = []; let bytes = 0, before = null, timer = null, busy = Promise.resolve(), on = true;
  async function look(settled) {
    if (wc.isDestroyed() || kept.length >= MAX_SCREENS || bytes >= MAX_SCREEN_BYTES) return;
    const now = await signature(wc), still = settled || (before && alike(before, now) > 0.95);
    before = now;
    if (!still || marks.some(m => alike(m, now) > 0.85)) return;
    const shot = await snapshot(wc), frames = [];
    for (const f of childFrames(wc)) { const html = await within(f.executeJavaScript(SNAPSHOT), 3000).catch(() => ''); if (html) frames.push({ url: noHash(f.url), html }); }
    marks.push(now); kept.push({ ...shot, frames }); bytes += shot.html.length + frames.reduce((n, f) => n + f.html.length, 0);
  }
  const look1 = settled => (busy = busy.then(() => look(settled)).catch(() => {}));
  const tick = () => { timer = setTimeout(async () => { await look1(false); if (on) tick(); }, 1000); timer.unref?.(); };
  return { kept, now: () => look1(true), watch: tick, stop: async () => { on = false; clearTimeout(timer); await busy; } };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const snapshot = async wc => ({ url: noHash(wc.getURL()), html: await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: SNAPSHOT }]) });
// v75: the files the page on screen already holds (pictures that came in after a click, say), read before the reload throws them away.
async function held(dbg, limits) {
  const out = new Map(); let bytes = 0;
  try {
    await dbg.sendCommand('Page.enable');
    const { frameTree } = await dbg.sendCommand('Page.getResourceTree');
    for (const r of frameTree.resources) {
      if (!/^https?:/.test(r.url) || !['Image', 'Stylesheet', 'Script', 'Font'].includes(r.type) || out.size >= MAX_FILES) continue;
      const c = await dbg.sendCommand('Page.getResourceContent', { frameId: frameTree.frame.id, url: r.url }).catch(() => null); if (!c) continue;
      const body = Buffer.from(c.content, c.base64Encoded ? 'base64' : 'utf8');
      if (!body.length || body.length > limits.file || bytes + body.length > limits.saveTotal) continue;
      bytes += body.length; out.set(noHash(r.url), { body, mime: r.mimeType, type: r.type });
    }
    await dbg.sendCommand('Page.disable');
  } catch { /* the reload capture still works */ }
  return out;
}
// Reload the page with the cache off and keep what arrives, until finish() or cancel(). With `live` the user goes on using the page in between, and
// clicked.html is taken at finish(); without it, clicked.html is the page as it was before the reload.
// finish() returns { got: Map(url -> {body, mime, type}), alias, pageUrl, shown, clicked: {url, html}, cut, over, skipped }.
async function start(wc, limits = Limits.get({}), { live: watching = false, beforeLoad = null } = {}) {
  const dbg = wc.debugger, owned = !dbg.isAttached(); if (owned) dbg.attach('1.3');
  const got = new Map(), alias = new Map(), live = new Map(), pending = new Map(), reads = [];   // pending: id -> bytes so far
  let bytes = 0, cut = false, over = 0, last = Date.now(), firstDoc = '', mainFrame = '';
  // v80: every file the page asked for, so that one that did not arrive is fetched again or named
  const wanted = new Map(), again = [], missed = [];
  const want = (url, type) => { if (/^https?:/.test(url) && !wanted.has(url)) wanted.set(url, { type, why: 'its contents could not be read' }); };
  const why = (url, text) => { const w = wanted.get(url); if (w) w.why = text; };
  const onMessage = (_e, method, p, sid) => {   // sid (v78): from a web worker
    if (!method.startsWith('Network.')) return;
    last = Date.now();
    if (method === 'Network.requestWillBeSent') {
      if (p.redirectResponse) alias.set(noHash(p.redirectResponse.url), noHash(p.request.url));
      if (p.request.method === 'GET') want(noHash(p.request.url), p.type);
      // a file can also be the reply to a POST made by the page's code
      if (p.request.method === 'GET' || p.type === 'Fetch' || p.type === 'XHR') { live.set(p.requestId, { url: noHash(p.request.url), method: p.request.method, type: p.type, frame: p.frameId }); pending.set(p.requestId, 0); }
    } else if (method === 'Network.responseReceived') {
      const e = live.get(p.requestId); if (e) { e.type = p.type; e.status = p.response.status; e.mime = p.response.mimeType; }
      else if (sid) want(noHash(p.response.url), 'Script');   // a worklet reports the answer but not the request, and its contents cannot be read
      if (p.response.status >= 300) why(noHash(p.response.url), 'the server answered ' + p.response.status);
      // v79: audio and video arrive in pieces; the whole file is asked for separately
      if (e && e.status === 206 && e.method === 'GET' && /^https?:/.test(e.url) && !asked.has(e.url)) { asked.add(e.url); reads.push(whole(e.url, p.type)); }
    } else if (method === 'Network.dataReceived') { if (pending.has(p.requestId)) pending.set(p.requestId, pending.get(p.requestId) + (p.dataLength || 0)); }
    else if (method === 'Network.loadingFailed') { pending.delete(p.requestId); const e = live.get(p.requestId); if (e) why(e.url, 'the request failed (' + (p.errorText || 'cancelled') + ')'); }
    else if (method === 'Network.loadingFinished') {
      const e = live.get(p.requestId), size = Math.max(pending.get(p.requestId) || 0, p.encodedDataLength || 0); pending.delete(p.requestId);
      const fetched = !!e && (e.type === 'Fetch' || e.type === 'XHR');
      if (!e || !/^https?:/.test(e.url) || !(KEEP.has(e.type) || fetched) || (e.method === 'GET' && got.has(e.url))) return;
      if (e.status !== 200) return;
      // a data reply is never counted as "too large": only things that would have been saved
      const keep = !fetched || !/json|html|xml|text\/plain|event-stream/i.test(e.mime || '') || FILE_EXT.test(e.url.split('?')[0]);
      if (size > limits.file) { if (keep) { over++; why(e.url, 'over the file size limit'); } return; }
      reads.push(dbg.sendCommand('Network.getResponseBody', { requestId: p.requestId }, sid || undefined).then(r => {
        const body = Buffer.from(r.body, r.base64Encoded ? 'base64' : 'utf8');
        const mime = fetched ? fileType(e.url, e.mime, body) : e.mime;
        if (fetched && !mime) return;
        if (body.length > limits.file) { over++; return; }
        if (got.size >= MAX_FILES || bytes + body.length > limits.saveTotal) { cut = true; return; }
        const key = e.method === 'GET' ? e.url : e.url + '#post' + p.requestId;
        bytes += body.length; got.set(key, { body, mime, type: e.type }); if (e.type === 'Document' && e.frame === mainFrame && !firstDoc) firstDoc = e.url;
      }, () => { if (size > limits.file / 2) { over++; why(e.url, 'over the file size limit'); } }));
    }
  };
  const asked = new Set(), session = wc.session;
  // The whole of a file the page only asked for in pieces, with the tab's own cookies.
  async function whole(url, type) {
    try {
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 60000); timer.unref?.();
      try {
        const res = await session.fetch(url, { credentials: 'include', signal: stop.signal });
        if (res.status !== 200) { why(url, 'the server answered ' + res.status); return; }
        const chunks = []; let size = 0;
        for await (const c of res.body) { size += c.length; if (size > limits.file) { over++; why(url, 'over the file size limit'); stop.abort(); return; } chunks.push(c); }
        if (got.has(url)) return;
        if (got.size >= MAX_FILES || bytes + size > limits.saveTotal) { cut = true; return; }
        bytes += size; got.set(url, { body: Buffer.concat(chunks), mime: String(res.headers.get('content-type') || '').split(';')[0], type: type || 'Media' });
      } finally { clearTimeout(timer); }
    } catch (e) { why(url, 'it could not be downloaded again (' + e.message + ')'); }
  }
  // v80: what was asked for and is not here is downloaded again (files only: a data request is never repeated), and the rest is named.
  async function recover(had) {
    const here = url => got.has(url) || had.has(url) || alias.has(url);
    const file = (url, w) => FILE_EXT.test(url.split('?')[0]) || /^(Script|Stylesheet|Image|Font|Media|Other|Manifest)$/.test(w.type);
    const todo = [...wanted].filter(([url, w]) => !here(url) && file(url, w) && !/answered|over the/.test(w.why) && !asked.has(url));
    for (let i = 0; i < todo.length; i += 6) await Promise.all(todo.slice(i, i + 6).map(async ([url, w]) => { await whole(url, w.type); if (got.has(url)) again.push(url); }));
    for (const [url, w] of wanted) {
      // data replies are left out on purpose, and a 204 has nothing in it
      if (here(url) || (!file(url, w) && w.type !== 'Document') || /answered 204/.test(w.why)) continue;
      missed.push({ url: url.split('?')[0], why: w.why });
    }
  }
  dbg.on('message', onMessage);
  let closed = false, leave = null;
  const screens = screenKeeper(wc);
  const cancel = async () => {
    if (closed) return; closed = true;
    await screens.stop();
    dbg.removeListener('message', onMessage);
    if (leave) leave();
    if (wc.isDestroyed() || !dbg.isAttached()) return;
    await dbg.sendCommand('Network.setCacheDisabled', { cacheDisabled: false }).catch(() => {});
    await dbg.sendCommand('Network.setBypassServiceWorker', { bypass: false }).catch(() => {});
    await dbg.sendCommand('Network.disable').catch(() => {});
    if (owned) dbg.detach();
  };
  // Wait until it goes quiet; a large download that is still arriving is waited for (up to 3 minutes).
  const quiet = async () => {
    for (const t0 = Date.now(); ; await sleep(200)) {
      const idle = Date.now() - last, age = Date.now() - t0, big = [...pending.values()].some(n => n > 1048576);
      if ((!pending.size && idle >= 800) || (pending.size && idle >= (big ? 15000 : 3000)) || age > (big ? 180000 : 15000)) break;
    }
    await Promise.all(reads);
  };
  try {
    const before = watching ? null : await snapshot(wc).catch(() => null);
    const had = await held(dbg, limits);
    if (beforeLoad) await beforeLoad({ maxTotalBufferSize: limits.saveTotal, maxResourceBufferSize: limits.file + 1048576 });   // v77: the traffic recorder starts here
    mainFrame = (await dbg.sendCommand('Page.getFrameTree')).frameTree.frame.id;
    if (!beforeLoad) await dbg.sendCommand('Network.enable', { maxTotalBufferSize: limits.saveTotal, maxResourceBufferSize: limits.file + 1048576 });   // else the recorder has enabled it, with these sizes
    await dbg.sendCommand('Network.setCacheDisabled', { cacheDisabled: true });
    await dbg.sendCommand('Network.setBypassServiceWorker', { bypass: true });
    leave = await tap.join(dbg, async send => {   // v78: web workers
      if (!beforeLoad) await send('Network.enable', { maxTotalBufferSize: limits.saveTotal, maxResourceBufferSize: limits.file + 1048576 });
      await send('Network.setCacheDisabled', { cacheDisabled: true });
    });
    await new Promise((done, fail) => {
      const end = () => { clearTimeout(timer); wc.removeListener('did-finish-load', end); wc.removeListener('did-fail-load', bad); done(); };
      const bad = (_e, code, desc, _u, main) => { if (main && code !== -3) { end(); fail(new Error('The page could not be loaded: ' + desc)); } };
      const timer = setTimeout(end, 30000);
      wc.on('did-finish-load', end); wc.on('did-fail-load', bad);
      const url = wc.getURL(); if (url.includes('#')) wc.reload(); else wc.loadURL(url).catch(() => {});   // a plain GET: a form is never sent again
    });
    await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: SCROLL }]).catch(() => {});
    await quiet();
    const shown = await snapshot(wc);
    if (watching) { await screens.now(); screens.watch(); }
    const result = clicked => {
      for (const [url, f] of had) if (!got.has(url) && !alias.has(url) && got.size < MAX_FILES && bytes + f.body.length <= limits.saveTotal) { got.set(url, f); bytes += f.body.length; }
      for (const n of pending.values()) if (n > 1048576) skipped++;
      return { got, alias, firstDoc, pageUrl: shown.url, shown: shown.html, clicked, screens: screens.kept, cut, over, missed, again: again.map(u => u.split('?')[0]) };
    };
    return {
      cancel,
      progress: () => ({ files: got.size, bytes, screens: screens.kept.length }),
      async finish(beforeClose) {   // v77: called while still attached, once quiet (stops the traffic recording)
        try {
          if (watching) { await screens.stop(); await quiet(); await screens.now(); }
          const clicked = watching ? await snapshot(wc) : before;
          await recover(had);
          if (beforeClose) await beforeClose();
          return result(clicked);
        } finally { await cancel(); }
      },
      // v79: the tab was closed. What had arrived, and the last screen kept, are still here.
      async salvage() {
        try { await screens.stop(); await within(Promise.all(reads), 10000).catch(() => {}); await within(recover(had), 30000).catch(() => {}); return result(screens.kept[screens.kept.length - 1] || shown); }
        finally { await cancel().catch(() => {}); }
      },
    };
  } catch (e) { await cancel(); throw e; }
}
const capture = async (wc, limits, how) => (await start(wc, limits, how)).finish();

// Writes what finish() returned into `dir`, which must not exist yet.
function write(dir, { got, alias, firstDoc, pageUrl, shown, clicked, screens = [] }) {
  const docUrl = got.has(pageUrl) && got.get(pageUrl).type === 'Document' ? pageUrl : firstDoc;
  const name = namer(), map = new Map();
  for (const [url, f] of got) if (url !== docUrl) map.set(url, name(url.replace(/#post.*$/, '?' + url.split('#post')[1]).replace(/\?undefined$/, ''), f.mime));
  const follow = u => { for (let i = 0; i < 5 && alias.has(u); i++) u = alias.get(u); return u; };
  for (const from of alias.keys()) { const to = map.get(follow(from)); if (to) { if (got.has(from) && got.has(follow(from))) got.delete(from); map.set(from, to); } }
  map.set(pageUrl, 'refreshed.html'); if (docUrl) map.set(docUrl, 'refreshed.html');
  if (clicked && !map.has(clicked.url)) map.set(clicked.url, 'clicked.html');
  fs.mkdirSync(dir);
  let files = 0, bytes = 0;
  const put = (rel, data) => { const file = path.join(dir, ...rel.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data, { flag: 'wx' }); files++; bytes += Buffer.byteLength(data); };
  const done = new Set();
  for (const [url, f] of got) {
    const rel = map.get(url); if (url === docUrl || !rel || !rel.startsWith('files/') || done.has(rel)) continue;
    done.add(rel);
    put(rel, /^text\/css/i.test(f.mime) ? rewriteCss(f.body.toString('utf8'), url, rel, map) : f.type === 'Document' && /html/i.test(f.mime) ? rewriteHtml(f.body.toString('utf8'), url, rel, map) : f.body);
  }
  put('refreshed.html', rewriteHtml(shown, pageUrl, 'refreshed.html', map));
  if (clicked) put('clicked.html', rewriteHtml(clicked.html, clicked.url, 'clicked.html', map));
  screens.forEach((s, i) => {
    const n = 'screens/' + String(i + 1).padStart(2, '0');
    put(n + '.html', rewriteHtml(s.html, s.url, n + '.html', map));
    (s.frames || []).forEach((x, k) => put(`${n}-frame${k + 1}.html`, rewriteHtml(x.html, x.url, `${n}-frame${k + 1}.html`, map)));
  });
  if (docUrl) {
    put('original.html', rewriteHtml(got.get(docUrl).body.toString('utf8'), docUrl, 'original.html', map));
    // where each of the website's own addresses was saved, for serving original.html (src/localsite.js)
    const at = u => u.pathname + u.search, home = new URL(docUrl), own = {};
    for (const [url, rel] of map) { if (!rel.startsWith('files/')) continue; const u = new URL(url.replace(/#.*$/, '')); if (u.origin === home.origin) own[at(u)] = rel; }
    fs.writeFileSync(path.join(dir, 'site.json'), JSON.stringify({ v: 1, page: at(home), files: own }), { flag: 'wx' });
  }
  const models = copyModels(got, put);
  return { files, bytes, models, screens: screens.length };
}
// v74: 3D models are also put together in models/, easy to find and drag elsewhere. A .gltf comes with the files it names.
function copyModels(got, put) {
  const used = new Set(); let count = 0;
  const free = (stem, ext) => { let s = stem, i = 1; while (used.has((s + ext).toLowerCase())) s = `${stem} (${i++})`; used.add((s + ext).toLowerCase()); return s + ext; };
  for (const [key, f] of got) {
    const url = key.replace(/#post.*$/, ''), isGltf = f.mime === 'model/gltf+json';
    if (f.type === 'Document' || !(isGltf || f.mime === 'model/gltf-binary' || /\.(glb|gltf|fbx|usdz|stl|obj)$/i.test(url.split('?')[0]))) continue;
    let last = 'model'; try { last = new URL(url).pathname.split('/').filter(Boolean).pop() || 'model'; } catch {}
    const ext = f.mime === 'model/gltf-binary' ? '.glb' : isGltf ? '.gltf' : path.extname(last).toLowerCase();
    const stem = part(path.basename(last, path.extname(last))) || 'model';
    count++;
    if (!isGltf) { put('models/' + free(stem, ext), f.body); continue; }
    const folder = free(stem, ''); put(`models/${folder}/${stem}.gltf`, f.body);
    let j = {}; try { j = JSON.parse(f.body.toString('utf8').replace(/^\uFEFF/, '')); } catch {}
    const done = new Set([(stem + '.gltf').toLowerCase()]);
    for (const x of [...(j.buffers || []), ...(j.images || [])]) {
      const uri = x && typeof x.uri === 'string' ? x.uri : ''; let plain = uri; try { plain = decodeURIComponent(uri); } catch {}
      if (!uri || /^([a-z]+:|\/)/i.test(uri) || /(^|[\/\\])\.\.([\/\\]|$)/.test(plain)) continue;   // nothing that climbs out of the model's folder
      let at; try { at = new URL(uri, url).href; } catch { continue; }
      const dep = got.get(at), segs = uri.split('?')[0].split('/').filter(s => s && s !== '.').map(part), rel = segs.join('/');
      if (!dep || !rel || segs.some(s => !s) || done.has(rel.toLowerCase())) continue;
      done.add(rel.toLowerCase()); try { put(`models/${folder}/${rel}`, dep.body); } catch {}
    }
  }
  return count;
}
module.exports = { capture, start, write, alike, rewriteHtml, rewriteCss, namer, part, fileType, MAX_FILES, SNAPSHOT };
