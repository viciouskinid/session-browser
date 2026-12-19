// Real Electron (v66): the folder explorer in the Downloads panel. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v66.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sb66-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (nm, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + nm + (x !== undefined ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const pq = s => ev(`global.__sb.panelWc().executeJavaScript(${JSON.stringify(s)})`);
  const click = sel => pq(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})][0]; if(!e) return 'none'; e.click(); return 'ok'})()`);
  const clickText = (sel, t, mods = '') => pq(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.includes(${JSON.stringify(t)})); if(!e) return 'none'; e.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,${mods}})); return 'ok'})()`);
  const names = () => pq("[...document.querySelectorAll('#exlist .exrow .nm')].map(x=>x.textContent)");
  await sleep(3500);
  const dl = await ev(`global.__sb.downloads.dir`);
  const root = path.join(dl, 'explo'); fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, 'sub', 'deep'), { recursive: true }); fs.mkdirSync(path.join(root, 'big'));
  fs.writeFileSync(path.join(root, 'notes.txt'), 'line one\nline two\n'); fs.writeFileSync(path.join(root, 'more.md'), '# more');
  fs.writeFileSync(path.join(root, 'sub', 'inner.txt'), 'inside');
  fs.writeFileSync(path.join(root, 'pic.png'), require('../src/swatch').dot('#2d7ff9')); fs.writeFileSync(path.join(root, 'bin.dat'), Buffer.from([1, 2, 0, 3, 0, 255]));
  for (let i = 0; i < 450; i++) fs.writeFileSync(path.join(root, 'big', `f${i}.txt`), 'x');
  const outside = path.join(dl, 'explo-secret.txt'); fs.writeFileSync(outside, 'secret');
  try { fs.symlinkSync(outside, path.join(root, 'escape.txt')); } catch {}
  await ev(`global.__sb.win().webContents.executeJavaScript("sb.invoke('dl:toggle')")`); await sleep(1500);
  const id = await ev(`(() => { const d = global.__sb.downloads, id = ${JSON.stringify(require('crypto').randomUUID())}; const r = { id, name: 'explo', path: ${JSON.stringify(root)}, host: 'x.test', url: '', link: '', samples: 0, total: 10, received: 10, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: Date.now(), endedAt: Date.now(), missing: false, isDir: true }; d.items.set(id, r); d._changed(true); return id; })()`);
  await sleep(800);
  ok('folder row has an Explore button', (await click('.dl .acts button[title^="Explore this folder"]')) === 'ok'); await sleep(900);
  let n = await names(); ok('folders first, then files in natural order', JSON.stringify(n.slice(0, 2)) === '["big","sub"]' && n.includes('notes.txt') && n.includes('pic.png'), n);
  ok('the download list is hidden while exploring', await pq("document.getElementById('tab-downloads').hidden"));
  try { fs.mkdirSync('/tmp/claude-0/shots', { recursive: true }); require('child_process').execSync('import -window root /tmp/claude-0/shots/v66-list.png'); } catch (e) {}
  ok('a link that leads outside is locked', await pq("!!document.querySelector('.exrow.locked')"));
  const bad = await pq(`sb.invoke('ex:view','escape.txt')`); ok('reading the outside link is refused', bad.ok === false && /outside/.test(bad.error), bad);
  const bad2 = await pq(`sb.invoke('ex:view','../explo-secret.txt')`); ok('.. is refused', bad2.ok === false, bad2);
  // navigate
  await clickText('#exlist .exrow', 'sub'); await sleep(500);
  ok('went into sub', JSON.stringify(await names()) === '["deep","inner.txt"]', await names());
  ok('breadcrumb shows the path', (await pq("[...document.querySelectorAll('#excrumbs .crumb')].map(x=>x.textContent).join('/')")) === 'explo/sub');
  await click('#excrumbs .ib'); await sleep(500); ok('Up goes back to the top', (await names()).includes('notes.txt'));
  // text viewer + copy
  await clickText('#exlist .exrow', 'notes.txt'); await sleep(500);
  ok('text viewer shows the file', (await pq("document.getElementById('extext').textContent")) === 'line one\nline two\n');
  await clickText('#extools button', 'Copy all'); await sleep(400);
  const clip = await app.evaluate(async ({ clipboard }) => clipboard.readText()); ok('Copy all put the text on the clipboard', clip === 'line one\nline two\n', clip);
  await pq("(()=>{const p=document.getElementById('extext'); const r=document.createRange(); r.setStart(p.firstChild,0); r.setEnd(p.firstChild,8); const s=getSelection(); s.removeAllRanges(); s.addRange(r)})()");
  await clickText('#extools button', 'Copy selection'); await sleep(400);
  ok('Copy selection copied only the selection', (await app.evaluate(async ({ clipboard }) => clipboard.readText())) === 'line one');
  await clickText('#extools button', 'Copy path'); await sleep(400);
  ok('Copy path copied the real path', (await app.evaluate(async ({ clipboard }) => clipboard.readText())).endsWith('notes.txt'));
  try { require('child_process').execSync('import -window root /tmp/claude-0/shots/v66-text.png'); } catch (e) {}
  await clickText('#extools button', 'Files'); await sleep(300); ok('back to the list', (await names()).length > 3);
  // image viewer + copy
  await clickText('#exlist .exrow', 'pic.png'); await sleep(500);
  ok('image viewer shows the picture', await pq("(()=>{const i=document.getElementById('eximg'); return !!i && i.complete && i.naturalWidth>0})()"));
  await clickText('#extools button', 'Copy image'); await sleep(400);
  ok('Copy image put a picture on the clipboard', await app.evaluate(async ({ clipboard }) => clipboard.has('image/png')));
  try { require('child_process').execSync('import -window root /tmp/claude-0/shots/v66-image.png'); } catch (e) {}
  await pq("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))"); await sleep(300);
  ok('Esc leaves the viewer', await pq("document.getElementById('exview').hidden"));
  await clickText('#exlist .exrow', 'bin.dat'); await sleep(400);
  ok('a binary file says it cannot be shown', /cannot be shown/.test(await pq("document.getElementById('exbody').textContent")));
  await clickText('#extools button', 'Files'); await sleep(300);
  // paging
  await clickText('#exlist .exrow', 'big'); await sleep(600);
  ok('a big folder lists 400 and offers more', (await names()).length === 400 && await pq("!!document.querySelector('#exlist .more')"), (await names()).length);
  await click('#exlist .more'); await sleep(500); ok('Show more loads the rest', (await names()).length === 450);
  await click('#excrumbs .ib'); await sleep(500);
  // drag
  await ev(`(() => { const wc = global.__sb.panelWc(); global.__drag = null; wc.startDrag = a => { global.__drag = a; }; })()`);
  await pq("document.querySelector('.exrow[data-name=\"notes.txt\"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true}))"); await sleep(500);
  const d1 = await ev(`global.__drag`); ok('dragging a file starts a native file drag of that file', !!d1 && /notes\.txt$/.test(d1.file) && !d1.files, d1 && d1.file);
  await clickText('#exlist .exrow', 'notes.txt', 'ctrlKey:true'); await clickText('#exlist .exrow', 'more.md', 'ctrlKey:true'); await sleep(300);
  ok('ctrl+click selects two', (await pq("document.querySelectorAll('.exrow.sel').length")) === 2);
  await ev(`global.__drag = null`);
  await pq("document.querySelector('.exrow[data-name=\"notes.txt\"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true}))"); await sleep(500);
  const d2 = await ev(`global.__drag`); ok('dragging a selected file drags the whole selection', !!d2 && d2.files && d2.files.length === 2, d2 && d2.files);
  await ev(`global.__drag = null`);
  await pq("document.querySelector('.exrow[data-name=\"sub\"]') && document.querySelector('.exrow[data-name=\"sub\"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true}))"); await sleep(300);
  ok('a folder row cannot be dragged', (await ev(`global.__drag`)) === null);
  const fd = await pq(`sb.invoke('ex:drag',['sub'])`); ok('the drag call refuses a folder', fd.ok === false, fd.error);
  // back to downloads
  await click('#exback'); await sleep(500);
  ok('Back shows the download list again', (await pq("document.getElementById('tab-downloads').hidden")) === false && (await pq("document.getElementById('tab-explorer').hidden")) === true);
  const after = await pq(`sb.invoke('ex:list','',0)`); ok('after closing, the explorer refuses to list', after.ok === false, after.error);
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
