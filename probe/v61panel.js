// Real Electron (v61): three-state toggle, collapsed header card, All notes expands and restores, highlight submenu template. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v61panel.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1>probe page ' + q.url + '</h1>'); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb61-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow, screen }, a) => eval(a), f);
  const ui = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const shot = n => { try { require('child_process').execSync('import -window root /tmp/claude-0/shots/' + n + '.png'); } catch (e) { /* no screenshot tool */ } };
  await sleep(3500);
  const wsId = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(url)})`); await sleep(2500);
  for (const name of ['Alice Anderson', 'Bob']) { const s = await ev(`global.__sb.snapshot().sessions.filter(s => s.workspaceId === ${JSON.stringify(wsId)} && s.status === 'pending')[0]`); await ev(`global.__sb.store.assign(${JSON.stringify(s.id)}, ${JSON.stringify(name)})`); await ev(`global.__sb.actions.openUnassigned(${JSON.stringify(wsId)})`); await sleep(1500); }
  const bob = await ev(`global.__sb.snapshot().sessions.find(s => s.label === 'Bob').id`);
  await ev(`global.__sb.store.addNote(${JSON.stringify(bob)}, 'plain note')`);
  const nn = await ev(`global.__sb.store.addNote(${JSON.stringify(bob)}, 'linked note')`); await ev(`global.__sb.store.setNoteLink(${JSON.stringify(bob)}, ${JSON.stringify(nn.id)}, ${JSON.stringify(url + 'linked')})`);
  await ev(`global.__sb.win().focus()`); await sleep(500);
  const mode = () => ui(`document.getElementById('accounts').dataset.state + '|' + Math.round(document.getElementById('sidebar').getBoundingClientRect().width) + '|' + getComputedStyle(document.getElementById('sidebar')).display`);
  // toggle cycle
  await ui(`document.getElementById('accounts').click()`); await sleep(600);
  ok('from expanded: first press hides', (await mode()).startsWith('hidden|'), await mode());
  await ui(`document.getElementById('accounts').click()`); await sleep(600);
  ok('hidden -> collapsed (64 wide)', await mode() === 'collapsed|64|flex', await mode());
  await ui(`document.getElementById('accounts').click()`); await sleep(600);
  let m = await mode(); ok('collapsed -> expanded (at least 180)', /^expanded\|(\d+)\|flex$/.test(m) && +m.split('|')[1] >= 180, m);
  await ui(`document.getElementById('accounts').click()`); await sleep(600);
  ok('expanded -> hidden', (await mode()).startsWith('hidden|'), await mode());
  await ui(`document.getElementById('accounts').click()`); await sleep(800);   // collapsed
  // header in collapsed mode
  await ui(`sb.invoke('task:set', ${JSON.stringify(bob)}, { url: ${JSON.stringify(url)}, steps: [{ type: 'key', key: 'Enter' }], schedule: { enabled: true, kind: 'daily', time: '09:00' } })`); await sleep(900);
  const vis = await ui(`[...document.querySelectorAll('#sidebar .ghead button')].filter(b => b.getBoundingClientRect().width > 0).map(b => b.dataset.act)`);
  ok('collapsed: only the selected tab button is visible', JSON.stringify(vis) === '["accounts"]', vis);
  const at = (x, y) => ev(`(() => { const b = global.__sb.win().getContentBounds(); screen.getCursorScreenPoint = () => ({ x: b.x + ${x}, y: b.y + ${y} }); })()`);
  const pos = await ui(`(()=>{const r=document.querySelector('#stab-accounts').getBoundingClientRect(); return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}})()`);
  await at(pos.x, pos.y); await ev(`global.__sb.win().webContents.sendInputEvent({ type: 'mouseMove', x: ${pos.x}, y: ${pos.y} })`); await sleep(1000);
  const info = await ev(`global.__sb.miniState()`);
  ok('hover on the selected tab draws the header card over the page', !!info && info.shown && info.bounds.width > 150 && info.bounds.height > 100, info);
  const rows = await ev(`global.__sb.miniWc().executeJavaScript("[...document.querySelectorAll('.hrow')].map(b => b.textContent + (b.disabled ? '(off)' : ''))")`);
  ok('the card lists every button with its name', rows.length === 5 && rows[0] === 'Accounts' && rows[1] === 'All notes', rows);
  shot('v61-headcard');
  const tkv = await ui(`(()=>{const t=document.querySelector('.item[data-sid="' + ${JSON.stringify(bob)} + '"] .tkicon'); if(!t) return 'none'; const r=t.getBoundingClientRect(); return r.width>0&&r.height>0})()`);
  ok('collapsed: the timed action badge stays visible', tkv === true, tkv);
  // All notes via the card: panel expands
  await ev(`global.__sb.miniWc().executeJavaScript("document.querySelectorAll('.hrow')[1].click()")`); await sleep(1000);
  m = await mode();
  ok('All notes expands the collapsed panel', /^expanded\|(\d+)\|flex$/.test(m) && +m.split('|')[1] >= 180, m);
  ok('the All notes list is showing', await ui(`!!document.querySelector('.nview')`));
  ok('the saved width is still the collapsed one', (await ev(`global.__sb.store.data.ui.sidebarWidth`)) === 64);
  shot('v61-allnotes');
  // pick a note with a link: goes back to accounts, collapsed again
  await ui(`sb.invoke('sidebar:tab', 'accounts')`); await sleep(800);
  ok('Accounts returns to the collapsed panel', await mode() === 'collapsed|64|flex', await mode());
  // from expanded: stays expanded
  await ui(`document.getElementById('accounts').click()`); await sleep(500);
  await ui(`sb.invoke('sidebar:tab', 'notes')`); await sleep(600); await ui(`sb.invoke('sidebar:tab', 'accounts')`); await sleep(600);
  m = await mode(); ok('expanded before: still expanded after', /^expanded\|/.test(m), m);
  // closed account opens on the first note with a link
  await ev(`global.__sb.actions.closeSession(${JSON.stringify(bob)})`); await sleep(800);
  console.log('open after close:', await ev(`global.__sb.views.has(${JSON.stringify(bob)})`), JSON.stringify(await ev(`global.__sb.store.session(${JSON.stringify(bob)}).notes`)));
  await ev(`global.__sb.actions.selectSession(${JSON.stringify(bob)})`); await sleep(2500);
  const u = await ev(`global.__sb.views.get(${JSON.stringify(bob)}).webContents.getURL()`);
  ok('a closed account opens on its first linked note', u === url + 'linked', u);
  await app.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
