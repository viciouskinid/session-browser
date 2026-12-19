// Real Electron (v62): a second download with the same name offers "Rename existing?" and the swap works. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v62dl.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let n = 0; const srv = http.createServer((q, r) => { n++; r.setHeader('content-type', 'application/octet-stream'); r.setHeader('content-disposition', 'attachment; filename="clash.txt"'); r.end('body ' + n); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/f`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb62-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  await sleep(3500);
  await ev(`global.__sb.downloads.attach(global.__sb.win().webContents.session)`);   // the app attaches the account sessions; this uses the window's own
  await ev(`global.__sb.win().webContents.executeJavaScript("sb.invoke('dl:toggle')")`); await sleep(1500);
  for (let i = 0; i < 2; i++) { await ev(`global.__sb.win().webContents.session.downloadURL(${JSON.stringify(url)})`); await sleep(2000); }
  const dir = await ev(`global.__sb.downloads.dir`);
  ok('two files exist (the second was numbered)', fs.existsSync(path.join(dir, 'clash.txt')) && fs.existsSync(path.join(dir, 'clash (1).txt')), fs.readdirSync(dir));
  const items = await ev(`global.__sb.downloads.payload().items.map(i => ({ name: i.name, wanted: i.wanted }))`);
  ok('only the numbered one offers its wanted name', items.some(i => i.name === 'clash (1).txt' && i.wanted === 'clash.txt') && items.filter(i => i.wanted).length === 1, items);
  const pw = () => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify("[...document.querySelectorAll('.dl')].map(d => d.textContent)")})`).catch(() => null);
  let rows = await pw(); ok('panel reachable', Array.isArray(rows), rows);
  if (!Array.isArray(rows)) { await app.close(); srv.close(); return; }
  const txt = await ev(`global.__sb.panelWc().executeJavaScript("(()=>{const b=document.querySelector('.swap'); return b ? b.textContent + '|' + (document.querySelector('.clash')||{}).textContent : 'none'})()")`);
  ok('the row shows File exists and Rename existing?', txt === 'Rename existing?|File exists', txt);
  try { require('child_process').execSync('import -window root /tmp/claude-0/shots/v62-clash.png'); } catch (e) {}
  await ev(`global.__sb.panelWc().executeJavaScript("document.querySelector('.swap').click()")`); await sleep(1200);
  ok('after the swap the new file has the plain name and the old one is numbered', fs.readFileSync(path.join(dir, 'clash.txt'), 'utf8') === 'body 2' && fs.readFileSync(path.join(dir, 'clash (1).txt'), 'utf8') === 'body 1', fs.readdirSync(dir));
  const after = await ev(`global.__sb.panelWc().executeJavaScript("!!document.querySelector('.swap')")`); ok('the offer is gone after the swap', after === false);
  await app.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
