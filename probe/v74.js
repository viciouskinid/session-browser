// Real Electron (v74): files fetched by the page's code are saved (models first of all), size limits, warnings and the one-off increase.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAIAAAAC64paAAAAGklEQVR42mP8z0A+YGRgYBjVPKp5VPPAagYA5/kBKdG3n1cAAAAASUVORK5CYII=', 'base64');
const glb = n => { const b = Buffer.alloc(n, 7); b.write('glTF'); return b; };
(async () => {
  const BIG = glb(60 * 1048576);
  const files = { '/api/model?id=1': ['application/octet-stream', glb(2000)], '/assets/big.glb': ['model/gltf-binary', BIG], '/m/scene.gltf': ['application/json', Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scenes: [], buffers: [{ uri: 'scene.bin' }], images: [{ uri: 'tex/a.png' }] }))], '/m/scene.bin': ['application/octet-stream', Buffer.alloc(100, 1)], '/m/tex/a.png': ['image/png', PNG], '/api/user': ['application/json', Buffer.from('{"token":"APITOKEN","name":"x"}')], '/api/sneaky': ['application/octet-stream', Buffer.from('{"token":"APITOKEN2"}')], '/api/long': ['application/json', Buffer.from(JSON.stringify({ items: Array.from({ length: 20000 }, (_, i) => ({ id: i, text: 'x'.repeat(60) })) }))] };
  const srv = http.createServer((q, r) => {
    if (q.method === 'POST') { q.resume(); r.setHeader('content-type', 'application/octet-stream'); return r.end(glb(3000)); }
    const f = files[q.url]; if (f) { r.setHeader('content-type', f[0]); r.setHeader('content-length', f[1].length); return r.end(f[1]); }
    r.setHeader('content-type', 'text/html');
    r.end(`<!doctype html><body><h1>viewer</h1><script>const get=u=>fetch(u).then(r=>r.arrayBuffer());${JSON.stringify(Object.keys(files).filter(k => k !== '/api/long'))}.forEach(get); fetch('/api/export',{method:'POST',body:'{}'}).then(r=>r.arrayBuffer());</script>`);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb74-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const uq = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  const shot = n => { try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); require('child_process').execSync(`import -window root /tmp/claude-0/shots/${n}.png`); } catch {} };
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/')}, { fresh: true })`); await sleep(5000);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  const page = s => ev(`global.__sb.views.get(${JSON.stringify(sid)}).webContents.executeJavaScript(${JSON.stringify(s)})`);
  await ev(`global.__sb.store.setSettings({ saveFileMB: 50, captureReplyMB: 1 })`);
  await app.evaluate(async ({ Menu }) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript("sb.invoke('menu:open',{x:0,y:0})"); Menu.buildFromTemplate = real; got.find(x => x.label === "Save this site's files").click(); });
  const recs = () => ev(`[...global.__sb.downloads.items.values()].filter(x=>x.name.startsWith('site ')).map(x=>({name:x.name,path:x.path}))`);
  const until = async (n) => { for (let i = 0; i < 120 && (await recs()).length < n; i++) await sleep(500); await sleep(1000); return recs(); };
  let list = await until(1);
  const walk = (root, d = root) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(root, path.join(d, e.name)) : [path.relative(root, path.join(d, e.name)).replace(/127\.0\.0\.1_\d+/, 'H')]);
  let got = list[0] ? walk(list[0].path) : []; console.log(got);
  ok('models fetched by the page are saved and put in models/, whatever their address or method', got.some(f => /^models\/model\.glb$/.test(f)) && got.some(f => /^models\/export\.glb$/.test(f)) && got.some(f => /^files\/H\/api\/model~\w+\.glb$/.test(f)));
  ok('a .gltf comes with its .bin and texture', ['models/scene/scene.gltf', 'models/scene/scene.bin', 'models/scene/tex/a.png'].every(f => got.includes(f)));
  ok('data replies are still not saved', !got.some(f => /user|sneaky/.test(f)) && !got.some(f => fs.readFileSync(path.join(list[0].path, f.replace('/H/', `/127.0.0.1_${srv.address().port}/`))).includes('APITOKEN')));
  ok('the file over the limit is left out', !got.some(f => /big/.test(f)));
  const warn = await pq("document.getElementById('sitewarn').hidden ? '' : document.getElementById('sitewarn').innerText");
  ok('and you are warned, with an offer to save again', /over 50 MB/.test(warn) && /this once/.test(warn), warn);
  shot('v74-warn');
  await pq("document.getElementById('siteagain').click()"); list = await until(2);
  const second = list[1] ? walk(list[1].path) : [];
  ok('saving again with higher limits keeps the 60 MB model, whole', second.includes('models/big.glb') && fs.statSync(path.join(list[1].path, 'models', 'big.glb')).size === BIG.length, second.filter(f => /big/.test(f)));
  ok('the setting is unchanged and the warning is gone', (await ev(`global.__sb.store.data.ui.saveFileMB`)) === 50 && (await pq("document.getElementById('sitewarn').hidden")) === true);
  list.forEach(r => fs.rmSync(r.path, { recursive: true, force: true }));
  // -- recording
  await uq("sb.invoke('side:toggle','traffic')"); await sleep(1000);
  const tw = () => pq("document.getElementById('trwarn').hidden ? '' : document.getElementById('trwarn').innerText");
  const len = () => pq("sb.invoke('tr:list','').then(r=>r.value.rows.filter(x=>x.url.includes('/api/long')).map(x=>x.size))");
  await pq("document.getElementById('trrec').click()"); await sleep(1000);
  await page("fetch('/api/long').then(r=>r.text()).then(t=>t.length)"); await sleep(1500);
  ok('a reply over the limit is cut and you are told', /1 reply was cut off \(limits: 1 MB/.test(await tw()) && (await len())[0] === 1048576, [await tw(), await len()]);
  shot('v74-record-warn');
  await pq("document.getElementById('trraise').click()"); await sleep(500);
  await page("fetch('/api/long').then(r=>r.text()).then(t=>t.length)"); await sleep(2000);
  const L = files['/api/long'][1].length;
  ok('after raising, the same reply is kept in full', (await len())[1] === L, [await len(), L]);
  await pq("document.getElementById('trrec').click()"); await sleep(800);
  ok('the raise ends with the recording', (await pq("sb.invoke('tr:list','').then(r=>[r.value.raised, r.value.limits.reply])")).join() === 'false,1');
  await ev(`global.__sb.win().webContents.send('open-settings')`); await sleep(1500); await uq("[...document.querySelectorAll('button,[role=tab]')].find(b=>b.textContent.trim()==='General').click()"); await sleep(700); await uq("document.querySelector('[data-sid=captureReplyMB]').scrollIntoView()"); await sleep(500); shot('v74-settings');
  await app.close(); srv.closeAllConnections(); srv.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
