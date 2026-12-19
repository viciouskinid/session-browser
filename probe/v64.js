// Real Electron (v64): the recorder box is a draggable overlay (not in the side panel), and "Zip again" on a folder row. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v64.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1>probe page</h1><input id=i><button id=b>go</button>'); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb64-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow, screen }, a) => eval(a), f);
  const ui = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const shot = n => { try { require('child_process').execSync('import -window root /tmp/claude-0/shots/' + n + '.png'); } catch (e) {} };
  await sleep(3500);
  const wsId = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(url)})`); await sleep(2500);
  const s0 = await ev(`global.__sb.snapshot().sessions.filter(s => s.workspaceId === ${JSON.stringify(wsId)} && s.status === 'pending')[0]`);
  await ev(`global.__sb.store.assign(${JSON.stringify(s0.id)}, 'Rec Person')`); await ev(`global.__sb.actions.selectSession(${JSON.stringify(s0.id)})`); await sleep(2000);
  await ev(`global.__sb.win().focus()`);
  // ---- recorder
  ok('no recorder box before recording', !(await ev(`global.__sb.recState()`)) || !(await ev(`global.__sb.recState()`)).shown);
  await ui(`sb.invoke('task:recstart', ${JSON.stringify(s0.id)}, true)`); await sleep(2500);
  const st = await ev(`global.__sb.recState()`);
  ok('while recording, the box is a view over the page, top right', st && st.shown && st.bounds.width === 352 && st.bounds.y >= 80 && st.bounds.x > 600, st);
  const inPanel = await ui(`!!document.querySelector('#sidebar .recbar')`); ok('and it is not in the accounts side panel', inPanel === false);
  const txt = await ev(`global.__sb.recWc().executeJavaScript("document.getElementById('title').textContent + '|' + document.getElementById('msg').textContent + '|' + (document.getElementById('add').hidden ? 'hidden' : 'add')")`);
  ok('it shows the state and the add-text controls while picking', /^Picking Rec Person\|0 steps/.test(txt) && txt.endsWith('|add'), txt);
  shot('v64-recorder');
  // drag by the grip with real input events
  const g = await ev(`global.__sb.recWc().executeJavaScript("(()=>{const r=document.getElementById('grip').getBoundingClientRect(); return {x:Math.round(r.left+40), y:Math.round(r.top+r.height/2)}})()")`);
  const cb = await ev(`global.__sb.win().getContentBounds()`);
  const cur = (dx, dy) => ev(`(() => { const b = global.__sb.win().getContentBounds(); screen.getCursorScreenPoint = () => ({ x: b.x + ${st.bounds.x + g.x} + (${dx}), y: b.y + ${st.bounds.y + g.y} + (${dy}) }); })()`);
  const sendRec = o => ev(`global.__sb.recWc().sendInputEvent(${JSON.stringify(o)})`);
  await cur(0, 0); await sendRec({ type: 'mouseDown', x: g.x, y: g.y, button: 'left', clickCount: 1, modifiers: ['leftButtonDown'] }); await sleep(100);
  for (let i = 1; i <= 6; i++) { await cur(-i * 40, i * 30); await sendRec({ type: 'mouseMove', x: g.x, y: g.y, button: 'left', modifiers: ['leftButtonDown'] }); await sleep(120); }
  await sendRec({ type: 'mouseUp', x: g.x, y: g.y, button: 'left', clickCount: 1 }); await sleep(600);
  const st2 = await ev(`global.__sb.recState()`);
  ok('dragging the grip moves the box', st2.bounds.x < st.bounds.x - 100 && st2.bounds.y > st.bounds.y + 80, { from: st.bounds, to: st2.bounds });
  ok('the position is remembered', (await ev(`global.__sb.store.data.ui.recX`)) === st2.bounds.x && (await ev(`global.__sb.store.data.ui.recY`)) === st2.bounds.y);
  await ev(`global.__sb.recWc().executeJavaScript("document.getElementById('grip').focus()")`);
  await ev(`global.__sb.recWc().sendInputEvent({ type: 'keyDown', keyCode: 'Right' })`); await ev(`global.__sb.recWc().sendInputEvent({ type: 'keyUp', keyCode: 'Right' })`); await sleep(500);
  const st3 = await ev(`global.__sb.recState()`); ok('the arrow keys move it too', st3.bounds.x === st2.bounds.x + 12, { before: st2.bounds.x, after: st3.bounds.x });
  // stop from the box
  await ev(`global.__sb.recWc().executeJavaScript("document.getElementById('stop').click()")`); await sleep(1200);
  const st4 = await ev(`global.__sb.recState()`); ok('Stop closes the box', !st4.shown);
  // ---- zip again
  const dl = await ev(`global.__sb.downloads.dir`); for (const f of fs.existsSync(dl) ? fs.readdirSync(dl) : []) if (/^proj/.test(f)) fs.rmSync(path.join(dl, f), { recursive: true, force: true });   // earlier runs
  fs.mkdirSync(path.join(dl, 'proj', 'sub'), { recursive: true }); fs.writeFileSync(path.join(dl, 'proj', 'a.txt'), 'hello '.repeat(500)); fs.writeFileSync(path.join(dl, 'proj', 'sub', 'b.txt'), 'b');
  const id = await ev(`(() => { const d = global.__sb.downloads, id = ${JSON.stringify(require('crypto').randomUUID())}; const r = { id, name: 'proj', path: ${JSON.stringify(path.join(dl, 'proj'))}, host: 'x.test', url: '', link: '', samples: 0, total: 10, received: 10, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: Date.now(), endedAt: Date.now(), missing: false, isDir: true, extractedFrom: 'proj.zip' }; d.items.set(id, r); d._changed(true); return id; })()`);
  await ev(`global.__sb.win().webContents.executeJavaScript("sb.invoke('dl:toggle')")`); await sleep(1500);
  const btn = await ev(`global.__sb.panelWc().executeJavaScript("(()=>{const b=[...document.querySelectorAll('.dl .acts button')].find(x=>/Zip this folder again/.test(x.title)); return b ? b.title : 'none'})()")`);
  ok('the folder row has a Zip again button', /Zip this folder again/.test(btn), btn);
  shot('v64-zipagain');
  await ev(`global.__sb.panelWc().executeJavaScript("[...document.querySelectorAll('.dl .acts button')].find(x=>/Zip this folder again/.test(x.title)).click()")`); await sleep(2500);
  ok('proj.zip exists beside the folder and the folder is kept', fs.existsSync(path.join(dl, 'proj.zip')) && fs.existsSync(path.join(dl, 'proj', 'a.txt')), fs.readdirSync(dl));
  try { require('child_process').execSync(`unzip -tq ${JSON.stringify(path.join(dl, 'proj.zip'))}`); ok('unzip accepts it', true); } catch (e) { ok('unzip accepts it', false, String(e.stdout)); }
  const names = await ev(`global.__sb.downloads.payload().items.map(i => i.name + (i.isZip ? ':zip' : i.isDir ? ':dir' : ''))`);
  ok('it is listed as a zip download row', names.includes('proj.zip:zip') && names.includes('proj:dir'), names);
  await ev(`global.__sb.panelWc().executeJavaScript("[...document.querySelectorAll('.dl .acts button')].find(x=>/Zip this folder again/.test(x.title)).click()")`); await sleep(2500);
  ok('a second press never overwrites: proj (1).zip', fs.existsSync(path.join(dl, 'proj (1).zip')), fs.readdirSync(dl));
  await app.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
