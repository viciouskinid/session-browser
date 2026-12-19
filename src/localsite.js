'use strict';
// v66+: "Open in a new tab" for a downloaded HTML file. The folder is served read-only on the loopback address under a long random path, so the page is
// an ordinary web page of its own origin (its relative pictures, styles and scripts work) and never gets file:// access to the computer.
// Only files inside the folder that was opened in the explorer are served (src/explorer.js checks the real path, links followed); a request with the
// wrong Host header (DNS rebinding) or the wrong token gets a 404; only GET and HEAD are answered.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const Explorer = require('./explorer');
const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', bmp: 'image/bmp', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', xml: 'application/xml; charset=utf-8', pdf: 'application/pdf', wasm: 'application/wasm', map: 'application/json; charset=utf-8' };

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
      const x = path.extname(file).slice(1).toLowerCase();
      res.writeHead(200, { 'Content-Type': TYPES[x] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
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
  const stop = () => { if (server) { try { server.close(); } catch {} server = null; port = 0; } roots.clear(); };
  return { urlFor, stop, _roots: roots };
}
module.exports = { create };
