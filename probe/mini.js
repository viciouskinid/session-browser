// Real Electron: the accounts panel collapses to avatars; hovering a row draws it grown over the page; no device-mode window. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/mini.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1>probe page</h1>'); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sbmini-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow, screen }, a) => eval(a), f);
  const ui = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  await sleep(3500);
  const wsId = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(url)})`); await sleep(2500);
  for (const name of ['Alice Anderson', 'Bob']) { const s = await ev(`global.__sb.snapshot().sessions.filter(s => s.workspaceId === ${JSON.stringify(wsId)} && s.status === 'pending')[0]`); await ev(`global.__sb.store.assign(${JSON.stringify(s.id)}, ${JSON.stringify(name)})`); await ev(`global.__sb.actions.openUnassigned(${JSON.stringify(wsId)})`); await sleep(1500); }
  await ev(`global.__sb.win().focus()`); await sleep(500);
  const sizes = () => ui(`(()=>{const a=document.querySelector('.item.un .avatar').getBoundingClientRect(), b=document.querySelector('.item[data-sid] .avatar').getBoundingClientRect(); return {un:[Math.round(a.width),Math.round(a.height)], acct:[Math.round(b.width),Math.round(b.height)]}})()`);
  const sz = await sizes(); ok('the unassigned avatar is the same size as an account avatar', JSON.stringify(sz.un) === JSON.stringify(sz.acct), sz);
  // collapse
  await ui(`sb.invoke('layout:sidebar', 120, true)`); await sleep(800);
  let w = await ui(`document.body.classList.contains('sbmini') + '|' + Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`);
  ok('dragging narrower than 140 snaps to the 64 px avatar column', w === 'true|64', w);
  const vis = await ui(`(()=>{const t=document.querySelector('.item[data-sid] .text'); const r=t.getBoundingClientRect(); return {w:r.width,h:r.height}})()`);
  ok('names are not drawn in the column', vis.w <= 1 && vis.h <= 1, vis);
  // hover the first account
  const pos = await ui(`(()=>{const r=document.querySelector('.item[data-sid] .avatar').getBoundingClientRect(); return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}})()`);
  // the real pointer cannot be moved here, so the app's "where is the pointer" answer is set by hand, as is the page's mouse event
  const at = (x, y) => ev(`(() => { const b = global.__sb.win().getContentBounds(); screen.getCursorScreenPoint = () => ({ x: b.x + ${x}, y: b.y + ${y} }); })()`);
  await at(pos.x, pos.y);
  await ev(`global.__sb.win().webContents.sendInputEvent({ type: 'mouseMove', x: ${pos.x}, y: ${pos.y} })`); await sleep(900);
  const info = await ev(`(() => { const m = BrowserWindow.getAllWindows(); return global.__sb.miniState && global.__sb.miniState(); })()`);
  ok('hover draws the row grown over the page', !!info && info.shown && info.bounds.width > 120 && info.bounds.x === 0, info);
  try { require('child_process').execSync('import -window root /tmp/mini-hover.png'); } catch (e) { /* no screenshot tool */ }
  const txt = await ev(`global.__sb.miniWc().executeJavaScript("document.getElementById('label').textContent + '|' + document.getElementById('avatar').textContent")`);
  ok('the overlay shows that account', /Alice Anderson\|A/.test(txt), txt);
  // click selects
  await ev(`global.__sb.miniWc().executeJavaScript("document.getElementById('card').click()")`); await sleep(1200);
  const sel = await ev(`global.__sb.snapshot().sessions.find(s => s.id === global.__sb.store.workspace(${JSON.stringify(wsId)}).lastSessionId).label`);
  ok('clicking the overlay selects the account', sel === 'Alice Anderson', sel);
  // pointer leaves: overlay goes
  await at(700, 400); await ev(`global.__sb.win().webContents.sendInputEvent({ type: 'mouseMove', x: 700, y: 400 })`); await sleep(900);
  ok('moving away hides it', !(await ev(`global.__sb.miniState().shown`)));
  // back to full width
  await ui(`sb.invoke('layout:sidebar', 260, true)`); await sleep(800);
  w = await ui(`document.body.classList.contains('sbmini') + '|' + Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`);
  ok('wider than 180 is the full list again', w === 'false|260', w);
  // devtools: no extra window at all
  await ev(`global.__sb.toggleConsole()`); await sleep(4000);
  ok('opening the console makes no second window', (await ev(`BrowserWindow.getAllWindows().length`)) === 1, await ev(`BrowserWindow.getAllWindows().map(w => w.getTitle())`));
  await app.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
