// Real Electron (v75): zip replaces the folder, Delete, clicked/refreshed, capture while using the page, and serving the copy as its own site.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAIAAAAC64paAAAAGklEQVR42mP8z0A+YGRgYBjVPKp5VPPAagYA5/kBKdG3n1cAAAAASUVORK5CYII=', 'base64');
(async () => {
  const srv = http.createServer((q, r) => {
    const send = (t, b) => { r.setHeader('content-type', t); r.end(b); };
    if (q.url === '/static/app.js') return send('application/javascript', `
      document.getElementById('ran').textContent = 'app ran at ' + location.pathname;
      document.getElementById('open').onclick = () => { document.getElementById('box').textContent = 'PANEL OPENED BY CLICK';
        const s = document.createElement('script'); s.src = '/static/late.js'; document.body.append(s); fetch('/model').then(r => r.arrayBuffer()); };`);
    if (q.url === '/static/late.js') return send('application/javascript', "document.getElementById('late').textContent='late script ran'");
    if (q.url === '/model') return send('application/octet-stream', Buffer.concat([Buffer.from('glTF'), Buffer.alloc(500, 1)]));
    if (q.url === '/pic.png') return send('image/png', PNG);
    send('text/html', `<!doctype html><title>t</title><body><p id="ran">-</p><button id="open">Open</button><div id="box">closed</div><p id="late">-</p><input id="name" value=""><input type="password" id="pw"><img src="/pic.png"><script src="/static/app.js"></script>`);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb75-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const shot = n => { try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); require('child_process').execSync(`import -window root /tmp/claude-0/shots/${n}.png`); } catch {} };
  const menu = label => app.evaluate(async ({ Menu }, l) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript("sb.invoke('menu:open',{x:0,y:0})"); Menu.buildFromTemplate = real; const it = got.find(x => x.label === l); if (it) it.click(); return !!it; }, label);
  const exMenu = (rel, sel, label) => app.evaluate(async ({ Menu }, a) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.panelWc().executeJavaScript(`sb.invoke('ex:menu', ${JSON.stringify(a.rel)}, ${JSON.stringify(a.sel)})`); Menu.buildFromTemplate = real; const it = got.find(x => x.label === a.label); if (it) it.click(); return got.map(x => x.label); }, { rel, sel, label });
  const answer = n => app.evaluate(({ dialog }, n) => { global.__asked = []; dialog.showMessageBox = async (_w, o) => { global.__asked.push(o.message); return { response: n }; }; }, n);
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/app/page')}, { fresh: true })`); await sleep(2500);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  const page = s => ev(`global.__sb.views.get(${JSON.stringify(sid)}).webContents.executeJavaScript(${JSON.stringify(s)})`);
  const recs = () => ev(`[...global.__sb.downloads.items.values()].filter(x=>x.name.startsWith('site ')).map(x=>({id:x.id,name:x.name,path:x.path}))`);
  const until = async n => { for (let i = 0; i < 80 && (await recs()).length < n; i++) await sleep(500); await sleep(800); return recs(); };
  const read = (r, f) => { try { return fs.readFileSync(path.join(r.path, f), 'utf8'); } catch { return ''; } };
  const walk = (root, d = root) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(root, path.join(d, e.name)) : [path.relative(root, path.join(d, e.name))]);
  // -- one step: click first, then save
  await page("document.getElementById('open').click(); document.getElementById('name').value='typed words'; document.getElementById('pw').value='SECRETPW'"); await sleep(1000);
  await menu("Save this site's files"); let list = await until(1); const one = list[0];
  ok('clicked.html holds what was clicked open and typed; refreshed.html is the fresh page', read(one, 'clicked.html').includes('PANEL OPENED BY CLICK') && read(one, 'clicked.html').includes('typed words') && read(one, 'refreshed.html').includes('closed') && !read(one, 'refreshed.html').includes('OPENED'));
  ok('no password, no scripts in either', ['clicked.html', 'refreshed.html'].every(f => read(one, f) && !/SECRETPW|<script/.test(read(one, f))));
  // -- capture while using
  await menu('Record and save while I use the page'); await sleep(4000);
  ok('the panel shows Finish and Cancel while capturing', (await pq("!document.getElementById('sitecap').hidden")) === true);
  shot('v75-capturing');
  await page("document.getElementById('open').click()"); await sleep(1500);
  ok('nothing is written before Finish', (await recs()).length === 1);
  await menu('Finish saving this site'); list = await until(2); const two = list.find(r => r.id !== one.id);
  const files = walk(two.path);
  ok('the script and model that loaded after the click are saved', files.some(f => /static\/late\.js$/.test(f)) && files.includes(path.join('models', 'model.glb')), files);
  ok('clicked.html shows the clicked state, refreshed.html the state before', read(two, 'clicked.html').includes('PANEL OPENED BY CLICK') && !read(two, 'refreshed.html').includes('OPENED'));
  ok('the capture banner is gone', (await pq("document.getElementById('sitecap').hidden")) === true);
  await menu('Record and save while I use the page'); await sleep(3000); await pq("document.getElementById('sitecancel').click()"); await sleep(800);
  ok('Cancel saves nothing and another save can start', (await recs()).length === 2 && (await menu('Record and save while I use the page')) === true);
  await sleep(2500); await menu('Cancel saving this site'); await sleep(500);
  // -- the copy served as its own site, website switched off
  srv.closeAllConnections(); srv.close();
  await pq("showTab('downloads')"); await ev(`global.__sb.panelWc().send('dl-explore', ${JSON.stringify(two.id)})`); await sleep(900);
  await pq("sb.invoke('ex:openhtml','original.html')"); await sleep(3000);
  const copy = () => app.evaluate(async ({ webContents }, o) => { const w = webContents.getAllWebContents().find(x => /\/app\/page$/.test(x.getURL()) && !x.getURL().startsWith(o)); if (!w) return null; const r = await w.executeJavaScript("(async()=>{document.getElementById('open').click(); await new Promise(r=>setTimeout(r,800)); return {ran:document.getElementById('ran').textContent, late:document.getElementById('late').textContent, model:(await fetch('/model')).status}})()"); return { url: w.getURL(), ...r }; }, origin);
  const c = await copy();
  ok('original.html runs at the same address path, and its scripts (also late ones) and model are found', !!c && c.ran === 'app ran at /app/page' && c.late === 'late script ran' && c.model === 200, c);
  if (c) { const u = new URL(c.url); const bare = await new Promise(r => http.get(`${u.origin}/app/page`, x => { x.resume(); r(x.statusCode); })); ok('without the tab\'s cookie the copy is refused', bare === 404, bare); }
  shot('v75-copy');
  // -- explorer: zip replaces, delete
  const top = path.join(one.path, 'work'); fs.mkdirSync(path.join(top, 'inner'), { recursive: true }); fs.writeFileSync(path.join(top, 'inner', 'a.txt'), 'hi'); fs.mkdirSync(path.join(top, 'linked')); fs.symlinkSync('/etc/hostname', path.join(top, 'linked', 'l'));
  for (const n of ['x.txt', 'y.txt', 'z.txt']) fs.writeFileSync(path.join(top, n), n);
  await pq("showTab('downloads')"); await ev(`global.__sb.panelWc().send('dl-explore', ${JSON.stringify(one.id)})`); await sleep(900);
  await pq("exGo('work')"); await sleep(500);
  await pq("exZip('work/inner')"); await sleep(1500);
  ok('Zip folder leaves the zip in place of the folder', fs.existsSync(path.join(top, 'inner.zip')) && !fs.existsSync(path.join(top, 'inner')), [fs.readdirSync(top), await pq("document.body.innerText.split('\\n').pop()")]);
  await pq("exZip('work/linked')"); await sleep(1200);
  ok('a folder with a link is kept', fs.existsSync(path.join(top, 'linked')) && fs.existsSync(path.join(top, 'linked.zip')));
  await answer(1); await exMenu('work/x.txt', [], 'Delete…'); await sleep(800);
  ok('Delete asks, and Cancel keeps the file', fs.existsSync(path.join(top, 'x.txt')) && (await ev('global.__asked')).length === 1);
  await answer(0); await exMenu('work/x.txt', ['work/x.txt', 'work/y.txt'], 'Delete 2 items…'); await sleep(1000);
  ok('Delete removes the selected files and only those', !fs.existsSync(path.join(top, 'x.txt')) && !fs.existsSync(path.join(top, 'y.txt')) && fs.existsSync(path.join(top, 'z.txt')), fs.readdirSync(top));
  await pq("document.querySelector('.exrow[data-name=\"linked\"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}))"); await sleep(1000);
  ok('the Delete key works on a folder; the link target is untouched', !fs.existsSync(path.join(top, 'linked')) && fs.existsSync('/etc/hostname'));
  const bad = await pq("Promise.all([['..'],[''],['work/..'],['../..']].map(a=>sb.invoke('ex:delete',a).then(r=>r.ok)))");
  ok('nothing outside the folder, nor the folder itself, can be deleted', bad.every(v => v === false) && fs.existsSync(one.path), bad);
  shot('v75-explorer');
  await app.close(); list.forEach(r => fs.rmSync(r.path, { recursive: true, force: true })); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
