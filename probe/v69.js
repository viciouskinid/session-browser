// Real Electron (v69): record a page's fetch, streamed reply and WebSocket, view them, export redacted, save.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), crypto = require('crypto');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const frame = t => { const b = Buffer.from(t); return Buffer.concat([Buffer.from(b.length < 126 ? [0x81, b.length] : [0x81, 126, b.length >> 8, b.length & 255]), b]); };
(async () => {
  const srv = http.createServer((q, r) => {
    if (q.url.startsWith('/api/chats')) { r.setHeader('content-type', 'application/json'); r.setHeader('set-cookie', 'sid=TOPSECRETCOOKIE'); return r.end(JSON.stringify({ chats: [{ id: '0b7c1c1e-1111-2222-3333-444455556666', title: 'PRIVATE tax plans', type: 'chat', owner: 'me@private.test', access_token: 'PRIVATETOKEN123' }] })); }
    if (q.url === '/api/send') { let body = ''; q.on('data', d => body += d); q.on('end', () => { r.setHeader('content-type', 'text/event-stream'); r.write('event: delta\ndata: {"type":"delta","text":"PRIVATE reply one"}\n\n'); setTimeout(() => r.end('event: done\ndata: {"type":"done"}\n\n'), 200); }); return; }
    if (q.url === '/api/open') { r.setHeader('content-type', 'text/event-stream'); r.write('data: {"type":"ping","text":"PRIVATE still open"}\n\n'); return; }
    r.setHeader('content-type', 'text/html'); r.end('<html><body>app</body></html>');
  });
  srv.on('upgrade', (q, s) => { const a = crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64'); s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${a}\r\n\r\n`); s.write(frame('{"type":"hello","body":"PRIVATE socket text"}')); s.on('error', () => {}); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb69-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const uq = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/')}, { fresh: true })`); await sleep(2500);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  const page = s => ev(`global.__sb.views.get(${JSON.stringify(sid)}).webContents.executeJavaScript(${JSON.stringify(s)})`);
  await uq("sb.invoke('side:toggle','traffic')"); await sleep(1500);
  ok('the panel opens on Site traffic, not recording', (await pq("!document.getElementById('tab-traffic').hidden && document.getElementById('trrec').textContent==='Record this tab'")) === true);
  await page("fetch('/api/chats?before=PRIVATE-before').then(r=>r.text())"); await sleep(500);
  await pq("document.getElementById('trrec').click()"); await sleep(1000);
  ok('nothing from before Record is listed', (await pq("document.querySelectorAll('.trrow').length")) === 0);
  ok('the toolbar shows the recording indicator', (await uq("!document.getElementById('trafficbtn').hidden")) === true);
  await page("fetch('/api/chats?q=PRIVATE-search', {headers:{authorization:'Bearer PRIVATEBEARER'}}).then(r=>r.text())");
  await page("fetch('/api/send',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'prompt',prompt:'PRIVATE prompt text',password:'PRIVATEPASS'})}).then(r=>r.text())");
  await page("fetch('/api/open').then(r=>{ window.__rd=r.body.getReader(); return window.__rd.read(); }).then(()=>1)");
  await page(`new Promise(res=>{ const w=new WebSocket('ws://127.0.0.1:${srv.address().port}/ws'); w.onmessage=()=>{ w.send(JSON.stringify({type:'ack',note:'PRIVATE sent note'})); setTimeout(res,300); }; window.__w=w; })`);
  await sleep(1500);
  const rows = await pq("[...document.querySelectorAll('.trrow')].map(r=>r.querySelector('.m').textContent+' '+r.querySelector('.u').textContent)");
  ok('fetch, POST, open stream and WebSocket are listed', ['GET /api/chats', 'POST /api/send', 'GET /api/open', 'WS /ws'].every(w => rows.some(r => r.startsWith(w))), rows);
  const det = async part => { await pq(`[...document.querySelectorAll('.trrow')].find(r=>r.textContent.includes(${JSON.stringify(part)})).click()`); await sleep(400); const t = await pq("document.getElementById('trdetail').innerText"); await pq("document.querySelector('#trdetail button').click()"); await sleep(300); return t; };
  const c = await det('/api/chats'); ok('the response is shown, without cookie or authorization headers', c.includes('PRIVATE tax plans') && !c.includes('TOPSECRETCOOKIE') && !c.includes('PRIVATEBEARER'));
  const s = await det('/api/send'); ok('the sent prompt and the streamed reply are captured', s.includes('PRIVATE prompt text') && s.includes('PRIVATE reply one'));
  const o = await det('/api/open'); ok('a stream that is still open is captured', o.includes('PRIVATE still open'), o.slice(-200));
  const w = await det('/ws'); ok('socket messages both ways', w.includes('PRIVATE socket text') && w.includes('PRIVATE sent note'));
  await pq("(()=>{const i=document.getElementById('trsearch'); i.value='prompt text'; i.dispatchEvent(new Event('input'))})()"); await sleep(500);
  ok('search looks inside the data', (await pq("document.querySelectorAll('.trrow').length")) === 1);
  await pq("(()=>{const i=document.getElementById('trsearch'); i.value=''; i.dispatchEvent(new Event('input'))})()"); await sleep(400);
  try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); require('child_process').execSync('import -window root /tmp/claude-0/shots/v69-list.png'); } catch (e) {}
  await pq("document.getElementById('trexport').click()"); await sleep(800);
  const text = await pq("document.getElementById('trtext').value");
  const leaks = ['PRIVATE', 'TOPSECRET', 'me@private.test', '0b7c1c1e'].filter(x => text.includes(x));
  ok('the export has no private text, secrets, e-mail or ids', text.length > 500 && !leaks.length, leaks);
  ok('the export keeps the protocol: addresses, field names, event types', ['/api/chats', 'POST', '"title"', 'event: delta', '"type": "hello"', '"prompt"', '<secret>'].every(x => text.includes(x)), ['/api/chats', 'POST', '"title"', 'event: delta', '"type": "hello"', '"prompt"', '<secret>'].filter(x => !text.includes(x)));
  try { require('child_process').execSync('import -window root /tmp/claude-0/shots/v69-export.png'); } catch (e) {}
  await pq("document.getElementById('trsave').click()"); await sleep(800);
  const dir = await ev(`global.__sb.downloads.dir`), saved = await ev(`[...global.__sb.downloads.items.values()].find(x=>x.name.startsWith('traffic'))`);
  ok('Save writes the previewed text to Downloads and lists it', !!saved && fs.readFileSync(saved.path, 'utf8') === text, saved && saved.name);
  if (saved) fs.rmSync(saved.path, { force: true });
  await ev(`global.__sb.toggleConsole()`); await sleep(2500);
  await page("fetch('/api/chats?while=devtools').then(r=>r.text())"); await sleep(800);
  ok('the developer console opens while recording', (await ev(`global.__sb.devState() ? true : false`)) === true);
  await ev(`global.__sb.toggleConsole()`); await sleep(800);
  await uq("sb.invoke('side:toggle','traffic')"); await sleep(1200);
  const n = await pq("sb.invoke('tr:list','').then(r=>r.value.total)"); ok('the request made while the console was open was recorded', n >= 5, n);
  await pq("document.getElementById('trrec').click()"); await sleep(600);
  await page("fetch('/api/chats?after=stop').then(r=>r.text())"); await sleep(600);
  ok('after Stop nothing more is recorded, and the indicator goes', (await pq("sb.invoke('tr:list','').then(r=>r.value.total)")) === n && (await uq("document.getElementById('trafficbtn').hidden")) === true);
  await pq("document.getElementById('trclear').click()"); await sleep(500); ok('Clear empties the list', (await pq("document.querySelectorAll('.trrow').length")) === 0);
  await app.close(); srv.closeAllConnections(); srv.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
