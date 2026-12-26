// Real Electron (v70): "Record and reload" catches the page and its first requests, past the cache and a service worker.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let hits = 0;
  const srv = http.createServer((q, r) => {
    if (q.url === '/sw.js') { r.setHeader('content-type', 'text/javascript'); return r.end("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(clients.claim()));self.addEventListener('fetch',e=>{if(e.request.url.includes('/api/'))e.respondWith(new Response('{\"from\":\"worker\"}',{headers:{'content-type':'application/json'}}))})"); }
    if (q.url === '/api/cached') { hits++; r.setHeader('cache-control', 'max-age=3600'); r.setHeader('content-type', 'application/json'); return r.end('{"from":"server"}'); }
    r.setHeader('content-type', 'text/html'); r.end(`<html><head><script>fetch('/api/cached')</script></head><body><h1>PRIVATE heading</h1><script type="application/json" id="boot">{"type":"boot","title":"PRIVATE built in"}</script></body></html>`);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb70-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const uq = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/')}, { fresh: true })`); await sleep(2500);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  const page = s => ev(`global.__sb.views.get(${JSON.stringify(sid)}).webContents.executeJavaScript(${JSON.stringify(s)})`);
  await page("navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready).then(()=>1)"); await sleep(1500);
  ok('set-up: the service worker answers in place of the server', /worker/.test(await page("fetch('/api/cached').then(r=>r.text())")));
  await uq("sb.invoke('side:toggle','traffic')"); await sleep(1500);
  const before = hits;
  await pq("document.getElementById('trreload').click()"); await sleep(3000);
  const rows = await pq("[...document.querySelectorAll('.trrow')].map(r=>r.querySelector('.u').textContent)");
  ok('the page and its first request are listed', rows.includes('/') && rows.includes('/api/cached'), rows);
  ok('the request reached the server, not the cache or the worker', hits === before + 1, hits - before);
  ok('the reload button hides while recording', await pq("document.getElementById('trreload').hidden"));
  const list = await pq("sb.invoke('tr:list','').then(r=>r.value.rows)");
  const doc = await pq(`sb.invoke('tr:detail', ${list.find(r => r.type === 'Document').n}).then(r=>r.value.body)`);
  ok('the page HTML is shown in the app', /PRIVATE heading/.test(doc));
  const text = await pq("sb.invoke('tr:export').then(r=>r.value)");
  ok('the export has the built-in data, without the page text', text.includes('script #boot') && text.includes('"type": "boot"') && !text.includes('PRIVATE'));
  await pq("document.getElementById('trrec').click()"); await sleep(800);
  await page('location.reload()').catch(()=>{}); await sleep(2000);
  ok('after Stop and an ordinary reload the service worker is used again', /worker/.test(await page("fetch('/api/cached').then(r=>r.text())")));
  await app.close(); srv.closeAllConnections(); srv.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
