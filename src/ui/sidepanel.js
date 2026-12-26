'use strict';
// Passwords and Saved sessions tabs of the side panel (the Downloads tab lives in downloads.js, which also defines $, el, hue, say).
let S = null, tab = 'downloads', pwTimer;

// ---- Viewing a saved password. The main process asks the operating system to verify the person first (a fresh check each time),
// then returns the one password. It is kept here only while it is shown: it is wiped after a few seconds, when the panel switches
// tab or loses focus, and when the vault locks.
let shown = null;   // { id, password, until, timer }
function clearShown() { if (shown) { clearInterval(shown.timer); shown.password = ''; shown = null; } }
function hideShown() { const was = !!shown; clearShown(); if (was && tab === 'passwords') loadPasswords(); }
async function viewPassword(id) {
  if (shown && shown.id === id) return hideShown();
  clearShown();
  say('Verify yourself when your computer asks…');
  const r = await sb.invoke('pm:reveal', id);
  if (!r.ok) return say(r.error);
  say('');
  shown = { id, password: r.value.password, until: Date.now() + (r.value.seconds || 15) * 1000, timer: null };
  shown.timer = setInterval(() => {
    if (!shown) return;
    if (Date.now() >= shown.until) return hideShown();
    const n = document.querySelector('.pwshow .left'); if (n) n.textContent = Math.ceil((shown.until - Date.now()) / 1000) + ' s';
  }, 500);
  loadPasswords();
}
window.addEventListener('blur', hideShown);
document.addEventListener('visibilitychange', () => { if (document.hidden) hideShown(); });

function showTab(t) {
  tab = ['downloads', 'passwords', 'sessions', 'traffic', 'scripts'].includes(t) ? t : 'downloads';
  document.title = { downloads: 'Downloads', passwords: 'Saved passwords', sessions: 'Saved sessions', traffic: 'Site traffic', scripts: 'Site scripts' }[tab];
  for (const id of ['downloads', 'passwords', 'sessions', 'traffic', 'scripts']) $('#tab-' + id).hidden = id !== tab;
  if (typeof exploreSync === 'function') exploreSync(tab);   // v66: the explorer is part of the Downloads tab
  if (tab !== 'passwords') clearShown();
  if (tab === 'passwords') loadPasswords();
  if (tab === 'sessions') renderSessions();
  say('');
  if (tab === 'traffic') trafficShow();   // v69
  if (tab === 'scripts') scriptsShow();   // v72
}

// ---- Passwords: site + username only. The passwords themselves never reach this page.
// Icon buttons with tooltips (and screen-reader labels). A pressed toggle (auto sign-in on, password shown) is marked.
const pwBtn = (name, tip, fn, cls = '', pressed) => el('button', { type: 'button', class: 'ib ' + cls, title: tip, 'aria-label': tip, 'aria-pressed': pressed === undefined ? null : String(!!pressed), onclick: fn }, icon(name));
async function loadPasswords() {
  const r = await sb.invoke('pm:list'); if (!r.ok) return say(r.error);
  const { available, entries } = r.value;
  if (r.value.locked) {
    clearShown();
    $('#pwnote').textContent = 'Your saved passwords are locked. Windows Hello (PIN, fingerprint or face) unlocks them for a while.';
    $('#pwclear').hidden = true;
    $('#pwlist').replaceChildren(el('div', { class: 'empty' }, el('button', { class: 'btn primary', onclick: async () => { const u = await sb.invoke('pm:unlock'); if (!u.ok) say(u.error); loadPasswords(); } }, 'Unlock with Windows Hello')));
    return;
  }
  let here = ''; try { here = new URL(S && S.nav && S.nav.url).origin; } catch {}   // the open page: its logins get a Fill button
  $('#pwnote').textContent = available
    ? 'Encrypted with your computer’s secure storage. A saved login is offered at the top right when a sign-in form appears. It is filled only on the exact site it was saved for, when you choose it.'
    : 'Secure storage is not available on this computer, so passwords cannot be saved.';
  if (available) $('#pwnote').append(' Press View to see a password for a few seconds: your computer verifies you first, every time.');
  $('#pwclear').hidden = !entries.length;
  if (r.value.hello) $('#pwnote').append(' ', el('button', { class: 'lnk', onclick: async () => { await sb.invoke('pm:lock'); loadPasswords(); } }, 'Lock now'));
  $('#pwlist').replaceChildren(...(entries.length ? entries.map(e => el('div', { class: 'row2', role: 'listitem' },
    el('div', { class: 'text' }, el('div', { class: 'l', title: e.origin }, e.origin.replace(/^https?:\/\//, '')), el('div', { class: 's' }, e.username),
      shown && shown.id === e.id ? el('div', { class: 'pwshow', role: 'group', 'aria-label': 'Password' }, el('code', {}, shown.password), el('span', { class: 'left' }, Math.max(1, Math.ceil((shown.until - Date.now()) / 1000)) + ' s')) : null),
    el('div', { class: 'acts', style: 'margin:0;flex-wrap:nowrap' },
      pwBtn('bolt', e.auto ? 'Auto sign-in is on for this site. Click to turn it off.' : 'Turn on auto sign-in: fill and submit this site’s login by itself when its sign-in page opens. Only for this exact site, and only when one login clearly applies.',
        async () => { const x = await sb.invoke('pm:autofill', e.origin, !e.auto); if (!x.ok) say(x.error); loadPasswords(); }, e.auto ? 'on' : '', e.auto),
      pwBtn(shown && shown.id === e.id ? 'eyeoff' : 'eye', shown && shown.id === e.id ? 'Hide the password' : 'Show this password for a few seconds. Your computer verifies you first.', () => viewPassword(e.id), '', !!(shown && shown.id === e.id)),
      here === e.origin ? pwBtn('signin', 'Fill: type this login into the open page', async () => { const x = await sb.invoke('pm:fill', e.id); if (!x.ok) say(x.error); }) : blank(),
      pwBtn('trash', 'Remove this saved login', async () => { if (shown && shown.id === e.id) clearShown(); const x = await sb.invoke('pm:remove', e.id); if (!x.ok) say(x.error); loadPasswords(); }, 'danger'))))
    : [el('div', { class: 'empty' }, 'No saved passwords yet. Sign in to a site and choose Save when asked.')]));
}
let clearArmed = false;
$('#pwclear').onclick = async () => {
  if (!clearArmed) { clearArmed = true; $('#pwclear').textContent = 'Click again to remove all'; setTimeout(() => { clearArmed = false; $('#pwclear').textContent = 'Remove all'; }, 4000); return; }
  clearArmed = false; $('#pwclear').textContent = 'Remove all'; clearShown();
  const x = await sb.invoke('pm:clear'); if (!x.ok) say(x.error); loadPasswords();
};

// ---- Saved sessions (any sign-in provider)
function renderSessions() {
  if (!S) return;
  const sel = $('#prov');
  if (!sel.options.length) for (const p of S.providers || []) sel.append(el('option', { value: p.id }, p.label));
  const label = id => ((S.providers || []).find(p => p.id === id) || { label: 'Google' }).label;
  const sessBtn = (name, tip, fn, cls = '') => el('button', { type: 'button', class: 'ib ' + cls, title: tip, 'aria-label': tip, onclick: fn }, icon(name));
  const armed = renderSessions.armed || (renderSessions.armed = new Set());
  $('#sesslist').replaceChildren(...(S.googleAccounts.length ? S.googleAccounts.map(g => {
    const used = S.sessions.filter(x => x.googleId === g.id && x.status === 'assigned').length;
    const nameEl = el('div', { class: 'l', title: g.label }, g.label);
    return el('div', { class: 'row2', role: 'listitem' },
      el('div', { class: 'av2', style: `background:hsl(${hue(g.provider || 'google')} 45% 38%)`, 'aria-hidden': 'true' }, label(g.provider || 'google').slice(0, 1)),
      el('div', { class: 'text' }, nameEl,
        el('div', { class: 's' + (g.signedIn ? '' : ' err') }, `${label(g.provider || 'google')} · ${g.signedIn ? 'Ready to use' : 'Needs sign-in'}${used ? ` · used by ${used} account${used > 1 ? 's' : ''}` : ''}`)),
      el('div', { class: 'acts', style: 'margin:0;flex-wrap:nowrap' },
        sessBtn(g.signedIn ? 'refresh' : 'signin', g.signedIn ? 'Refresh this sign-in' : 'Sign in', () => sb.invoke('google:signin', g.id)),
        sessBtn('rename', 'Rename', () => {
          const inp = el('input', { class: 'rn', value: g.label, maxlength: 80, 'aria-label': 'Name' });
          nameEl.replaceWith(inp); inp.focus(); inp.select();
          const done = async ok => { if (ok && inp.value.trim() && inp.value.trim() !== g.label) { const x = await sb.invoke('google:rename', g.id, inp.value); if (!x.ok) say(x.error); } renderSessions(); };
          inp.onkeydown = e => { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
          inp.onblur = () => done(true);
        }),
        sessBtn('trash', armed.has(g.id) ? 'Click again to remove this saved session' : 'Remove this saved session', async () => {
          if (!armed.has(g.id)) { armed.add(g.id); renderSessions(); setTimeout(() => { armed.delete(g.id); renderSessions(); }, 4000); return; }
          armed.delete(g.id); const x = await sb.invoke('google:remove', g.id); if (!x.ok) say(x.error);
        }, 'danger' + (armed.has(g.id) ? ' armed' : ''))));
  }) : [el('div', { class: 'empty' }, 'No saved sessions yet. Google sign-ins are saved automatically when you sign in to a Google site. Use Add session for the others.')]));
}
$('#addsess').onclick = async () => { const r = await sb.invoke('google:add', $('#prov').value); if (!r.ok) say(r.error); };

sb.on('state', st => {
  S = st; applyAppearance(st.appearance);
  if (tab === 'sessions') renderSessions();
  if (tab === 'passwords') { clearTimeout(pwTimer); pwTimer = setTimeout(loadPasswords, 600); }
});
sb.on('side-tab', showTab);
sb.invoke('state:get').then(r => { if (r.ok) { S = r.value; applyAppearance(S.appearance); if (tab === 'sessions') renderSessions(); } });
sb.invoke('side:tab').then(r => showTab(r.ok ? r.value : 'downloads'));
