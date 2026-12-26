// Real Electron (v71): REAL mouse drags (xdotool) from the panel onto a web page's drop area; the page reports what it received.
// Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v71.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), cp = require('child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PAGE = `<html><body style="margin:0;height:100vh;background:#dde">drop here<script>
window.got=null; const walk=async(e,out)=>{ if(e.isFile){ const f=await new Promise((a,b)=>e.file(a,b)); out.push(e.fullPath+'='+await f.text()); } else { const rd=e.createReader(); for(;;){ const b=await new Promise((a,c)=>rd.readEntries(a,c)); if(!b.length) break; for(const x of b) await walk(x,out); } } };
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',async e=>{e.preventDefault(); const es=[...e.dataTransfer.items].filter(i=>i.kind==='file').map(i=>i.webkitGetAsEntry()); const top=es.map(x=>(x.isDirectory?'dir:':'file:')+x.name), out=[]; try{ for(const x of es) await walk(x,out); window.got={top,out:out.sort()}; }catch(err){ window.got={top,err:String(err)}; }});
</script></body></html>`;
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(PAGE); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb71-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  await sleep(3500);
  const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(origin + '/')}, { fresh: true })`); await sleep(2500);
  const sid = await ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`);
  const page = s => ev(`global.__sb.views.get(${JSON.stringify(sid)}).webContents.executeJavaScript(${JSON.stringify(s)})`);
  const dl = await ev(`global.__sb.downloads.dir`), root = path.join(dl, 'v71dir'); fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, 'proj', 'src'), { recursive: true }); fs.mkdirSync(path.join(root, 'bad'));
  fs.writeFileSync(path.join(root, 'proj', 'readme.md'), 'R'); fs.writeFileSync(path.join(root, 'proj', 'src', 'a.js'), 'A'); fs.writeFileSync(path.join(root, 'loose.txt'), 'L');
  fs.writeFileSync(path.join(dl, 'v71-secret.txt'), 'SECRET'); fs.symlinkSync(path.join(dl, 'v71-secret.txt'), path.join(root, 'bad', 'leak.txt'));
  await ev(`global.__sb.win().webContents.executeJavaScript("sb.invoke('dl:toggle')")`); await sleep(1500);
  const id = require('crypto').randomUUID();
  await ev(`(() => { const d = global.__sb.downloads; d.items.set(${JSON.stringify(id)}, { id: ${JSON.stringify(id)}, name: 'v71dir', path: ${JSON.stringify(path.join(root, 'proj'))}, host: 'x.test', url: '', link: '', samples: 0, total: 1, received: 1, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: Date.now(), endedAt: Date.now(), missing: false, isDir: true }); d._changed(true); })()`); await sleep(800);
  // where things are on the screen
  const origins = () => ev(`(() => { const w = global.__sb.win(), cb = w.getContentBounds(); const find = wc => { const walk = (v, x, y) => { for (const c of v.children) { const b = c.getBounds(); if (c.webContents === wc) return { x: x + b.x, y: y + b.y, w: b.width, h: b.height }; const r = walk(c, x + b.x, y + b.y); if (r) return r; } return null; }; return walk(w.contentView, cb.x, cb.y); }; return { panel: find(global.__sb.panelWc()), page: find(global.__sb.views.get(${JSON.stringify(sid)}).webContents) }; })()`);
  const at = sel => pq(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {x:r.x+Math.min(60,r.width/2), y:r.y+r.height/2}})()`);
  const xdo = (...a) => cp.execFileSync('xdotool', a.map(String));
  const drag = async sel => {
    await page('window.got=null'); const o = await origins(), p = await at(sel);
    const from = { x: Math.round(o.panel.x + p.x), y: Math.round(o.panel.y + p.y) }, to = { x: Math.round(o.page.x + o.page.w / 2), y: Math.round(o.page.y + o.page.h / 2) };
    xdo('mousemove', from.x, from.y); await sleep(200); xdo('mousedown', 1); await sleep(200);
    for (let i = 1; i <= 12; i++) { xdo('mousemove', Math.round(from.x + (to.x - from.x) * i / 12), Math.round(from.y + (to.y - from.y) * i / 12)); await sleep(80); }
    await sleep(300); xdo('mouseup', 1); await sleep(1500); return page('window.got');
  };
  // 1: a folder row in the Downloads list
  const g1 = await drag('.dl.dragfile'); ok('a folder dragged from Downloads arrives as a folder with its structure', !!g1 && JSON.stringify(g1.top) === '["dir:proj"]' && JSON.stringify(g1.out) === '["/proj/readme.md=R","/proj/src/a.js=A"]', g1);
  await ev(`global.__sb.panelWc().send('dl-explore', ${JSON.stringify(id)})`);
  // open the parent folder in the explorer instead
  await ev(`(() => { const d = global.__sb.downloads; d.items.get(${JSON.stringify(id)}).path = ${JSON.stringify(root)}; })()`);
  await ev(`global.__sb.panelWc().send('dl-explore', ${JSON.stringify(id)})`); await sleep(900);
  const g2 = await drag('.exrow[data-name="proj"]'); ok('a folder row in the explorer arrives as a folder', !!g2 && JSON.stringify(g2.top) === '["dir:proj"]' && g2.out && g2.out.length === 2, g2);
  await pq(`['proj','loose.txt'].forEach(n=>document.querySelector('.exrow[data-name="'+n+'"]').dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true})))`); await sleep(300);
  const g3 = await drag('.exrow[data-name="loose.txt"]'); ok('a selected folder and file arrive together', !!g3 && g3.top.length === 2 && g3.out && g3.out.length === 3, g3);
  await ev(`global.__sb.panelWc().send('ex-loose', 'proj')`); await sleep(600);
  const g4 = await drag('.loose .chip'); ok('"Select all files inside" drags plain files, subfolders included', !!g4 && JSON.stringify(g4.top.slice().sort()) === '["file:a.js","file:readme.md"]', g4);
  try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); cp.execSync('import -window root /tmp/claude-0/shots/v71.png'); } catch {}
  const bad = await pq(`sb.invoke('ex:drag',['bad'])`); ok('a folder with a link leading outside is refused', bad.ok === false && /outside/.test(bad.error), bad.error);
  const g5 = await drag('.exrow[data-name="bad"]'); ok('and a real drag of it gives the page nothing', !g5 || !g5.top.length, g5);
  fs.rmSync(path.join(dl, 'v71-secret.txt'), { force: true });
  await app.close(); srv.closeAllConnections(); srv.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.error(e); process.exit(1); });
