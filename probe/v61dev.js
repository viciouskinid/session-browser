// Real Electron: how long the docked console takes to load, and where the Elements side rail sits. Run: SB_TEST=1 NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1280x820x24" node probe/v61dev.js
const { _electron } = require('playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1 id=x style="color:red">probe</h1><p class=a>hello</p>'); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'sbdev-'));
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', path.join(__dirname, '..'), `--user-data-dir=${ud}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const ok = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' ' + JSON.stringify(extra) : '')); if (!cond) process.exitCode = 1; };
  await sleep(3500);
  const wsId = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(url)})`); await sleep(3000);
  const t0 = Date.now();
  await ev(`global.__sb.toggleConsole()`);
  let t = null, st; for (let i = 0; i < 80; i++) { await sleep(100); st = await ev(`global.__sb.devState()`); if (st && st.ok) { t = Date.now() - t0; break; } }
  console.log('console ready after ms:', t);
  const tt = Date.now(); let treeMs = null; for (let i = 0; i < 100; i++) { const txt = await ev(`global.__sb.devHost().executeJavaScript(${JSON.stringify(`(()=>{const deep=(s,r=document)=>{const f=r.querySelector(s);if(f)return f;for(const e of r.querySelectorAll('*')){if(e.shadowRoot){const x=deep(s,e.shadowRoot);if(x)return x;}}return null;};const o=deep('.elements-tree-outline');return o?(o.textContent||'').slice(0,80):''})()`)})`).catch(() => ''); if (/probe|html|body/i.test(txt)) { treeMs = Date.now() - t0; break; } await sleep(100); }
  console.log('Elements tree text visible after ms:', treeMs);
  await sleep(500);
  const railJs = s => ev(`global.__sb.devRail().executeJavaScript(${JSON.stringify(s)})`);
  await railJs(`document.querySelector('#panels [data-k=elements]').click()`); await sleep(2500);
  const geo = await ev(`global.__sb.devHost().executeJavaScript(${JSON.stringify(`(()=>{const deep=(s,r=document)=>{const f=r.querySelector(s);if(f)return f;for(const e of r.querySelectorAll('*')){if(e.shadowRoot){const x=deep(s,e.shadowRoot);if(x)return x;}}return null;};const rail=deep('.sb-erail'),t=deep('[id="tab-styles"]');let h=t;while(h&&!(h.classList&&h.classList.contains('tabbed-pane-header')))h=h.parentNode||h.host;const box=h&&h.parentNode;const c=box&&[...box.children].find(x=>x.classList&&x.classList.contains('tabbed-pane-content'));const R=e=>e&&(r=>({l:Math.round(r.left),t:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}))(e.getBoundingClientRect());return {win:innerWidth+'x'+innerHeight,rail:R(rail),content:R(c),box:R(box),boxStyle:box&&box.className+' '+getComputedStyle(box).flexDirection,kids:box&&[...box.children].map(k=>k.className+':'+JSON.stringify(R(k)))}})()`)})`);
  console.log(JSON.stringify(geo));
  console.log(await ev(`global.__sb.devHost().executeJavaScript(${JSON.stringify(`(()=>{const deep=(s,r=document)=>{const f=r.querySelector(s);if(f)return f;for(const e of r.querySelectorAll('*')){if(e.shadowRoot){const x=deep(s,e.shadowRoot);if(x)return x;}}return null;};const r=deep('.sb-erail');const b=r&&r.parentNode;return JSON.stringify({style:b&&b.getAttribute('style'),row:b&&b.dataset.sbrow,ids:[...document.querySelectorAll('*')].filter(e=>/tree|elements/i.test(e.className&&e.className.baseVal===undefined?e.className:'')).slice(0,12).map(e=>e.className)})})()`)})`));
  try { require('child_process').execSync('import -window root /tmp/claude-0/shots/dev-elements.png'); } catch (e) { console.log('no screenshot', e.message); }
  await app.close(); srv.close();
})();
