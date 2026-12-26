const APP = require('path').join(__dirname, '..');
const { _electron } = require(APP + '/node_modules/playwright-core'); const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), cp = require('child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const WASM = Buffer.from([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,3,2,1,0,7,5,1,1,102,0,0,10,6,1,4,0,65,42,11]);  // f() -> 42
const BIN = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) & 255));
const js = s => ['text/javascript', Buffer.from(s)];
const FILES = {
  '/app/': ['text/html', Buffer.from('<!doctype html><title>game</title><button id=duel>Duel</button><script type=module crossorigin src="/app/assets/main-abc.js"></script>')],
  '/app/assets/main-abc.js': js(`const R = window.results = {}; new Image().src = new URL('gone-x.png?token=abc', import.meta.url); fetch('/app/api/none');
const w = new Worker(new URL('courseWorker-x.js', import.meta.url), { type: 'module' }); w.onmessage = e => Object.assign(R, e.data); w.onerror = () => R.worker = 'error';
const a = new AudioContext(); a.audioWorklet.addModule(new URL('processor-x.js', import.meta.url).href).then(() => { new AudioWorkletNode(a, 'p'); R.worklet = 'ok'; }, e => R.worklet = 'error ' + e.message);
const s = new SharedWorker(new URL('shared-x.js', import.meta.url)); s.port.onmessage = e => R.shared = e.data; s.onerror = () => R.shared = 'error';
document.getElementById('duel').onclick = () => import('./duelFlow-x.js').then(m => R.lazy = m.name, () => R.lazy = 'error');
`),
  '/app/assets/courseWorker-x.js': js(`postMessage({ worker: 'ok' });
const n = new Worker(new URL('clodWorker-x.js', import.meta.url), { type: 'module' }); n.onmessage = e => postMessage(e.data);
WebAssembly.instantiateStreaming(fetch(new URL('basis-x.wasm', import.meta.url))).then(m => postMessage({ wasm: m.instance.exports.f() }), e => postMessage({ wasm: 'error ' + e.message }));
fetch(new URL('own-x.bin', import.meta.url)).then(r => r.arrayBuffer()).then(b => postMessage({ bin: b.byteLength + ':' + new Uint8Array(b)[99] }));
`),
  '/app/assets/clodWorker-x.js': js(`postMessage({ nested: 'ok' });`),
  '/app/assets/processor-x.js': js(`registerProcessor('p', class extends AudioWorkletProcessor { process() { return false; } });`),
  '/app/assets/shared-x.js': js(`onconnect = e => e.ports[0].postMessage('ok');`),
  '/app/assets/duelFlow-x.js': js(`export const name = 'ok';`),
  '/app/assets/basis-x.wasm': ['application/wasm', WASM],
  '/app/assets/own-x.bin': ['application/octet-stream', BIN],
};
(async () => {
  const asked = new Set();
  const srv = http.createServer((q, r) => { const u = q.url.split('?')[0], f = FILES[u]; if (!f) { r.writeHead(404); return r.end(); } asked.add(u); r.setHeader('content-type', f[0]); r.end(f[1]); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${srv.address().port}`;
  const app = await _electron.launch({ args: ['--no-sandbox', '--disable-gpu', APP, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-'))}`], env: { ...process.env, SB_TEST: '1' } });
  const ev = f => app.evaluate(({ BrowserWindow }, a) => eval(a), f);
  const menu = label => app.evaluate(async ({ Menu }, l) => { const real = Menu.buildFromTemplate; let got = []; Menu.buildFromTemplate = t => { got = t; return { popup() {} }; }; await global.__sb.win().webContents.executeJavaScript("sb.invoke('menu:open',{x:0,y:0})"); Menu.buildFromTemplate = real; got.find(x => x.label === l).click(); }, label);
  const open = async url => { const ws = await ev(`global.__sb.actions.addWorkspace('', ${JSON.stringify(url)}, { fresh: true })`); await sleep(3500); return ev(`global.__sb.store.sessionsOf(${JSON.stringify(ws)})[0].id`); };
  const page = (id, s) => ev(`global.__sb.views.get(${JSON.stringify(id)}).webContents.executeJavaScript(${JSON.stringify(s)})`);
  await sleep(3500);
  const id = await open(origin + '/app/');
  asked.clear();
  await menu('Capture site'); await sleep(6000);
  await page(id, "document.getElementById('duel').click()"); await sleep(3000);
  const live = await page(id, 'window.results'); console.log('LIVE  ', JSON.stringify(live));
  await menu('Finish capture'); await sleep(7000);
  const zip = await ev(`[...global.__sb.downloads.items.values()].find(x=>x.name.startsWith('capture ')).path`);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sbbx-')); cp.execFileSync('unzip', ['-q', zip, '-d', out]);
  const site = path.join(out, path.basename(zip, '.zip'), 'site'), dir = path.join(site, 'files', new URL(origin).host.replace(':', '_'), 'app', 'assets');
  for (const u of Object.keys(FILES).slice(1)) { const f = path.join(dir, path.basename(u)); const have = fs.existsSync(f); console.log('FILE  ', path.basename(u).padEnd(20), asked.has(u) ? 'requested' : 'NOT requested', have ? (fs.readFileSync(f).equals(FILES[u][1]) ? 'saved, identical' : 'saved, CHANGED') : 'MISSING'); }
  console.log('README', fs.readFileSync(path.join(out, path.basename(zip, '.zip'), 'README.txt'), 'utf8').split('\r\n').slice(-9).join(' | '));
  console.log('PAGE  ', fs.readFileSync(path.join(site, 'original.html'), 'utf8'));
  srv.closeAllConnections(); srv.close();
  const local = require(APP + '/src/localsite').create(); const url = await local.siteUrl(site);
  const id2 = await open(url); await page(id2, "document.getElementById('duel').click()").catch(e => console.log(e.message)); await sleep(4000);
  console.log('REPLAY', JSON.stringify(await page(id2, 'window.results')), await page(id2, 'location.pathname'));
  local.stop(); await app.close().catch(() => {}); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
