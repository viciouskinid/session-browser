'use strict';
// v72: the "Site scripts" tab: add, edit, switch on and off.
let ssEditing = null, ssSite = '';
const ssView = edit => { $('#ssmain').hidden = edit; $('#ssedit').hidden = !edit; };
async function scriptsShow() {
  ssView(false);
  const r = await sb.invoke('ss:list'); if (!r.ok) return say(r.error);
  ssSite = r.value.site;
  const list = r.value.scripts.slice().sort((a, b) => (b.origin === ssSite) - (a.origin === ssSite) || a.name.localeCompare(b.name));
  const rows = list.map(s => el('div', { class: 'ssrow', role: 'listitem' },
    el('label', { class: 'ssname', title: s.enabled ? 'On. Untick to stop it from the next page load.' : 'Off. Tick to run it on this website.' },
      el('input', { type: 'checkbox', checked: s.enabled ? '' : null, 'aria-label': 'Run ' + s.name, onchange: e => ssToggle(s.id, e.target.checked) }),
      el('span', {}, el('b', {}, s.name), el('span', { class: 'sssite' }, s.origin + (s.origin === ssSite ? ' · this page' : '')))),
    el('button', { type: 'button', class: 'btn sm', onclick: () => ssOpen(s) }, 'Edit')));
  if (!rows.length) rows.push(el('div', { class: 'empty' }, 'No scripts yet. Record a site, give the export to an AI, then paste the script it writes here.'));
  $('#sslist').replaceChildren(...rows);
}
async function ssToggle(id, on) {
  const r = await sb.invoke('ss:enable', id, on); if (!r.ok) return say(r.error);
  const res = String(r.value.result || '');
  say(!on ? 'Off. Reload the page to remove what it added.' : res.startsWith('error') ? 'The script stopped with an ' + res : res ? 'On, and run on this page.' : 'On. It runs when you open that website.');
}
function ssOpen(s) {
  ssEditing = s ? s.id : null;
  $('#ssname').value = s ? s.name : ''; $('#sssite').value = s ? s.origin : ssSite; $('#sscode').value = s ? s.code : '';
  $('#ssdel').hidden = !s; $('#ssdel').textContent = 'Delete'; ssView(true); $('#sscode').focus(); say('');
}
$('#ssadd').onclick = () => ssOpen(null);
$('#sscancel').onclick = () => { say(''); scriptsShow(); };
$('#sssave').onclick = async () => {
  const r = await sb.invoke('ss:save', { id: ssEditing, name: $('#ssname').value, site: $('#sssite').value, code: $('#sscode').value });
  if (!r.ok) return say(r.error);
  await scriptsShow(); say(r.value.enabled ? 'Saved.' : 'Saved, and off. Tick it to run it.');
};
$('#ssdel').onclick = async () => {
  if ($('#ssdel').textContent === 'Delete') { $('#ssdel').textContent = 'Delete for good?'; return; }
  const r = await sb.invoke('ss:delete', ssEditing); if (!r.ok) return say(r.error);
  await scriptsShow(); say('Deleted.');
};
