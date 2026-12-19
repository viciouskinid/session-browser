// Real Electron (v67): extracting a zip does not open anything by itself; pressing it again (already extracted) opens the folder.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb67z-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  await sleep(3500);
  const dl = await ev(`global.__sb.downloads.dir`); fs.mkdirSync(dl, { recursive: true });
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'z67-')); fs.mkdirSync(path.join(src, 'zz')); fs.writeFileSync(path.join(src, 'zz', 'a.txt'), 'a');
  const zip = path.join(dl, 'zz67.zip'); fs.rmSync(zip, { force: true }); fs.rmSync(path.join(dl, 'zz67'), { recursive: true, force: true }); cp.execFileSync('zip', ['-qr', zip, 'zz'], { cwd: src });
  await app.evaluate(({ shell }) => { global.__opened = []; shell.openPath = async p => { global.__opened.push(p); return ''; }; });
  await ev(`global.__sb.win().webContents.executeJavaScript("sb.invoke('dl:toggle')")`); await sleep(1200);
  const id = require('crypto').randomUUID();
  await ev(`(() => { const d = global.__sb.downloads; d.items.set(${JSON.stringify(id)}, { id: ${JSON.stringify(id)}, name: 'zz67.zip', path: ${JSON.stringify(zip)}, host: 'x.test', url: '', link: '', samples: 0, total: 10, received: 10, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: Date.now(), endedAt: Date.now(), missing: false }); d._changed(true); })()`); await sleep(600);
  const r1 = await pq(`sb.invoke('dl:extract', ${JSON.stringify(id)})`); await sleep(2500);
  const o1 = await app.evaluate(() => global.__opened); const row = await ev(`(() => { const r = global.__sb.downloads.items.get(${JSON.stringify(id)}); return r && { dir: r.extractedDir, isDir: !!r.isDir }; })()`);
  ok('extracting did not open anything', r1.ok !== false && o1.length === 0 && row && fs.existsSync(row.dir), { opened: o1, row });
  const r2 = await pq(`sb.invoke('dl:extract', ${JSON.stringify(id)})`); await sleep(1500);
  const o2 = await app.evaluate(() => global.__opened); ok('pressing it again (already extracted) opens the folder', o2.length === 1 && o2[0] === row.dir, o2);
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
