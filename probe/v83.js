// Real Electron (v83): the Highlight panel has three columns and sets the colour; an identical download is linked, not copied.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), cp = require('child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => {
    if (q.url.startsWith('/file')) { r.setHeader('content-disposition', 'attachment; filename="report.bin"'); r.setHeader('content-type', 'application/octet-stream'); return r.end(Buffer.alloc(q.url === '/file-big' ? 9 * 1048576 : 4000, 7)); }
    r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>t</title><p>page');
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb81-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin)}, { fresh: true })`); await sleep(2500);
  const id = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  // the menu item, then the panel
  const openPanel = () => app.evaluate(async ({ Menu }, sid) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript(`sb.invoke('ctx:account', ${JSON.stringify(sid)})`); Menu.buildFromTemplate = real; const it = got.find(x => x.label === 'Highlight'); global.__hm = it && it.submenu; if (it) it.submenu.find(x => x.label === 'Colour picker…').click(); return got.map(x => x.label).filter(Boolean); }, id);
  await ev(`global.__sb.store.data.sessions && 0`).catch(() => {});
  await ev(`(() => { const s = global.__sb.store.session(${JSON.stringify(id)}); s.status = 'assigned'; s.label = s.label || 'me'; })()`);
  const labels = await openPanel(); await sleep(1500);
  const sub = () => ev(`(global.__hm || []).map(x => [x.label, x.enabled !== false])`);
  ok('Highlight has a submenu; Clear is greyed with nothing to clear', labels.includes('Highlight') && JSON.stringify(await sub()) === '[["Clear highlight",false],["Colour picker…",true]]', await sub());
  const panel = s => app.evaluate(async ({ BrowserWindow }, code) => { const b = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('highlight.html')); return b ? b.webContents.executeJavaScript(code) : null; }, s);
  const cols = () => panel("[...document.querySelectorAll('.col')].map(c => [c.querySelector('h2').textContent, c.querySelectorAll('.row').length])");
  ok('five columns, Recent first and empty', JSON.stringify(await cols()) === '[["Recent",0],["Standard",8],["Pastel",8],["More",14],["Neon",14]]', await cols());
  const fit = await panel("[innerWidth, Math.ceil(document.getElementById('box').getBoundingClientRect().width), innerHeight, Math.ceil(document.getElementById('box').getBoundingClientRect().height)]");
  ok('the whole panel fits its window', fit[0] >= fit[1] && fit[2] >= fit[3], fit);
  const colour = () => ev(`(global.__sb.store.session(${JSON.stringify(id)}).alarm || {}).color || null`);
  const pick = async hex => { await panel(`document.querySelector('[data-hex="${hex}"]').click(); 1`).catch(() => {}); await sleep(900); };
  await pick('#39ff14');
  ok('picking a neon colours the account and closes the panel', (await colour()) === '#39ff14' && (await panel('1')) === null, await colour());
  await openPanel(); await sleep(1500);
  await pick('#f4a9a8'); await openPanel(); await sleep(1500);
  const recent = await panel("[...document.querySelector('.col').querySelectorAll('.row')].map(r => r.textContent.replace('✓',''))");
  ok('Recent lists what was used, newest first', JSON.stringify(recent) === '["Pastel red","Neon green"]', recent);
  try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); cp.execSync('import -window root /tmp/claude-0/shots/v83-panel.png'); } catch {}
  ok('Clear is enabled once there is a colour', (await sub())[0][1] === true);
  await app.evaluate(() => global.__hm[0].click()); await sleep(900);
  ok('Clear highlight clears it', (await colour()) === null);
  // downloads
  const dl = u => ev(`global.__sb.views.get(${JSON.stringify(id)}).webContents.downloadURL(${JSON.stringify(origin)} + ${JSON.stringify(u)})`);
  const items = () => ev(`[...global.__sb.downloads.items.values()].map(r => ({ name: r.name, path: r.path, state: r.state, already: !!r.already }))`);
  const dir = await ev('global.__sb.downloads.dir');
  for (const u of ['/file', '/file', '/file-big', '/file-big']) { await dl(u); await sleep(2500); }
  const list = await items(), files = fs.readdirSync(dir).filter(f => f.startsWith('report')).sort();
  ok('four entries, two files', list.length === 4 && files.join() === 'report (1).bin,report.bin', [files, list.map(x => x.name + (x.already ? '*' : ''))]);
  ok('the second of each pair is marked and points at the first', list.every(x => x.state === 'completed') && list.filter(x => x.already).length === 2 && new Set(list.map(x => x.path)).size === 2);
  srv.closeAllConnections(); srv.close(); await app.close().catch(() => {}); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
