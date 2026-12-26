// Real Electron (v72): screen changes and clicks in the recording, site scripts, zip a folder.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PAGE = `<!doctype html><html><head><title>app</title></head><body><main id="chat"><ul id="msgs"></ul><textarea name="prompt" data-testid="composer"></textarea>
<button data-testid="send">Send PRIVATEBUTTON</button></main><div id="toast" hidden>PRIVATE toast</div><script>
document.querySelector('[data-testid=send]').onclick = async () => { const r = await (await fetch('/api/send',{method:'POST',headers:{'content-type':'application/json'},body:'{"prompt":"PRIVATE prompt"}'})).json();
  const li = document.createElement('li'); li.setAttribute('data-testid','message'); li.id = 'msg-0b7c1c1e-1111-2222-3333-444455556666'; li.textContent = r.reply; document.getElementById('msgs').append(li); document.getElementById('toast').hidden = false; };
window.pageSecret = 1;</script></body></html>`;
(async () => {
  const handler = (q, r) => { if (q.url === '/api/send') { q.resume(); r.setHeader('content-type', 'application/json'); return r.end('{"reply":"PRIVATE reply text"}'); } r.setHeader('content-type', 'text/html'); r.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'"); r.end(PAGE); };
  const srv = http.createServer(handler), other = http.createServer(handler);
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); await new Promise(r => other.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${srv.address().port}`, origin2 = `http://127.0.0.1:${other.address().port}`;
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sb72-'));
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${data}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const uq = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  const shot = n => { try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); require('child_process').execSync(`import -window root /tmp/claude-0/shots/${n}.png`); } catch {} };
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/')}, { fresh: true })`); await sleep(2500);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  const wcq = `global.__sb.views.get(${JSON.stringify(sid)}).webContents`;
  const page = s => ev(`${wcq}.executeJavaScript(${JSON.stringify(s)})`);
  const click = async sel => { const p = await page(`(()=>{const r=document.querySelector('${sel}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`); await ev(`(async()=>{const w=${wcq}; w.focus(); w.sendInputEvent({type:'mouseDown',x:${p.x},y:${p.y},button:'left',clickCount:1}); w.sendInputEvent({type:'mouseUp',x:${p.x},y:${p.y},button:'left',clickCount:1});})()`); };
  const type = async t => { for (const c of t) await ev(`${wcq}.sendInputEvent({type:'char',keyCode:${JSON.stringify(c)}})`); };
  await uq("sb.invoke('side:toggle','traffic')"); await sleep(1500);

  // -- recording: current page (no reload)
  const record = async () => { await pq("document.getElementById('trrec').click()"); await sleep(1200); };
  await record();
  await click('textarea'); await type('PRIVATETYPED'); await sleep(200); await click('[data-testid=send]'); await sleep(1500);
  const tl = await pq("sb.invoke('tr:timeline').then(r=>r.value)"); console.log(tl);
  ok('click, typing, request and screen changes are in one timeline', ['YOU clicked textarea', 'YOU typed into textarea', 'YOU clicked button[data-testid="send"]', 'request POST', 'screen: added li', 'screen: hidden'.slice(0, 8), 'hidden changed on div#toast'].every(x => tl.includes(x)));
  ok('in order: click, request, new element', tl.indexOf('YOU clicked button') < tl.indexOf('request POST') && tl.indexOf('request POST') < tl.indexOf('screen: added li'));
  ok('no private text or ids in the timeline', !/PRIVATE|0b7c1c1e/.test(tl));
  await pq("document.getElementById('trtime').click()"); await sleep(500); shot('v72-timeline');
  ok('the Timeline view shows it', (await pq("!!document.getElementById('trline') && document.getElementById('trline').textContent.includes('YOU clicked')")) === true);
  await pq("document.getElementById('trexport').click()"); await sleep(800);
  const text = await pq("document.getElementById('trtext').value");
  ok('the export has the timeline and script notes, and nothing private', text.includes('## Timeline') && text.includes('site script') && !/PRIVATE|0b7c1c1e/.test(text));
  // Stop, then record again on the same page: the watcher is replaced, not doubled
  await pq("document.getElementById('trback').click()"); await sleep(300); await record(); await sleep(200);
  await record(); await click('[data-testid=send]'); await sleep(1500);
  const tl2 = await pq("sb.invoke('tr:timeline').then(r=>r.value)");
  ok('a second recording on the same page sees changes, once each', (tl2.match(/YOU clicked button/g) || []).length === 1 && !/YOU clicked button[^\n]*\(x/.test(tl2) && tl2.includes('screen: added li'), tl2);
  await pq("document.getElementById('trrec').click()"); await sleep(600); await pq("document.getElementById('trclear').click()"); await sleep(400);
  // record and reload: from first load
  await pq("document.getElementById('trreload').click()"); await sleep(2500);
  await click('[data-testid=send]'); await sleep(1500);
  const tl3 = await pq("sb.invoke('tr:timeline').then(r=>r.value)");
  ok('after Record and reload the new page is watched from the start', tl3.includes('page load GET') && tl3.includes('screen: added') && tl3.includes('YOU clicked button'), tl3);
  await pq("document.getElementById('trrec').click()"); await sleep(600);

  // -- site scripts
  await pq("document.getElementById('trscripts').click()"); await sleep(600);
  const CODE = "const box = sb.panel('My list'); box.append(sb.el('button', { id: 'mine', onclick: () => document.querySelector('[data-testid=send]').click() }, 'Send'), sb.el('p', {}, 'secret=' + typeof window.pageSecret));";
  const fill = (site, code) => pq(`document.getElementById('ssadd').click(); document.getElementById('ssname').value='My list'; document.getElementById('sssite').value=${JSON.stringify(site)}; document.getElementById('sscode').value=${JSON.stringify(code)}; document.getElementById('sssave').click()`);
  await fill(origin + '/x', 'this is not js ('); await sleep(500);
  ok('a script with a mistake is not saved', (await pq("sb.invoke('ss:list').then(r=>r.value.scripts.length)")) === 0);
  await pq("document.getElementById('sscancel').click()"); await sleep(300);
  await fill(origin + '/x', CODE); await sleep(600);
  const count = () => page("document.querySelectorAll('[data-sbplugin]').length");
  await ev(`${wcq}.reload()`); await sleep(1500);
  ok('a new script is off and does not run', (await count()) === 0 && (await pq("document.querySelector('.ssrow input').checked")) === false);
  await pq("document.querySelector('.ssrow input').click()"); await sleep(1200);
  ok('switching it on runs it on the open page', (await count()) === 1);
  shot('v72-script');
  ok('it runs apart from the page scripts, under the site\'s content policy', (await page("document.querySelector('[data-sbplugin]').shadowRoot.textContent")).includes('secret=undefined'));
  await page("document.querySelector('[data-sbplugin]').shadowRoot.getElementById('mine').click()"); await sleep(800);
  ok('its own button drives the site', (await page("document.querySelectorAll('[data-testid=message]').length")) === 1);
  await ev(`${wcq}.reload()`); await sleep(1800);
  ok('it runs again on the next load, once', (await count()) === 1);
  await ev(`${wcq}.loadURL(${JSON.stringify(origin2 + '/')})`); await sleep(1800);
  ok('it does not run on another website', (await count()) === 0);
  await ev(`${wcq}.loadURL(${JSON.stringify(origin + '/')})`); await sleep(1800);
  await pq("[...document.querySelectorAll('.ssrow button')].find(b=>b.textContent==='Edit').click(); document.getElementById('sscode').value+='\\n// changed'; document.getElementById('sssave').click()"); await sleep(600);
  await ev(`${wcq}.reload()`); await sleep(1800);
  ok('editing the code switches it off', (await count()) === 0 && (await pq("document.querySelector('.ssrow input').checked")) === false);
  shot('v72-scripts');

  // -- zip a folder in the explorer
  const dir = await ev('global.__sb.downloads.dir'), top = path.join(dir, 'v72probe'), sub = path.join(top, 'inner');
  fs.rmSync(top, { recursive: true, force: true }); fs.mkdirSync(sub, { recursive: true }); fs.writeFileSync(path.join(sub, 'a.txt'), 'hello');
  await ev(`(() => { const d = global.__sb.downloads; d.items.set('v72', { id: 'v72', name: 'v72probe', path: ${JSON.stringify(top)}, host: 'x.test', url: '', link: '', samples: 0, total: 1, received: 1, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: Date.now(), endedAt: Date.now(), missing: false, isDir: true }); d._changed(true); })()`);
  await pq("showTab('downloads')"); await sleep(800);
  await ev(`global.__sb.panelWc().send('dl-explore', 'v72')`); await sleep(900);
  const zipRow = () => pq("document.querySelector('.exrow[data-name=\"inner\"] .exacts button[title=\"Zip folder\"], .exrow[data-name=\"inner\"] .exacts button[aria-label=\"Zip folder\"], .exrow[data-name=\"inner\"] .exacts button[data-tip=\"Zip folder\"]').click()");
  await zipRow(); await sleep(1500);
  const names = () => pq("[...document.querySelectorAll('.exrow')].map(r=>r.dataset.name)");
  ok('Zip folder leaves inner.zip in place of the folder (v75)', fs.existsSync(path.join(top, 'inner.zip')) && !fs.existsSync(sub) && (await names()).includes('inner.zip'), await names());
  fs.mkdirSync(sub, { recursive: true }); fs.writeFileSync(path.join(sub, 'a.txt'), 'hello'); const first = fs.readFileSync(path.join(top, 'inner.zip'));
  await pq("exRefresh('')"); await sleep(500); await zipRow(); await sleep(1500);
  ok('a second zip does not overwrite the first', (await names()).includes('inner (1).zip') && fs.readFileSync(path.join(top, 'inner.zip')).equals(first), await names());
  const list = require('child_process').execSync(`python3 -I -c "import zipfile,sys;print(zipfile.ZipFile(sys.argv[1]).namelist())" "${path.join(top, 'inner.zip')}"`).toString();
  ok('the folder is the top level inside the zip', list.includes('inner/a.txt'), list.trim());
  shot('v72-zip');
  fs.mkdirSync(sub, { recursive: true });
  const labels = await app.evaluate(async ({ Menu }) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.panelWc().executeJavaScript("sb.invoke('ex:menu','inner')"); Menu.buildFromTemplate = real; return got.map(x => x.label); });
  ok('the right-click menu of a folder offers Zip folder', labels.includes('Zip folder'), labels);
  await app.close(); srv.closeAllConnections(); srv.close(); other.closeAllConnections(); other.close(); fs.rmSync(top, { recursive: true, force: true }); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
