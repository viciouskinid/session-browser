// Real Electron: copy a date on a page in the app; the card offers to update the timed action; Update changes it. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a node probe/clipdate.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1>probe</h1>'); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sbclip-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ clipboard }, a) => eval(a), f);
  const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  await sleep(3500);
  const wsId = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(url)})`); await sleep(3000);
  const sid = await ev(`global.__sb.snapshot().sessions.find(s => s.workspaceId === ${JSON.stringify(wsId)}).id`);
  await ev(`global.__sb.store.assign(${JSON.stringify(sid)}, 'Me')`);
  await ev(`global.__sb.store.setTask(${JSON.stringify(sid)}, { steps: [{ type: 'wait', seconds: 1 }], schedule: { kind: 'daily', time: '09:00', enabled: true, lastKey: '' }, url: null, log: [] })`);
  await ev(`global.__sb.win().focus()`); await sleep(500);
  const card = () => ev(`global.__sb.win().webContents.executeJavaScript("(()=>{const c=document.querySelector('#cliptime');return c&&!c.hidden?c.textContent:null})()")`);
  await ev(`clipboard.writeText('Sale ends 20 Dec 2026, 6:30 PM sharp')`); await sleep(2500);
  console.log('diag', JSON.stringify(await ev(`({focused: global.__sb.win().isFocused(), st: global.__sb.store.session(${JSON.stringify(sid)}).status, ui: global.__sb.store.data.ui.clipTime, clip: clipboard.readText()})`)));
  const txt = await card(); ok('card offers the update', !!txt && /Update the timed action/.test(txt) && /on this page/.test(txt), txt);
  await ev(`global.__sb.win().webContents.executeJavaScript("[...document.querySelectorAll('#cliptime button')].find(b=>b.textContent==='Update').click()")`); await sleep(1200);
  const t = await ev(`global.__sb.store.session(${JSON.stringify(sid)}).task`);
  ok('timed action moved', t.schedule.kind === 'once' && t.schedule.date === '2026-12-20' && t.schedule.time === '18:30' && t.url === url && t.steps.length === 1, t);
  await ev(`clipboard.writeText('Doors open at 7:45 PM')`); await sleep(2500);
  const t2 = await card(); ok('a time alone still gets the v53 card', !!t2 && /Time found/.test(t2), t2);
  await ev(`global.__sb.store.setTask(${JSON.stringify(sid)}, null)`);
  await ev(`clipboard.writeText('Closes 21 Dec 2026')`); await sleep(2500);
  const t3 = await card(); ok('a date with no timed action offers to set one', !!t3 && /Set a timed action/.test(t3), t3);
  await app.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
