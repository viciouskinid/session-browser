// Real Electron (v68): "Copy contents" in the explorer's right-click menu (the native menu is captured, then its click is run).
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb68p-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  await sleep(3500);
  const root = path.join(await ev(`global.__sb.downloads.dir`), 'v68dir'); fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
  const body = '# Title\n' + 'line é\n'.repeat(60000); fs.writeFileSync(path.join(root, 'big.md'), body); fs.writeFileSync(path.join(root, 'p.png'), require('../src/swatch').dot('#2d7ff9'));
  await ev(`global.__sb.win().webContents.executeJavaScript("sb.invoke('dl:toggle')")`); await sleep(1500);
  const id = require('crypto').randomUUID();
  await ev(`(() => { const d = global.__sb.downloads; d.items.set(${JSON.stringify(id)}, { id: ${JSON.stringify(id)}, name: 'v68dir', path: ${JSON.stringify(root)}, host: 'x.test', url: '', link: '', samples: 0, total: 1, received: 1, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: Date.now(), endedAt: Date.now(), missing: false, isDir: true }); d._changed(true); })()`); await sleep(600);
  await ev(`global.__sb.panelWc().send('dl-explore', ${JSON.stringify(id)})`); await sleep(900);
  await app.evaluate(({ Menu }) => { Menu.buildFromTemplate = t => { global.__menu = t; return { popup() {} }; }; });
  const menuFor = async name => { await pq(`document.querySelector('.exrow[data-name="${name}"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`); await sleep(400); return app.evaluate(() => global.__menu.map(i => i.label)); };
  ok('a picture has no Copy contents', !(await menuFor('p.png')).includes('Copy contents'));
  ok('a folder has no Copy contents', !(await menuFor('sub')).includes('Copy contents'));
  ok('a markdown file has Copy contents', (await menuFor('big.md')).includes('Copy contents'));
  await app.evaluate(() => global.__menu.find(i => i.label === 'Copy contents').click()); await sleep(500);
  const clip = await app.evaluate(async ({ clipboard }) => clipboard.readText());
  ok('the whole file is on the clipboard (more than the viewer shows)', clip === body, { got: clip.length, want: body.length });
  ok('the panel says so', /Copied the text\./.test(await pq('document.body.innerText')));
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
