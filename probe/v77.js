// Real Electron (v77): one capture (record + save + export), picking several accounts, unzip without the system file explorer.
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAIAAAAC64paAAAAGklEQVR42mP8z0A+YGRgYBjVPKp5VPPAagYA5/kBKdG3n1cAAAAASUVORK5CYII=', 'base64');
(async () => {
  const srv = http.createServer((q, r) => {
    const send = (t, b) => { r.setHeader('content-type', t); r.end(b); };
    if (q.url === '/api/list') return send('application/json', JSON.stringify({ items: [{ title: 'PRIVATE CHAT TITLE', id: 'abcdef0123456789abcdef' }] }));
    if (q.url === '/api/send') { let b = ''; q.on('data', d => b += d); q.on('end', () => send('application/json', '{"reply":"PRIVATE REPLY TEXT","ok":true}')); return; }
    send('text/html', `<!doctype html><title>t</title><body><button id="go">Send</button><ul id="out"></ul><script>
      fetch('/api/list');
      document.getElementById('go').onclick = () => fetch('/api/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'PRIVATE PROMPT WORDS' }) }).then(() => { document.getElementById('out').append(document.createElement('li')); });
    </script>`);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb77-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const shot = n => { try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); require('child_process').execSync(`import -window root /tmp/claude-0/shots/${n}.png`); } catch {} };
  const menu = label => app.evaluate(async ({ Menu }, l) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript("sb.invoke('menu:open',{x:0,y:0})"); Menu.buildFromTemplate = real; const it = got.find(x => x.label === l); if (it) it.click(); return !!it; }, label);
  const exMenu = (rel, sel, label) => app.evaluate(async ({ Menu }, a) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.panelWc().executeJavaScript(`sb.invoke('ex:menu', ${JSON.stringify(a.rel)}, ${JSON.stringify(a.sel)})`); Menu.buildFromTemplate = real; const it = got.find(x => x.label === a.label); if (it) it.click(); return got.map(x => x.label); }, { rel, sel, label });
  const answer = n => app.evaluate(({ dialog }, n) => { global.__asked = []; dialog.showMessageBox = async (_w, o) => { global.__asked.push(o.message); return { response: n }; }; }, n);
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/app')}, { fresh: true })`); await sleep(2500);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  await ev(`global.__sb.actions.assignSession(${JSON.stringify(sid)}, 'Pat')`); await sleep(1200);
  await app.evaluate(({ shell }) => { global.__opened = []; shell.openPath = async p => { global.__opened.push(p); return ''; }; shell.showItemInFolder = p => global.__opened.push(p); });
  const uq = s => ev(`global.__sb.win().webContents.executeJavaScript(${JSON.stringify(s)})`);
  const page = s => ev(`global.__sb.views.get(${JSON.stringify(sid)}).webContents.executeJavaScript(${JSON.stringify(s)})`);
  const items = () => ev(`[...global.__sb.downloads.items.values()].map(x=>({id:x.id,name:x.name,path:x.path}))`);
  // -- one capture
  await menu('Record and save while I use the page'); await sleep(4500);
  ok('the panel shows Finish while capturing', (await pq("!document.getElementById('sitecap').hidden")) === true);
  await page("document.getElementById('go').click()"); await sleep(2000);
  await menu('Finish saving this site'); await sleep(4000);
  const got = await items(), site = got.find(x => x.name.startsWith('site ')), exp = got.find(x => x.name.startsWith('site-traffic'));
  ok('a saved folder and a traffic export are both made', !!site && !!exp, got.map(x => x.name));
  const text = exp ? fs.readFileSync(exp.path, 'utf8') : '';
  ok('the export has the first-load request, the later one, its posted field and the page change', /api\/list/.test(text) && /api\/send/.test(text) && /"prompt"/.test(text) && /<li>|\bli\b/.test(text), text.length);
  ok('private words are not in the export', text.length > 0 && !/PRIVATE (CHAT|REPLY|PROMPT)/.test(text));
  await menu('Record and save while I use the page'); await sleep(3500); await pq("document.getElementById('sitecancel').click()"); await sleep(1000);
  ok('Cancel makes nothing, and the next capture starts', (await items()).length === got.length && (await menu('Record and save while I use the page')) === true);
  await sleep(3500); await menu('Cancel saving this site'); await sleep(800);
  // -- picking accounts
  const add = n => ev(`(()=>{const s=global.__sb.actions.addSession?global.__sb.actions.addSession(${JSON.stringify(ws)}):null; return s})()`);
  const free = () => ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)}).filter(s=>s.status!=='assigned').map(s=>s.id)`);
  for (const n of ['Sam', 'Lee']) { let f = await free(); if (!f.length) { await uq(`sb.invoke('sess:new', ${JSON.stringify(ws)})`); await sleep(1500); f = await free(); } await ev(`global.__sb.actions.assignSession(${JSON.stringify(f[0])}, '${n}')`); await sleep(1200); }
  const ids = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)}).filter(s=>s.status==='assigned').map(s=>s.id)`);
  ok('three accounts', ids.length === 3, ids.length);
  await ev(`global.__sb.actions.selectSession(${JSON.stringify(ids[0])})`); await sleep(900);
  const click = (id, sel, opts) => uq(`document.querySelector('.item[data-sid="${id}"] ${sel}').dispatchEvent(new MouseEvent('${opts.type || 'click'}', ${JSON.stringify({ bubbles: true, cancelable: true, ...opts.o })}))`);
  const marked = () => uq("[...document.querySelectorAll('.item.picked')].map(e=>e.dataset.sid)");
  await click(ids[1], '.label', { o: { ctrlKey: true } }); await sleep(400);
  ok('Ctrl+click picks it together with the one showing', (await marked()).sort().join() === [ids[0], ids[1]].sort().join(), await marked());
  await click(ids[2], '.avatar', { o: { ctrlKey: true } }); await sleep(400);
  ok('Ctrl+click on an avatar picks too', (await marked()).length === 3);
  shot('v77-picked');
  const ctx = async (id, path_) => app.evaluate(async ({ Menu }, a) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript(`sb.invoke('ctx:account', ${JSON.stringify(a.id)})`); Menu.buildFromTemplate = real; if (a.path) { const top = got.find(x => x.label === a.path[0]); (a.path[1] ? top.submenu.find(x => x.label === a.path[1]) : top).click(); } return got.map(x => x.label).filter(Boolean); }, { id, path: path_ });
  const labels = await ctx(ids[1]);
  ok('the menu is for all three', labels[0] === '3 accounts selected' && labels.includes('Remove 3 accounts…'), labels);
  const sub = await app.evaluate(async ({ Menu }, id) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript(`sb.invoke('ctx:account', ${JSON.stringify(id)})`); Menu.buildFromTemplate = real; return got.find(x => x.label === 'Highlight').submenu.filter(x => x.type === 'checkbox').map(x => x.label); }, ids[1]);
  await ctx(ids[1], ['Highlight', sub[0]]); await sleep(900);
  const cols = () => ev(`${JSON.stringify(ids)}.map(i => (global.__sb.store.session(i).alarm || {}).color || null)`);
  const c1 = await cols(); ok('one choice colours all of them', c1[0] && c1.every(c => c === c1[0]), c1);
  await ctx(ids[1], ['Highlight', 'Other colour…']); await sleep(900);
  ok('the colour dialog says how many', (await uq("(document.getElementById('dlg-title')||{}).textContent")) === 'Highlight 3 accounts');
  await uq("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"); await sleep(500);
  await uq("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"); await sleep(500);
  ok('Esc clears the picks', (await uq("document.getElementById('scrim').hidden")) === true && (await marked()).length === 0, await marked());
  ok('then the menu is the ordinary one', !(await ctx(ids[1])).some(l => /selected/.test(l)));
  // a real mouse Ctrl+click (pointer events and all), then the collapsed column
  const real = async (id, mods) => { const b = await uq(`(()=>{const r=document.querySelector('.item[data-sid="${id}"] .label').getBoundingClientRect();return [Math.round(r.x+5),Math.round(r.y+r.height/2)]})()`); for (const type of ['mouseDown', 'mouseUp']) await ev(`global.__sb.win().webContents.sendInputEvent(${JSON.stringify({ type, x: b[0], y: b[1], button: 'left', clickCount: 1, modifiers: mods })})`); await sleep(600); };
  await real(ids[2], ['control']);
  ok('a real Ctrl+click picks', (await marked()).length === 2, await marked());
  await real(ids[0], []);
  ok('a plain click clears', (await marked()).length === 0);
  await ev(`global.__sb.store.setSettings({ sidebarWidth: 64 })`); await ev(`global.__sb.actions.selectSession(${JSON.stringify(ids[0])})`); await sleep(900);
  await uq(`document.querySelector('.item[data-sid="${ids[1]}"] .line').dispatchEvent(new MouseEvent('mouseenter'))`); await sleep(900);
  await ev(`global.__sb.miniWc().executeJavaScript("document.getElementById('label').dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}))")`); await sleep(900);
  ok('collapsed: Ctrl+click on the card picks', (await marked()).length === 2, await marked());
  shot('v77-collapsed');
  await uq("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"); await ev(`global.__sb.store.setSettings({ sidebarWidth: 240 })`); await sleep(500);
  // -- unzip
  const zdir = fs.mkdtempSync(path.join(os.tmpdir(), 'z77-')); fs.mkdirSync(path.join(zdir, 'stuff')); fs.writeFileSync(path.join(zdir, 'stuff', 'a.txt'), 'hello');
  require('child_process').execSync('zip -qr p.zip stuff', { cwd: zdir });
  const made = await ev(`global.__sb.downloads.addText('p77.zip', 'x')`), zid = made.id;
  fs.copyFileSync(path.join(zdir, 'p.zip'), await ev(`global.__sb.downloads.items.get(${JSON.stringify(zid)}).path`));
  await pq("showTab('downloads')");
  await pq(`sb.invoke('dl:extract', ${JSON.stringify(zid)})`); await sleep(1500);
  await pq(`sb.invoke('dl:extract', ${JSON.stringify(zid)})`); await sleep(1500);
  ok('the second press explores the extracted folder in the panel', /a\.txt|stuff/.test(await pq('document.body.innerText')));
  shot('v77-explore');
  await pq(`sb.invoke('dl:extract', ${JSON.stringify(zid)}, {deleteAfter:true})`); await sleep(1500);
  ok('nothing was opened in the system file explorer', (await app.evaluate(() => global.__opened)).length === 0, await app.evaluate(() => global.__opened));
  await app.close(); srv.closeAllConnections(); srv.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
