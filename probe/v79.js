// Real Electron (v79): Capture site writes one zip with every page, screen, frame and file; closing the tab still saves; Zip replaces a folder.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), cp = require('child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SOUND = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(3000, 5)]);
(async () => {
  let port;
  const srv = http.createServer((q, r) => {
    const send = (t, b) => { r.setHeader('content-type', t); r.end(b); }, u = q.url.split('?')[0];
    if (u === '/song.ogg') { const m = /bytes=(\d+)-/.exec(q.headers.range || ''); if (m) { r.writeHead(206, { 'content-type': 'audio/ogg', 'content-range': `bytes ${m[1]}-${SOUND.length - 1}/${SOUND.length}` }); return r.end(SOUND.subarray(Number(m[1]))); } return send('audio/ogg', SOUND); }
    if (u === '/frame') return send('text/html', "<!doctype html><title>f</title><h1>Inside the frame</h1><script>fetch('/in-frame.glb').then(r=>r.arrayBuffer());fetch('/api/frame')</script>");
    if (u.endsWith('.glb')) return send('model/gltf-binary', Buffer.concat([Buffer.from('glTF'), Buffer.alloc(400, 1)]));
    if (u.startsWith('/api/')) return send('application/json', '{"ok":true}');
    if (u === '/next') return send('text/html', "<!doctype html><title>next</title><h2>The next page</h2><a href=/app>back</a>");
    send('text/html', `<!doctype html><title>t</title><div id=s><h1>Menu</h1><button id=solo>Solo</button><button id=duel>Duel</button></div><iframe src="http://localhost:${port}/frame"></iframe><audio id=a preload=auto></audio>
<script>
const show=(h)=>{document.getElementById('s').innerHTML=h};
solo.onclick=()=>show('<h1>Solo game</h1><ul id=board><li class=cell>a</li></ul><button id=back>Back</button>');
duel.onclick=()=>show('<h1>Duel game</h1><table id=score><tr><td class=p1>0</td><td class=p2>0</td></tr></table><p class=turn>go</p>');
fetch('/api/main');
</script>`);
  });
  await new Promise(r => srv.listen(0, r)); port = srv.address().port; const origin = `http://127.0.0.1:${port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb79-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const shot = n => { try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); cp.execSync(`import -window root /tmp/claude-0/shots/${n}.png`); } catch {} };
  const menu = label => app.evaluate(async ({ Menu }, l) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript("sb.invoke('menu:open',{x:0,y:0})"); Menu.buildFromTemplate = real; const it = got.find(x => x.label === l); if (it) it.click(); return got.map(x => x.label).filter(Boolean); }, label);
  const list = () => ev(`[...global.__sb.downloads.items.values()].map(x=>({id:x.id,name:x.name,path:x.path,isDir:!!x.isDir}))`);
  const note = () => pq('document.body.innerText').catch(() => '');
  const unzip = zip => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sb79x-')); cp.execFileSync('unzip', ['-q', zip, '-d', d]); return d; };
  const walk = (root, d = root) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(root, path.join(d, e.name)) : [path.relative(root, path.join(d, e.name))]);
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/app')}, { fresh: true })`); await sleep(2500);
  const wid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  const page = s => ev(`global.__sb.views.get(${JSON.stringify(wid)}).webContents.executeJavaScript(${JSON.stringify(s)})`);
  const before = (await list()).length, dirNames = () => { try { return fs.readdirSync(path.join(os.homedir(), 'Session Browser')); } catch { return []; } }, had = new Set(dirNames());
  const labels = await menu('Capture site');
  ok('the menu has Capture site only', labels.includes('Capture site') && !labels.some(l => /Record|Save this/.test(l)), labels);
  await sleep(6000); shot('v79-capturing');
  ok('the toolbar dot shows while capturing', await ev(`global.__sb.win().webContents.executeJavaScript("!document.getElementById('trafficbtn').hidden")`));
  await page("document.getElementById('solo').click()"); await sleep(3000);
  await page("document.getElementById('back').click(); location.reload()").catch(() => {}); await sleep(3000);
  await page("document.getElementById('duel').click()"); await sleep(3000);
  await page("(()=>{const a=document.getElementById('a'); return fetch('/song.ogg',{headers:{Range:'bytes=10-'}}).then(r=>r.status)})()"); await sleep(1000);
  await page("location.href='/next'").catch(() => {}); await sleep(3000);
  await page("location.href='/app'").catch(() => {}); await sleep(3000);
  await page("document.getElementById('duel').click()"); await sleep(3000);
  await menu('Finish capture'); await sleep(6000); shot('v79-saved');
  let now = await list(); const made = now.slice(); 
  ok('Finish leaves exactly one new item, a zip', now.length === before + 1 && /^capture 127\.0\.0\.1 \d{4}-\d\d-\d\d \d\d\.\d\d\.zip$/.test(now.at(-1).name), now.map(x => x.name));
  const zip = now.find(x => x.name.startsWith('capture '));
  ok('nothing loose in the download folder', fs.readdirSync(path.dirname(zip.path)).filter(f => !had.has(f) && f !== zip.name).length === 0, fs.readdirSync(path.dirname(zip.path)).filter(f => !had.has(f)));
  const root = unzip(zip.path), top = path.join(root, zip.name.replace('.zip', '')), files = walk(top);
  console.log(files.join('\n'));
  const has = f => files.includes(f), site = f => path.join('site', f), h = `127.0.0.1_${port}`, l = `localhost_${port}`;
  ok('README, export and site are inside', has('README.txt') && has('traffic.md') && has(site('original.html')) && has(site('clicked.html')));
  const screens = files.filter(f => /^site\/screens\/\d\d\.html$/.test(f)).map(f => fs.readFileSync(path.join(top, f), 'utf8'));
  ok('menu, Solo and Duel screens are all kept', ['Menu', 'Solo game', 'Duel game', 'The next page'].every(t => screens.some(s => s.includes(t))), screens.length);
  ok('the same screen is not kept twice', screens.length <= 5, screens.length);
  ok('the page visited in between is saved', has(site(`files/${h}/next.html`)));
  ok('the frame from another website is saved', has(site(`files/${l}/frame.html`)) && has(site(`files/${l}/in-frame.glb`)));
  ok('the audio asked for in pieces is saved whole', has(site(`files/${h}/song.ogg`)) && fs.statSync(path.join(top, site(`files/${h}/song.ogg`))).size === SOUND.length);
  const t = fs.readFileSync(path.join(top, 'traffic.md'), 'utf8');
  ok('the export has the page and frame calls, address removed', /api\/main/.test(t) && /api\/frame/.test(t) && !t.includes('127.0.0.1'));
  console.log(fs.readFileSync(path.join(top, 'README.txt'), 'utf8'));
  // -- closing the tab mid-capture
  await menu('Capture site'); await sleep(6000); await page("document.getElementById('solo').click()"); await sleep(3000);
  await ev(`global.__sb.actions.closeSession(${JSON.stringify(wid)})`); await sleep(5000);
  const two = (await list()).filter(x => x.name.startsWith('capture '));
  ok('closing the tab still writes the zip', two.length === 2, two.map(x => x.name));
  if (two.length === 2) { const z = two.find(x => x.id !== zip.id), r2 = unzip(z.path), t2 = path.join(r2, fs.readdirSync(r2)[0]), f2 = walk(t2);
    ok('it has the files, the export and the last screen', f2.includes('traffic.md') && f2.includes('site/clicked.html') && fs.readFileSync(path.join(t2, 'site/clicked.html'), 'utf8').includes('Solo game'), f2.length); }
  // -- cancel
  await ev(`global.__sb.actions.selectSession(${JSON.stringify(wid)})`); await sleep(2500);
  const n = (await list()).length; await menu('Capture site'); await sleep(5000); await menu('Cancel capture'); await sleep(1500);
  ok('Cancel writes nothing', (await list()).length === n);
  // -- Zip on a folder row replaces it
  const made2 = await ev(`global.__sb.downloads.addFolder('stuff', d => { const fs = process.mainModule.require('fs'); fs.mkdirSync(d); fs.writeFileSync(d + '/a.txt', 'a'); return { files: 1, bytes: 1 }; })`);
  await pq("showTab('downloads')"); await sleep(600);
  const r = await pq(`sb.invoke('dl:zipfolder', ${JSON.stringify(made2.id)})`); await sleep(1000); shot('v79-zipped');
  now = await list(); const row = now.find(x => x.id === made2.id);
  ok('the zip takes the folder’s place and the folder is deleted', r.ok && row && /^stuff( \(\d+\))?\.zip$/.test(row.name) && !row.isDir && !fs.existsSync(path.join(path.dirname(row.path), made2.name)), [r.error, row && row.name]);
  // -- settings, and no traffic tab
  ok('the Site traffic tab is gone', (await pq("!document.getElementById('tab-traffic') && !document.getElementById('trhide')")) === true);
  srv.closeAllConnections(); srv.close(); await app.close().catch(() => {}); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
