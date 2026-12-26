'use strict';
// v69: the "Site traffic" tab of the side panel. Everything from the recorded page is shown as text only (never as markup).
let trState = { on: false, count: 0 }, trQuery = '', trBusy = false, trAgain = false;

async function trafficShow() { trView('trmain'); await trRefresh(); }
function trView(id) { for (const v of ['trmain', 'trdetail', 'trpreview']) $('#' + v).hidden = v !== id; }

async function trRefresh() {
  if (trBusy) { trAgain = true; return; }
  trBusy = true;
  try {
    const r = await sb.invoke('tr:list', trQuery); if (!r.ok) return say(r.error);
    const v = r.value; trState = v;
    $('#trrec').textContent = v.on ? 'Stop' : 'Record this tab';
    $('#trreload').hidden = v.on;
    $('#trhide').checked = v.hideSite;
    $('#trexport').disabled = $('#trtime').disabled = !v.total && !v.changes; $('#trclear').disabled = !v.total && !v.changes && !v.on;
    const st = $('#trstatus'); st.classList.toggle('on', v.on);
    st.textContent = (v.on ? '● Recording. Use the site as usual, then press Stop. ' : '') + (v.total ? `${v.total} request${v.total === 1 ? '' : 's'}${trQuery ? `, ${v.matches} matching` : ''}.` : '') + (v.changes ? ` ${v.changes} clicks and screen changes.` : '') + (v.full ? ' The recording is full, so later data is left out.' : '');
    trWarn(v);
    const rows = v.rows.slice().reverse().map(x => el('button', { type: 'button', class: 'trrow', role: 'listitem', title: x.url, onclick: () => trOpen(x.n) },
      el('span', { class: 'm' }, x.method), el('span', { class: 'u' }, x.url.replace(/^[a-z]+:\/\/[^/]+/i, '') || x.url), el('span', { class: 'st' }, x.error || (x.status ? String(x.status) : '…'))));
    if (!rows.length) rows.push(el('div', { class: 'empty' }, v.total ? 'Nothing matches.' : v.on ? 'Waiting for the page to send or receive data…' : 'Press Record, then use the website. The data it sends and receives is listed here. It is kept in memory only, and cookies and sign-in headers are not stored.'));
    $('#trlist').replaceChildren(...rows);
  } finally { trBusy = false; if (trAgain) { trAgain = false; trRefresh(); } }
}
// v74: something was over a size limit. The higher limit is for one recording only.
function trWarn(v) {
  const box = $('#trwarn'); box.hidden = !v.over && !v.raised;
  box.firstElementChild.textContent = (v.over ? `${v.over} ${v.over === 1 ? 'reply was' : 'replies were'} cut off (limits: ${v.limits.reply} MB each, ${v.limits.total} MB in all). ` : '') +
    (v.raised ? `Higher limits are on for ${v.on ? 'this' : 'the next'} recording${v.over ? '. Do the action again to capture it in full.' : '.'}` : '');
  $('#trraise').hidden = v.raised; $('#trraise').textContent = v.on ? 'Raise for this recording' : 'Raise for the next recording';
}
async function trOpen(n) {
  const r = await sb.invoke('tr:detail', n); if (!r.ok) return say(r.error);
  const d = r.value, pretty = t => { try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return t; } };
  const block = (title, text) => text ? [el('h2', {}, title), el('pre', {}, text)] : [];
  const hdrs = h => Object.entries(h).map(([k, v]) => k + ': ' + v).join('\n');
  $('#trdetail').replaceChildren(...[
    el('div', { class: 'trbar' }, el('button', { type: 'button', class: 'btn sm', onclick: () => trafficShow() }, '‹ Requests')),
    ...block(`${d.method} · ${d.error || d.status || 'pending'}`, d.url),
    ...block('Request headers', hdrs(d.reqHeaders)), ...block('Request body', pretty(d.reqBody)),
    ...block('Response headers', hdrs(d.resHeaders)), ...block(d.truncated ? 'Response (cut off)' : 'Response', pretty(d.body)),
    ...block('Messages', d.frames.map(f => (f.dir === 'sent' ? '→ ' : '← ') + f.data).join('\n\n'))]);
  trView('trdetail'); $('#trdetail').scrollTop = 0;
}
$('#trrec').onclick = async () => { const r = await sb.invoke(trState.on ? 'tr:stop' : 'tr:start'); if (!r.ok) say(r.error); else say(''); trRefresh(); };
$('#trreload').onclick = async () => { const r = await sb.invoke('tr:reload'); if (!r.ok) say(r.error); else say(''); trRefresh(); };
$('#trclear').onclick = async () => { await sb.invoke('tr:clear'); say(''); trRefresh(); };
$('#trexport').onclick = async () => { const r = await sb.invoke('tr:export'); if (!r.ok) return say(r.error); $('#trtext').value = r.value; trView('trpreview'); $('#trtext').scrollTop = 0; say(''); };
$('#trback').onclick = () => trafficShow();
$('#trraise').onclick = async () => { const r = await sb.invoke('tr:raise'); if (!r.ok) say(r.error); trRefresh(); };
const siteWarn = w => { $('#sitewarn').hidden = !w; if (w) { $('#sitewarn').firstElementChild.textContent = w.text; $('#siteagain').hidden = !w.again; } };
sb.on('site-warn', siteWarn);
// v75: a capture that runs while the page is used
const siteCap = on => { $('#sitecap').hidden = !on; };
sb.on('site-cap', siteCap);
sb.invoke('site:state').then(r => { if (r.ok) siteCap(r.value); });
$('#sitefinish').onclick = () => sb.invoke('site:finish');
$('#sitecancel').onclick = () => sb.invoke('site:cancel');
$('#siteagain').onclick = async () => { const r = await sb.invoke('site:again'); if (!r.ok) say(r.error); };
$('#sitewarnx').onclick = () => siteWarn(null);
$('#trhide').onchange = async e => { const r = await sb.invoke('tr:hideSite', e.target.checked); if (!r.ok) say(r.error); };
$('#trtime').onclick = async () => {
  const r = await sb.invoke('tr:timeline'); if (!r.ok) return say(r.error);
  $('#trdetail').replaceChildren(el('div', { class: 'trbar' }, el('button', { type: 'button', class: 'btn sm', onclick: () => trafficShow() }, '‹ Requests')), el('pre', { id: 'trline' }, r.value || 'Nothing yet.'));
  trView('trdetail'); $('#trdetail').scrollTop = 0;
};
$('#trscripts').onclick = () => showTab('scripts');
$('#trsave').onclick = async () => { const r = await sb.invoke('tr:save', $('#trtext').value); say(r.ok ? `Saved as ${r.value.name} in Downloads.` : r.error); };
$('#trcopy').onclick = async () => { const r = await sb.invoke('tr:copy', $('#trtext').value); say(r.ok ? 'Copied.' : r.error); };
$('#trsearch').oninput = e => { trQuery = e.target.value; trRefresh(); };
sb.on('traffic', st => { trState = st; if (!$('#tab-traffic').hidden && !$('#trmain').hidden) trRefresh(); });
