// Real Electron (v67). Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v67.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = (url, headers = {}) => new Promise(res => { const u = new URL(url); const q = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, headers, agent: false }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res({ status: r.statusCode, body: b, type: r.headers['content-type'] })); }); q.on('error', e => res({ status: 0, body: String(e) })); q.end(); });
(async () => {
  const srv = http.createServer((q, r) => { if (q.url === '/f') { r.setHeader('content-disposition', 'attachment; filename="src.txt"'); r.setHeader('content-type', 'application/octet-stream'); return r.end('hello'); } r.setHeader('content-type', 'text/html'); r.end('<html><body>source page</body></html>'); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb67-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const clickText = (sel, t) => pq(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.includes(${JSON.stringify(t)})); if(!e) return 'none'; e.click(); return 'ok'})()`);
  const names = () => pq("[...document.querySelectorAll('#exlist .exrow .nm')].map(x=>x.textContent)");
  await sleep(3500);
  // --- provenance: a real download started from a real account view
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/')}, { fresh: true })`); await sleep(2500);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  await ev(`global.__sb.views.get(${JSON.stringify(sid)}).webContents.downloadURL(${JSON.stringify(origin + '/f')})`); await sleep(2500);
  const rec = await ev(`(() => { const r = [...global.__sb.downloads.items.values()].find(x => x.name.startsWith('src')); return r && { sessionId: r.sessionId, page: r.page, state: r.state }; })()`);
  ok('a download remembers the account it started from and the page (origin + path)', rec && rec.sessionId === sid && rec.page === origin + '/', rec);
  const saved = await ev(`global.__sb.store.data.downloads.find(d => d.name.startsWith('src'))`); ok('both are saved in the downloads list', saved && saved.sessionId === sid && saved.page === origin + '/');
  // --- folder in downloads
  const dl = await ev(`global.__sb.downloads.dir`); const root = path.join(dl, 'v67dir'); fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true }); fs.writeFileSync(path.join(root, 'notes.txt'), 'hello notes'); fs.writeFileSync(path.join(root, 'taken.txt'), 't');
  fs.writeFileSync(path.join(root, 'page.html'), '<html><head><link rel="stylesheet" href="style.css"></head><body><h1 id="h">local page</h1></body></html>'); fs.writeFileSync(path.join(root, 'style.css'), 'h1{color:red}'); fs.writeFileSync(path.join(root, 'sub', 'in.txt'), 'in');
  await ev(`global.__sb.win().webContents.executeJavaScript("sb.invoke('dl:toggle')")`); await sleep(1500);
  await ev(`(() => { const d = global.__sb.downloads, id = ${JSON.stringify(require('crypto').randomUUID())}; const r = { id, name: 'v67dir', path: ${JSON.stringify(root)}, host: 'x.test', url: '', link: '', samples: 0, total: 10, received: 10, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: Date.now(), endedAt: Date.now(), missing: false, isDir: true, sessionId: ${JSON.stringify(sid)}, page: ${JSON.stringify(origin + '/')} }; d.items.set(id, r); d._changed(true); })()`); await sleep(800);
  ok('clicking the folder name opens the explorer', (await clickText('.dl button.name', 'v67dir')) === 'ok'); await sleep(800);
  ok('the explorer is showing', (await pq("document.getElementById('tab-explorer').hidden")) === false && (await names()).includes('notes.txt'), await names());
  // --- clicking a file opens it in the system app (stubbed so nothing really opens)
  await app.evaluate(({ shell }) => { global.__opened = []; shell.openPath = async p => { global.__opened.push(p); return ''; }; });
  await clickText('#exlist .exrow', 'notes.txt'); await sleep(600);
  const op = await ev(`global.__opened`); ok('clicking a file name opens it in the system app', op.length === 1 && op[0].endsWith('notes.txt'), op);
  ok('and the viewer did not open', await pq("document.getElementById('exview').hidden"));
  // --- row buttons
  const titles = await pq("[...document.querySelectorAll('.exrow[data-name=\"page.html\"] .exact')].map(b=>b.title)");
  ok('an HTML row has open, new tab, rename, copy path and show buttons', ['Open in the system app', 'Open in a new tab', 'Rename (F2)', 'Copy path', 'Show in folder'].every(t => titles.includes(t)), titles);
  const t2 = await pq("[...document.querySelectorAll('.exrow[data-name=\"sub\"] .exact')].map(b=>b.title)"); ok('a folder row has rename, copy path and show only', JSON.stringify(t2) === '["Rename (F2)","Copy path","Show in folder"]', t2);
  await pq("document.querySelector('.exrow[data-name=\"notes.txt\"] .exact[title=\"Copy path\"]').click()"); await sleep(300);
  ok('Copy path button works', (await app.evaluate(async ({ clipboard }) => clipboard.readText())).endsWith('notes.txt'));
  try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); await pq("document.styleSheets[document.styleSheets.length-1].insertRule('.exrow .exacts{display:flex!important}')"); require('child_process').execSync('import -window root /tmp/claude-0/shots/v67-list.png'); } catch (e) {}
  // --- view here (the old click behaviour, now in the menu)
  await ev(`global.__sb.panelWc().send('ex-view', 'notes.txt')`); await sleep(600);
  ok('"View here" shows the file in the viewer', (await pq("document.getElementById('extext') && document.getElementById('extext').textContent")) === 'hello notes');
  await clickText('#extools button', 'Files'); await sleep(300);
  // --- rename
  await pq("(()=>{const r=document.querySelector('.exrow[data-name=\"notes.txt\"]'); r.focus(); r.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true,cancelable:true}))})()"); await sleep(300);
  ok('F2 starts renaming with the name in a box', await pq("!!document.querySelector('#exlist input.rn') && document.activeElement===document.querySelector('#exlist input.rn')"));
  const setName = v => pq(`(()=>{const i=document.querySelector('#exlist input.rn'); i.value=${JSON.stringify(v)}; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))})()`);
  await setName('taken.txt'); await sleep(500);
  ok('a name that is taken is refused and the box stays open', (await pq("!!document.querySelector('#exlist input.rn')")) && fs.existsSync(path.join(root, 'notes.txt')) && fs.readFileSync(path.join(root, 'taken.txt'), 'utf8') === 't');
  await setName('renamed.txt'); await sleep(600);
  ok('a free name renames the file on disk', fs.existsSync(path.join(root, 'renamed.txt')) && !fs.existsSync(path.join(root, 'notes.txt')) && (await names()).includes('renamed.txt'), await names());
  const bad = await pq(`sb.invoke('ex:rename','renamed.txt','../escape.txt')`); ok('a rename cannot leave the folder', bad.ok === false && !fs.existsSync(path.join(dl, 'escape.txt')), bad.error);
  await pq("(()=>{const r=document.querySelector('.exrow[data-name=\"renamed.txt\"]'); r.focus(); r.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true,cancelable:true}))})()"); await sleep(200);
  await pq("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))"); await sleep(300);
  ok('Esc cancels renaming', (await pq("!document.querySelector('#exlist input.rn')")));
  // --- HTML in a new tab (served on loopback from the folder)
  const before = await ev(`global.__sb.store.data.workspaces.length`);
  const r = await pq(`sb.invoke('ex:openhtml','page.html')`); await sleep(2500);
  const after = await ev(`global.__sb.store.data.workspaces.map(w => ({ label: w.label, url: w.startUrl }))`);
  const tab = after.find(w => w.label === 'page.html');
  ok('Open in a new tab makes a new website tab for the file', r.ok && after.length === before + 1 && !!tab && /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/page\.html$/.test(tab.url), tab);
  if (tab) {
    const g = await get(tab.url); ok('the page is served', g.status === 200 && /local page/.test(g.body) && /text\/html/.test(g.type), g.status);
    ok('its relative stylesheet is served', (await get(tab.url.replace('page.html', 'style.css'))).body === 'h1{color:red}');
    const u = new URL(tab.url), tok = u.pathname.split('/')[1];
    ok('a wrong token is refused', (await get(`${u.origin}/${'0'.repeat(32)}/page.html`)).status === 404);
    ok('a wrong Host header is refused (DNS rebinding)', (await get(tab.url, { Host: 'evil.test' })).status === 404);
    ok('.. is refused', (await get(`${u.origin}/${tok}/%2e%2e/explo-secret.txt`)).status === 404 && (await get(`${u.origin}/${tok}/..%2f..%2fetc/passwd`)).status === 404);
    ok('the folder listing is not served', (await get(`${u.origin}/${tok}/sub/`)).status === 404);
    const wsId = await ev(`global.__sb.store.data.workspaces.find(w => w.label === 'page.html').id`);
    const sid2 = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(wsId)})[0].id`); const loaded = await ev(`global.__sb.views.get(${JSON.stringify(sid2)}) && global.__sb.views.get(${JSON.stringify(sid2)}).webContents.getURL()`);
    ok('the new tab really loaded the page, in its own session', loaded === tab.url && sid2 !== sid, loaded);
    const h1 = await ev(`global.__sb.views.get(${JSON.stringify(sid2)}).webContents.executeJavaScript("document.getElementById('h') && getComputedStyle(document.getElementById('h')).color")`); ok('its stylesheet applied in the page', h1 === 'rgb(255, 0, 0)', h1);
  }
  const nonhtml = await pq(`sb.invoke('ex:openhtml','renamed.txt')`); ok('only HTML files can be opened that way', nonhtml.ok === false);
  // --- the right-click on a folder row in Downloads / back
  await pq("document.getElementById('exback').click()"); await sleep(500);
  ok('Back shows the download list', (await pq("document.getElementById('tab-downloads').hidden")) === false);
  await ev(`global.__sb.panelWc().send('dl-explore', [...global.__sb.downloads.items.values()].find(x => x.name === 'v67dir').id)`); await sleep(700);
  ok('the right-click "Explore here" event opens the explorer', (await pq("document.getElementById('tab-explorer').hidden")) === false);
  await app.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
