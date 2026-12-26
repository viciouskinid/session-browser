'use strict';
// v66+: "Open in a new tab" for a downloaded HTML file. The folder is served read-only on the loopback address under a long random path, so the page is
// an ordinary web page of its own origin (its relative pictures, styles and scripts work) and never gets file:// access to the computer.
// Only files inside the folder that was opened in the explorer are served (src/explorer.js checks the real path, links followed); a request with the
// wrong Host header (DNS rebinding) or the wrong token gets a 404; only GET and HEAD are answered.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const Explorer = require('./explorer');
const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', bmp: 'image/bmp', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', xml: 'application/xml; charset=utf-8', pdf: 'application/pdf', wasm: 'application/wasm', map: 'application/json; charset=utf-8', glb: 'model/gltf-binary', gltf: 'model/gltf+json' };

function send(req, res, file) {
  const x = path.extname(file).slice(1).toLowerCase();
  res.writeHead(200, { 'Content-Type': TYPES[x] || 'application/octet-stream', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
function create() {
  const roots = new Map();   // token -> real folder
  let server = null, port = 0;
  const handler = (req, res) => {
    const fail = (code) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(code === 404 ? 'Not found' : 'Not allowed'); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405);
    if (req.headers.host !== `127.0.0.1:${port}`) return fail(404);
    let segs; try { segs = new URL(req.url, 'http://127.0.0.1').pathname.split('/').slice(1).map(decodeURIComponent); } catch { return fail(404); }
    const root = roots.get(segs[0]); if (!root) return fail(404);
    let rel = segs.slice(1).filter((s, i, a) => !(s === '' && i === a.length - 1)).join('/');   // "sub/" means the folder sub
    try {
      let file = Explorer.resolveIn(root, rel);
      let st = fs.statSync(file);
      if (st.isDirectory()) { file = Explorer.resolveIn(root, rel ? rel + '/index.html' : 'index.html'); st = fs.statSync(file); }
      if (!st.isFile()) return fail(404);
      send(req, res, file);
    } catch { fail(404); }
  };
  async function start() {
    if (server) return;
    await new Promise((ok, bad) => { server = http.createServer(handler); server.once('error', bad); server.listen(0, '127.0.0.1', () => { port = server.address().port; ok(); }); });
    server.unref();
  }
  // The address of a file inside a folder; the folder gets one token for as long as the app runs.
  async function urlFor(rootReal, rel) {
    await start();
    let token = [...roots].find(([, v]) => v === rootReal);
    token = token ? token[0] : (() => { const t = crypto.randomBytes(16).toString('hex'); roots.set(t, rootReal); return t; })();
    Explorer.resolveIn(rootReal, rel);   // must exist and be inside
    return `http://127.0.0.1:${port}/${token}/` + String(rel).split('/').map(encodeURIComponent).join('/');
  }
  // v75: a saved website (a folder with site.json) is served on a port of its own, its page at the address it had, so that its scripts find their
  // files. Only the tab that was opened through the one-time address gets the cookie; anything else is refused.
  const sites = new Map();   // real folder -> { server, port, token }
  async function siteUrl(rootReal) {
    let site = sites.get(rootReal);
    if (!site) {
      const read = () => JSON.parse(fs.readFileSync(Explorer.resolveIn(rootReal, 'site.json'), 'utf8'));
      read();   // fails here if it is not a saved site
      site = { token: crypto.randomBytes(16).toString('hex'), port: 0 };
      site.server = http.createServer((req, res) => serveSite(site, rootReal, read, req, res));
      await new Promise((ok, bad) => { site.server.once('error', bad); site.server.listen(0, '127.0.0.1', () => { site.port = site.server.address().port; ok(); }); });
      site.server.unref(); sites.set(rootReal, site);
    }
    return `http://127.0.0.1:${site.port}/__open/${site.token}`;
  }
  function serveSite(site, root, read, req, res) {
    const fail = code => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(code === 404 ? 'Not found' : 'Not allowed'); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405);
    if (req.headers.host !== `127.0.0.1:${site.port}`) return fail(404);
    try {
      const info = read(), url = new URL(req.url, 'http://127.0.0.1'), name = 'sb' + site.port;
      const page = typeof info.page === 'string' && info.page.startsWith('/') && !info.page.startsWith('//') ? info.page : '/';
      if (url.pathname === '/__open/' + site.token) { res.writeHead(302, { Location: page, 'Set-Cookie': `${name}=${site.token}; HttpOnly; SameSite=Lax; Path=/`, 'Cache-Control': 'no-store' }); return res.end(); }
      if (!String(req.headers.cookie || '').split(/;\s*/).includes(`${name}=${site.token}`)) return fail(404);
      const file = rel => { try { const f = Explorer.resolveIn(root, rel); return fs.statSync(f).isFile() ? f : null; } catch { return null; } };
      const plain = decodeURIComponent(url.pathname).slice(1), inFiles = plain.indexOf('files/'), own = info.files || {};
      const found = (url.pathname + url.search === page ? file('original.html') : null)
        || (inFiles >= 0 ? file(plain.slice(inFiles)) : null)
        || (plain && plain !== 'site.json' ? file(plain) : null)
        || [own[url.pathname + url.search], own[url.pathname]].map(r => typeof r === 'string' && r.startsWith('files/') ? file(r) : null).find(Boolean);
      if (!found) return fail(404);
      send(req, res, found);
    } catch { fail(404); }
  }
  const stop = () => { if (server) { try { server.close(); } catch {} server = null; port = 0; } roots.clear(); for (const s of sites.values()) { try { s.server.close(); } catch {} } sites.clear(); };
  return { urlFor, siteUrl, stop, _roots: roots };
}
module.exports = { create };
