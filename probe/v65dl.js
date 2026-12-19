// Real Electron (v65): with the setting on, a same-name download takes the plain name and the row says "Renamed existing" + Revert. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v65dl.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let n = 0; const srv = http.createServer((q, r) => { n++; r.setHeader('content-type', 'application/octet-stream'); r.setHeader('content-disposition', 'attachment; filename="auto.txt"'); r.end('body ' + n); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/f`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb65-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  await sleep(3500);
  await ev(`global.__sb.store.setSettings({ autoRenameExisting: true })`);
  await ev(`global.__sb.downloads.attach(global.__sb.win().webContents.session)`);
  await ev(`global.__sb.win().webContents.executeJavaScript("sb.invoke('dl:toggle')")`); await sleep(1500);
  for (let i = 0; i < 2; i++) { await ev(`global.__sb.win().webContents.session.downloadURL(${JSON.stringify(url)})`); await sleep(2000); }
  const dir = await ev(`global.__sb.downloads.dir`);
  ok('second download took the plain name, first became (1)', fs.readFileSync(path.join(dir, 'auto.txt'), 'utf8') === 'body 2' && fs.readFileSync(path.join(dir, 'auto (1).txt'), 'utf8') === 'body 1', fs.readdirSync(dir));
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const txt = await pq("(()=>{const b=document.querySelector('.swap'); return b ? b.textContent + '|' + (document.querySelector('.clash')||{}).textContent : 'none'})()");
  ok('row shows Renamed existing and Revert', txt === 'Revert|Renamed existing', txt);
  try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); require('child_process').execSync('import -window root /tmp/claude-0/shots/v65-auto.png'); } catch (e) {}
  await pq("document.querySelector('.swap').click()"); await sleep(1200);
  ok('Revert put the names back', fs.readFileSync(path.join(dir, 'auto.txt'), 'utf8') === 'body 1' && fs.readFileSync(path.join(dir, 'auto (1).txt'), 'utf8') === 'body 2');
  ok('the offer is gone', (await pq("!!document.querySelector('.swap')")) === false);
  await app.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
