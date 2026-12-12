const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const ui = path.join(__dirname, '..', 'src', 'ui');
const htmlSrc = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
const scripts = [...htmlSrc.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]);
const body = htmlSrc.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '').replace(/<meta[^>]*Content-Security-Policy[^>]*>/gi, '');
module.exports = async () => {
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1100, height: 800 } });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.addInitScript(() => { window.sb = { invoke: async () => ({ ok: true, value: null }), on: () => {}, send: () => {} }; });
  await pg.setContent(body);
  await pg.evaluate(() => { window.sb = { invoke: async () => ({ ok: true, value: null }), on: () => {}, send: () => {} }; });
  await pg.addStyleTag({ content: fs.readFileSync(path.join(ui, 'ui.css'), 'utf8') });
  for (const s of scripts) { if (/preload/.test(s)) continue; await pg.addScriptTag({ content: fs.readFileSync(path.join(ui, s), 'utf8') }); }
  await pg.evaluate(() => { S = { ui: {}, sessions: [], workspaces: [], appearance: { themeId: 'light', mode: 'light' }, appVersion: '1', trail: [], allNotes: [] }; });
  const out = {};
  for (const cat of ['general', 'spelling', 'tasks', 'privacy', 'appearance', 'layout', 'resources', 'help', 'about', 'status', 'diagnostics']) {
    const r = await pg.evaluate(async c => { try { const box = document.getElementById('sscrim'); if (box) box.hidden = true; openSettings(c); await new Promise(r => setTimeout(r, 150)); const h = document.querySelector('#settings h4'); return { h: h && h.textContent, n: document.querySelectorAll('#settings .sfield').length, sids: [...document.querySelectorAll('#settings [data-sid]')].map(e => e.dataset.sid), kids: document.querySelector('#settings .scontent, #settings') ? document.querySelectorAll('#settings h4, #settings h5, #settings .guide').length : 0 }; } catch (e) { return { err: e.message }; } }, cat);
    out[cat] = r;
    await pg.evaluate(() => { const s = document.getElementById('sscrim'); if (s) s.hidden = true; });
  }
  await b.close(); return out;
};