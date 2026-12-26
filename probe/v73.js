// Real Electron (v73): Save this site's files, then browse and open the copy.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAIAAAAC64paAAAAGklEQVR42mP8z0A+YGRgYBjVPKp5VPPAagYA5/kBKdG3n1cAAAAASUVORK5CYII=', 'base64');
(async () => {
  const hits = [];
  const cdn = http.createServer((q, r) => { if (q.url.startsWith('/lib.css')) { r.setHeader('access-control-allow-origin', '*'); r.setHeader('content-type', 'text/css'); return r.end('h1{color:rgb(10,20,30)} .bg{background-image:url(img/dot.png);width:20px;height:20px}'); } r.setHeader('access-control-allow-origin', '*'); r.setHeader('content-type', 'image/png'); r.end(PNG); });
  await new Promise(r => cdn.listen(0, '127.0.0.1', r));
  const srv = http.createServer((q, r) => {
    hits.push(q.method + ' ' + q.url);
    if (q.url === '/api/me') { r.setHeader('content-type', 'application/json'); return r.end('{"name":"Fetched Name","token":"APITOKEN"}'); }
    if (q.url === '/static/app.js') { r.setHeader('content-type', 'application/javascript'); return r.end("fetch('/api/me').then(r=>r.json()).then(d=>{document.getElementById('who').textContent=d.name; const s=document.createElement('style'); document.head.append(s); s.sheet.insertRule('#who{font-weight:900}'); if(location.pathname!=='/app/page') document.body.innerHTML='ROUTER 404'});"); }
    if (q.url.startsWith('/img/')) { if (q.url === '/img/old.png') { r.writeHead(302, { location: '/img/new.png' }); return r.end(); } r.setHeader('content-type', 'image/png'); return r.end(PNG); }
    r.setHeader('content-type', 'text/html'); r.setHeader('content-security-policy', "script-src 'self'");
    r.end(`<!doctype html><html><head><title>t</title><link rel="stylesheet" href="http://127.0.0.1:${cdn.address().port}/lib.css?v=3" crossorigin="anonymous"></head><body><h1>Hello</h1><p id="who">...</p><div class="bg"></div>
<img id="a" src="/img/old.png"><img id="b" src="../img/b" srcset="/img/b 1x, /img/b2.png 2x"><a href="/other" onclick="x()">other</a><input type="password" value="PASSWORDVALUE"><input type="hidden" name="csrf" value="CSRFVALUE">
<div style="height:3000px"></div><img id="lazy" loading="lazy" src="/img/lazy.png" width="20" height="20"><script src="/static/app.js"></script></body></html>`);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb73-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const shot = n => { try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); require('child_process').execSync(`import -window root /tmp/claude-0/shots/${n}.png`); } catch {} };
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/app/page')}, { fresh: true })`); await sleep(2500);
  const clicked = await app.evaluate(async ({ Menu }, ch) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript(`sb.invoke('${ch}',{x:0,y:0})`); Menu.buildFromTemplate = real; const it = got.find(x => x.label === "Save this site's files"); if (it) it.click(); return !!it && it.enabled !== false; }, 'menu:open');
  ok('the main menu offers Save this site\'s files', clicked);
  await sleep(9000);
  const dir = await ev('global.__sb.downloads.dir');
  const rec = await ev(`[...global.__sb.downloads.items.values()].find(x=>x.name.startsWith('site 127.0.0.1'))`);
  ok('a folder is made and listed in Downloads', !!rec && rec.isDir, rec && [rec.name, rec.total]);
  shot('v73-saved');
  if (!rec) { console.log(await pq('document.body.innerText')); throw new Error('nothing saved'); }
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.relative(rec.path, path.join(d, e.name))]);
  const files = walk(rec.path); console.log(files);
  const has = re => files.some(f => re.test(f));
  ok('page, scripts, styles and pictures, including another host, a redirect and a lazy one', ['^refreshed.html$', '^original.html$', 'static/app.js$', 'lib~\\w+\\.css$', 'img/dot.png$', 'img/new.png$', 'img/lazy.png$', 'img/b.png$'].every(r => has(new RegExp(r))));
  const index = fs.readFileSync(path.join(rec.path, 'refreshed.html'), 'utf8'), orig = fs.readFileSync(path.join(rec.path, 'original.html'), 'utf8');
  ok('index.html is the page as shown, without scripts, handlers, passwords or hidden values', index.includes('Fetched Name') && index.includes('font-weight') && !/<script|onclick|PASSWORDVALUE|CSRFVALUE/.test(index));
  ok('original.html is what the server sent', orig.includes('<script src="files/') && orig.includes('...</p>'));
  ok('the data reply is not saved as a file', !has(/api/) && !files.some(f => fs.readFileSync(path.join(rec.path, f)).includes('APITOKEN')));
  ok('links: saved files local, other pages still point to the website', index.includes(`href="${origin}/other"`) && /src="files\/[^"]+\/img\/new\.png"/.test(index) && !index.includes('crossorigin'));
  // open the copy from the explorer, as the user would
  await pq("showTab('downloads')"); await ev(`global.__sb.panelWc().send('dl-explore', ${JSON.stringify(rec.id)})`); await sleep(900);
  srv.closeAllConnections(); srv.close(); cdn.closeAllConnections(); cdn.close();   // the website is now unreachable
  const r = await pq("sb.invoke('ex:openhtml','refreshed.html')"); await sleep(3000);
  const copy = await app.evaluate(async ({ webContents }) => { const w = webContents.getAllWebContents().find(x => /refreshed\.html$/.test(x.getURL()) && x.getURL().startsWith('http://127.0.0.1')); return w ? w.executeJavaScript("new Promise(r=>{document.getElementById('lazy').scrollIntoView(); setTimeout(r,1200)}).then(()=>({h: getComputedStyle(document.querySelector('h1')).color, who: document.getElementById('who').textContent, imgs: ['a','b','lazy'].map(i=>{const e=document.getElementById(i); e.scrollIntoView(); return e.naturalWidth}), bg: getComputedStyle(document.querySelector('.bg')).backgroundImage}))") : null; });
  ok('the copy opens with the website off: styles, pictures and the text that was showing', r.ok && copy && copy.h === 'rgb(10, 20, 30)' && copy.who === 'Fetched Name' && copy.imgs.every(n => n === 20) && copy.bg.includes('files/'), copy || r);
  shot('v73-copy');
  await app.close(); fs.rmSync(rec.path, { recursive: true, force: true }); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
