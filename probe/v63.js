// Real Electron (v63): header icon strip, wheel over collapsed avatars, delete-note hover icon with Undo. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v63.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1>probe page ' + q.url + '</h1>'); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb63-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow, screen }, a) => eval(a), f);
  const ui = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const shot = n => { try { require('child_process').execSync('import -window root /tmp/claude-0/shots/' + n + '.png'); } catch (e) {} };
  await sleep(3500);
  const wsId = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(url)})`); await sleep(2500);
  const names = []; for (let i = 0; i < 16; i++) names.push('Person ' + i);
  for (const name of names) { const s = await ev(`global.__sb.snapshot().sessions.filter(s => s.workspaceId === ${JSON.stringify(wsId)} && s.status === 'pending')[0]`); if (!s) break; await ev(`global.__sb.store.assign(${JSON.stringify(s.id)}, ${JSON.stringify(name)})`); await ev(`global.__sb.actions.openUnassigned(${JSON.stringify(wsId)})`); await sleep(500); }
  const last = await ev(`global.__sb.snapshot().sessions.find(s => s.label === 'Person 0').id`);
  await ev(`global.__sb.actions.selectSession(${JSON.stringify(last)})`); await sleep(2000);
  const nn = await ev(`global.__sb.store.addNote(${JSON.stringify(last)}, 'this page')`); await ev(`global.__sb.store.setNoteLink(${JSON.stringify(last)}, ${JSON.stringify(nn.id)}, ${JSON.stringify(url)})`);
  await ev(`global.__sb.win().focus()`);
  // collapse: expanded -> hidden -> collapsed
  const state = () => ui(`document.getElementById('accounts').dataset.state`);
  while ((await state()) !== 'collapsed') { await ui(`document.getElementById('accounts').click()`); await sleep(600); }
  const at = (x, y) => ev(`(() => { const b = global.__sb.win().getContentBounds(); screen.getCursorScreenPoint = () => ({ x: b.x + ${x}, y: b.y + ${y} }); })()`);
  const move = async (x, y) => { await at(x, y); await ev(`global.__sb.win().webContents.sendInputEvent({ type: 'mouseMove', x: ${x}, y: ${y} })`); await sleep(900); };
  // A. header strip
  const pos = await ui(`(()=>{const r=document.querySelector('#stab-accounts').getBoundingClientRect(); return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}})()`);
  await move(pos.x, pos.y);
  const info = await ev(`global.__sb.miniState()`);
  ok('header card is one row of icons coming out to the right', info && info.shown && info.bounds.width > 150 && info.bounds.height < 70, info && info.bounds);
  const rows = await ev(`global.__sb.miniWc().executeJavaScript("[...document.querySelectorAll('.hrow')].map(b => b.title + ':' + b.textContent.length)")`);
  ok('five icon buttons with tooltips and no text', rows.length === 5 && rows.every(r => r.endsWith(':0')), rows);
  shot('v63-headstrip');
  // B. wheel over a collapsed avatar
  await ev(`(() => { const b = global.__sb.win().getContentBounds(); screen.getCursorScreenPoint = () => ({ x: b.x + 30, y: b.y + 300 }); })()`);
  const rowPos = await ui(`(()=>{const r=[...document.querySelectorAll('#sidebar .acclist .item')][3].getBoundingClientRect(); return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}})()`);
  await move(rowPos.x, rowPos.y);
  const before = await ui(`document.querySelector('#sidebar .acclist').scrollTop`), mi = await ev(`global.__sb.miniState()`);
  ok('an avatar card is showing', mi && mi.shown);
  for (let i = 0; i < 3; i++) { await ev(`global.__sb.miniWc().sendInputEvent({ type: 'mouseWheel', x: 20, y: 20, deltaX: 0, deltaY: -120, canScroll: true })`); await sleep(250); }
  await sleep(500);
  const after = await ui(`document.querySelector('#sidebar .acclist').scrollTop`), listOverflow = await ui(`(()=>{const l=document.querySelector('#sidebar .acclist'); return l.scrollHeight - l.clientHeight})()`);
  ok('the wheel scrolls the accounts list', listOverflow > 0 && after > before, { before, after, listOverflow });
  const mi2 = await ev(`global.__sb.miniState()`); ok('a card is shown again for the row now under the pointer', mi2 && mi2.shown, mi2 && mi2.bounds);
  // C. delete note icon
  await ui(`document.getElementById('accounts').click()`); await sleep(500); while ((await state()) !== 'expanded') { await ui(`document.getElementById('accounts').click()`); await sleep(500); }
  await ev(`global.__sb.actions.selectSession(${JSON.stringify(last)})`); await sleep(1500);
  const pnState = await ui(`document.getElementById('pagenote').dataset.state || ''`);
  ok('the page-note button shows this page has a note', pnState === 'shown', pnState);
  const pb = await ui(`(()=>{const r=document.getElementById('pagenote').getBoundingClientRect(); return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}})()`);
  const op0 = await ui(`getComputedStyle(document.getElementById('pagenotedel')).opacity`);
  await move(pb.x, pb.y);
  const op1 = await ui(`getComputedStyle(document.getElementById('pagenotedel')).opacity`), box = await ui(`(()=>{const a=document.getElementById('pagenote').getBoundingClientRect(), d=document.getElementById('pagenotedel').getBoundingClientRect(); return {delRight: Math.round(d.right), noteLeft: Math.round(a.left), w: Math.round(d.width)}})()`);
  ok('the delete icon is hidden, then appears on hover to the left of the button', op0 === '0' && op1 === '1' && box.delRight <= box.noteLeft, { op0, op1, box });
  shot('v63-delnote');
  await ui(`document.getElementById('pagenotedel').click()`); await sleep(800);
  ok('delete removes the note', (await ev(`global.__sb.store.session(${JSON.stringify(last)}).notes.length`)) === 0);
  ok('a toast offers Undo', await ui(`!!document.querySelector('#toast.on .undo')`));
  await ui(`document.querySelector('#toast .undo').click()`); await sleep(800);
  ok('Undo puts the note back', (await ev(`global.__sb.store.session(${JSON.stringify(last)}).notes.length`)) === 1);
  await app.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
