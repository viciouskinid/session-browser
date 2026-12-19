// Electron: the Elements sidebar rail script against a MOCK of DevTools' tabbed pane (the real Elements panel needs DevTools' online files, which a sandbox may not reach).
// Run: xvfb-run -a node_modules/.bin/electron --no-sandbox probe/siderail.js
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const dd = require('../src/devdock');
const html = `<body style="margin:0;font:12px sans-serif"><div id=root style="display:flex;width:600px;height:300px"><div style="flex:1;background:#eee">DOM tree</div><div id=side style="width:300px;display:flex;flex-direction:column"></div></div>
<script>
const host=document.getElementById('side'); const sr=host.attachShadow({mode:'open'});
sr.innerHTML='<div class="tabbed-pane-shadow" style="display:flex;flex-direction:column;flex:auto;overflow:hidden;height:100%"><div class="tabbed-pane-header" style="display:flex;height:30px"><div class="tabbed-pane-header-contents"><div class="tabbed-pane-header-tabs">'
 + ['styles|Styles','computed|Computed','elements.layout|Layout','elements.event-listeners|Event Listeners','elements.dom-breakpoints|DOM breakpoints','elements.dom-properties|Properties','accessibility.view|Accessibility'].map((x,i)=>'<div class="tabbed-pane-header-tab'+(i===0?' selected':'')+'" id="tab-'+x.split('|')[0]+'" aria-label="'+x.split('|')[1]+'" style="padding:4px 8px">'+x.split('|')[1]+'</div>').join('')
 + '</div></div></div><div class="tabbed-pane-content" style="flex:1;overflow:auto;background:#fff"><div style="height:600px;padding:8px">Styles content content content content content content content content</div></div></div>';
sr.querySelectorAll('.tabbed-pane-header-tab').forEach(t=>t.addEventListener('click',()=>{sr.querySelectorAll('.tabbed-pane-header-tab').forEach(x=>x.classList.remove('selected')); t.classList.add('selected'); window.__clicked=t.id;}));
</script>`;
app.commandLine.appendSwitch('no-sandbox');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 600, height: 300, show: true }); await w.loadURL('data:text/html,' + encodeURIComponent(html));
  const ev = s => w.webContents.executeJavaScript(s); const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' ' + JSON.stringify(x) : '')); if (!c) process.exitCode = 1; };
  const r1 = await ev(dd.side()); ok('rail built', r1 === 'ok', r1);
  const info = () => ev(`(()=>{const sr=document.getElementById('side').shadowRoot; const rail=sr.querySelector('.sb-erail'); const b=[...rail.querySelectorAll('button')]; const hdr=sr.querySelector('.tabbed-pane-header'); return {n:b.length, on:b.filter(x=>x.classList.contains('on')).map(x=>x.dataset.tab), hdrHidden:hdr.dataset.sbhidden, w:rail.getBoundingClientRect().width, contentLeft:sr.querySelector('.tabbed-pane-content').getBoundingClientRect().left-sr.querySelector('.tabbed-pane-shadow').getBoundingClientRect().left}})()`);
  let i = await info(); ok('seven icons, Styles highlighted, header hidden', i.n === 7 && i.on[0] === 'tab-styles' && i.hdrHidden === '1', i);
  ok('the content sits to the right of the 38px rail', Math.abs(i.contentLeft - 38) < 3, i.contentLeft);
  await ev(`document.getElementById('side').shadowRoot.querySelector('.sb-erail [data-tab="tab-computed"]').click()`); await ev(dd.side());
  i = await info(); ok('clicking Computed presses the real tab and moves the highlight', (await ev('window.__clicked')) === 'tab-computed' && i.on[0] === 'tab-computed', i.on);
  await ev(dd.side()); i = await info(); ok('running again does not add a second rail', i.n === 7);
  const pos = await ev(`(()=>{const b=document.getElementById('side').shadowRoot.querySelector('.sb-erail [data-tab="tab-elements.event-listeners"]').getBoundingClientRect(); return {x:Math.round(b.left+10), y:Math.round(b.top+10)}})()`);
  w.webContents.sendInputEvent({ type: 'mouseMove', x: pos.x, y: pos.y }); await new Promise(r => setTimeout(r, 400));
  const hv = await ev(`(()=>{const b=document.getElementById('side').shadowRoot.querySelector('.sb-erail [data-tab="tab-elements.event-listeners"]'); const r=b.getBoundingClientRect(); return {w:Math.round(r.width), left:Math.round(r.left), name:getComputedStyle(b.querySelector('.nm')).display}})()`);
  ok('hover grows the button to the right, icon stays put', hv.w > 100 && hv.name !== 'none', hv);
  await new Promise(r => setTimeout(r, 300)); fs.writeFileSync('/tmp/siderail.png', (await w.webContents.capturePage()).toPNG());
  app.exit(process.exitCode || 0);
});
