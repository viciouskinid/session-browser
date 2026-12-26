// Real Electron (v76): clicking an account's avatar goes to the tab's address; clicking its name does not.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>t</title><p>' + q.url); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb76-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const uq = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/')}, { fresh: true })`); await sleep(2500);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  await ev(`global.__sb.actions.assignSession(${JSON.stringify(sid)}, 'Pat')`); await sleep(1500);
  const home = await ev(`global.__sb.store.workspace(${JSON.stringify(ws)}).startUrl`);
  const wc = `global.__sb.views.get(${JSON.stringify(sid)}).webContents`, at = () => ev(`${wc}.getURL()`);
  const deep = async () => { await ev(`${wc}.loadURL(${JSON.stringify(origin + '/deep/chat')})`); await sleep(900); };
  const row = `document.querySelector('.item[data-sid="${sid}"]')`;
  await deep(); await uq(`${row}.querySelector('.label').click()`); await sleep(900);
  ok('clicking the name stays on the page', (await at()) === origin + '/deep/chat', await at());
  await uq(`${row}.querySelector('.avatar').click()`); await sleep(1200);
  ok('clicking the avatar goes to the tab address', (await at()) === home && home === origin + '/', [await at(), home]);
  ok('the avatar says where it goes', (await uq(`${row}.querySelector('.av').title`)) === 'Go to ' + home);
  // a closed account opens at the tab address too
  await deep(); await ev(`global.__sb.actions.closeSession(${JSON.stringify(sid)})`); await sleep(900);
  await uq(`${row}.querySelector('.avatar').click()`); await sleep(2000);
  ok('a closed account opens at the tab address', (await at()) === home, await at());
  // collapsed column: the card drawn over the row
  await deep(); await ev(`global.__sb.store.setSettings({ sidebarWidth: 64 })`); await ev(`global.__sb.actions.selectSession(${JSON.stringify(sid)})`); await sleep(900);
  const hover = async () => { await uq(`${row}.querySelector('.line').dispatchEvent(new MouseEvent('mouseenter'))`); await sleep(900); };
  const card = s => ev(`global.__sb.miniWc().executeJavaScript(${JSON.stringify(s)})`);
  const mini = await uq(`document.body.classList.contains('sbmini')`);
  if (mini) {
    await hover(); await card(`document.getElementById('label').click()`); await sleep(1000);
    ok('collapsed: the name stays on the page', (await at()) === origin + '/deep/chat', await at());
    await hover(); await card(`document.getElementById('avatar').click()`); await sleep(1200);
    ok('collapsed: the avatar goes to the tab address', (await at()) === home, await at());
  } else ok('the column collapsed for the test', false);
  await app.close(); srv.closeAllConnections(); srv.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
