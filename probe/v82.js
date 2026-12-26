// Real Electron (v82): unzip follows "rename the existing one"; a refused rename shows Retry and Keep as is in the panel.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb82-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  await sleep(3500);
  const dir = await ev('global.__sb.downloads.dir');
  const src = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb82s-')), 'pack'); fs.mkdirSync(src); fs.writeFileSync(path.join(src, 'a.txt'), 'new');
  fs.mkdirSync(path.join(dir, 'pack'), { recursive: true }); fs.writeFileSync(path.join(dir, 'pack', 'a.txt'), 'old');
  cp.execFileSync('zip', ['-qr', path.join(dir, 'pack.zip'), 'pack'], { cwd: path.dirname(src) });
  const id = (await ev(`(() => { const d = global.__sb.downloads; d.store.data.ui.autoRenameExisting = true; return d.addFile(${JSON.stringify(path.join(dir, 'pack.zip'))}, 1); })()`)).id;
  // the existing folder is "open": its rename is refused
  await ev(`(() => { const fs = process.mainModule.require('fs'); global.__real = fs.renameSync; fs.renameSync = (a, b) => { if (a === ${JSON.stringify(path.join(dir, 'pack'))}) throw new Error('EPERM'); return global.__real(a, b); }; })()`);
  await ev("global.__sb.win().webContents.executeJavaScript(\"sb.invoke('side:tab','downloads')\")"); await sleep(1000);
  await pq(`sb.invoke('dl:extract', ${JSON.stringify(id)})`); await sleep(1500);
  const text = () => pq("(document.querySelector('.blocked') || {}).textContent || ''");
  ok('the row says it may be open, with Retry and Keep as is', /open in another program.*Retry.*Keep as is/.test(await text()), await text());
  try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); cp.execSync('import -window root /tmp/claude-0/shots/v82-blocked.png'); } catch {}
  await pq("document.querySelector('.retry').click()"); await sleep(1000);
  ok('Retry while still open keeps the message', /Retry/.test(await text()));
  await ev(`(() => { process.mainModule.require('fs').renameSync = global.__real; })()`);
  await pq("document.querySelector('.retry').click()"); await sleep(1200);
  ok('Retry after closing swaps the names', (await text()) === '' && fs.readFileSync(path.join(dir, 'pack', 'a.txt'), 'utf8') === 'new' && fs.readFileSync(path.join(dir, 'pack (1)', 'a.txt'), 'utf8') === 'old');
  ok('the row offers Revert', /Revert/.test(await pq("document.querySelector('.dl').textContent")), await pq("document.querySelector('.dl').textContent"));
  await app.close().catch(() => {}); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
