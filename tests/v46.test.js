'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const SI = require('../src/ui/settingsindex.js'), { Store } = require('../src/store');
const mk = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb46-')), 'm.json'));

test('v46: Settings has the eight pages from the plan', () => {
  assert.deepEqual(SI.CATEGORIES.map(c => c[1]), ['General', 'Spelling and words', 'Timed actions', 'Privacy and sign-in', 'Appearance', 'Layout and accounts', 'Memory and speed', 'Help']);
  assert.deepEqual(SI.OLD_PAGES, { status: 'help', about: 'help', diagnostics: 'privacy' });
  const ids = SI.CATEGORIES.map(c => c[0]); for (const r of SI.REGISTRY) assert.ok(ids.includes(r.cat), `${r.id} is on a page that exists (${r.cat})`);
  const per = {}; for (const r of SI.REGISTRY) per[r.cat] = (per[r.cat] || 0) + 1;
  for (const [c, n] of Object.entries(per)) assert.ok(n <= 14, `${c} has ${n} settings`);
});
test('v46: every page draws, and draws every setting the index says it holds', async t => {
  let draw; try { require('playwright'); draw = require('./helpers_settingsdraw'); } catch { t.skip('playwright not available'); return; }
  const out = await draw();
  for (const c of SI.CATEGORIES.map(x => x[0])) {
    const r = out[c]; assert.ok(r && !r.err, c + ': ' + (r && r.err)); assert.ok(r.h, c + ' has a heading');
    for (const e of SI.REGISTRY.filter(e => e.cat === c)) assert.ok(r.sids.includes(e.id), `${e.id} is shown on ${c}`);
    for (const sid of r.sids) { const e = SI.REGISTRY.find(x => x.id === sid); if (e) assert.equal(e.cat, c, `${sid} appears on ${c} but belongs to ${e.cat}`); }
  }
  assert.equal(out.about.h, 'Help'); assert.equal(out.status.h, 'Help'); assert.equal(out.diagnostics.h, 'Privacy and sign-in');
  assert.ok(out.help.kids >= 5, 'Help holds the about block and the status guide');
});
test('v46: the half-row accent side is selectable and saved', () => {
  const st = mk(); st.setSettings({ selAccent: '#AA3355' }); assert.equal(st.data.ui.selAccent, '#aa3355');
  st.setSettings({ selAccent: 'red' }); assert.equal(st.data.ui.selAccent, '#aa3355'); st.setSettings({ selAccent: null }); assert.equal(st.data.ui.selAccent, undefined);
  assert.match(read('ui/ui.js'), /setProperty\('--selA', S\.ui\.selAccent\)/); assert.match(read('ui/settings.js'), /'data-sid': 'selAccent'/);
  assert.match(read('ui/ui.css'), /var\(--selA,color-mix/);
});
