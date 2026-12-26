'use strict';
// Settings dialog: a category rail (General, Appearance, About) and a scrollable panel. Appearance changes apply and are
// saved immediately; there is no Save button to forget. Uses el/fill/call/S/buildText from ui.js and Themes from themes.js.
let settingsCat = 'appearance';

function openSettings(cat) {
  const scrim = $('#sscrim'), box = $('#settings');
  if (!scrim.hidden && box._goto && cat) { box._goto(SettingsIndex.OLD_PAGES[cat] || cat); return; }   // already open: just switch page
  if (!scrim.hidden || !$('#scrim').hidden || !$('#qscrim').hidden) return;
  settingsCat = SettingsIndex.OLD_PAGES[cat] || cat || settingsCat;
  const view = { q: '', fam: 'all', note: '' };
  const ui = () => S.ui || {};
  const customs = () => ui().customThemes || [];
  const current = () => S.appearance || { themeId: 'light', mode: 'light' };
  const save = patch => sb.invoke('settings:save', patch);
  const close = () => { window.tkLogRefresh = null; clearInterval(resTimer); sr.on = false; sr.q = ''; scrim.hidden = true; box.onkeydown = null; sb.invoke('ui:modal', false); const m = $('#menu'); if (m) m.focus(); };
  let content, nav, redraw = () => {};

  const radio = (name, label, hint, options, value, onPick) => el('fieldset', { class: 'sfield', 'data-sid': name },
    el('legend', {}, label), hint ? el('div', { class: 'shint' }, hint) : null,
    el('div', { class: 'sradios', role: 'radiogroup', 'aria-label': label },
      ...options.map(([v, t]) => el('label', { class: 'sradio' + (v === value ? ' on' : '') },
        el('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onPick(v) }), el('span', {}, t)))));

  const check = (attrs, id, label, hint, on) => el('div', attrs,   // attrs carries the literal data-sid tag the settings-index test looks for
    el('label', { class: 'scheck' }, el('input', { type: 'checkbox', checked: on, onchange: e => save({ [id]: e.target.checked }) }), el('span', {}, label)),
    el('div', { class: 'shint' }, hint));

  const sizeRow = (attrs, id, label, hint, list, dflt) => el('div', attrs, el('label', { class: 'slabel' }, label), el('div', { class: 'shint' }, hint),
    el('select', { 'aria-label': label, onchange: async e => { await save({ [id]: Number(e.target.value) }); redraw(); } },
      ...list.map(v => el('option', { value: String(v), selected: (list.includes(ui()[id]) ? ui()[id] : dflt) === v }, v + ' MB'))));

  // ---------- General
  // The pages are cut from the five builders below: each builder draws all of its rows into a hidden box (put), and a page takes the rows it wants by their data-sid.
  let sink = null;
  const put = (...kids) => fill(sink || content, ...kids);
  const capture = fn => { sink = document.createElement('div'); try { fn(); return [...sink.children]; } finally { sink = null; } };
  const sidOf = k => (k.dataset && k.dataset.sid) || '';
  const takeIds = (kids, ids) => kids.filter(k => ids.includes(sidOf(k)));
  const takeBy = (kids, test) => kids.filter(k => test(sidOf(k)));
  const page = (title, intro, kids) => fill(content, el('h4', {}, title), intro ? el('p', { class: 'shint' }, intro) : null, ...kids);
  function drawGeneralPage() { const k = capture(drawGeneral); window.tkLogRefresh = null;
    page('General', 'How new tabs start, how the address bar searches, new windows from pages, and downloads.', takeIds(k, ['home', 'engine', 'sameSiteOpen', 'devDock', 'peakSpeed', 'autoRename', 'downloadDir', 'hideSite', 'captureReplyMB', 'captureTotalMB', 'saveFileMB', 'saveTotalMB'])); }
  function drawSpellingPage() { const k = capture(drawGeneral); window.tkLogRefresh = null;
    page('Spelling and words', 'Red underlines, suggestions, your own words, and looking words up.', takeIds(k, ['spellLanguage', 'customWords', 'hoverSpell', 'dblSpell', 'spellLog', 'synonymLookup', 'dictionarySource'])); }
  function drawTasksPage() { const k = capture(drawGeneral);
    page('Timed actions', 'Steps that run in an account at a set time. Set them up from an account’s right-click menu (Timed actions…).', takeBy(k, id => id.startsWith('task'))); }
  function drawPrivacyPage() { const k = capture(drawGeneral); window.tkLogRefresh = null; const d = capture(drawDiagnostics);
    page('Privacy and sign-in', 'What the app remembers, saved passwords, and why a sign-in is or is not detected.', [...takeIds(k, ['saveHistory', 'clearHistory', 'hello']), ...takeIds(d, ['signinCheck'])]); }
  function drawAppearancePage() { const k = capture(drawAppearance);
    page('Appearance', 'Mode, themes, accent colour and your own themes. Websites that follow the system appearance switch with the mode.', takeIds(k, ['mode', 'theme', 'accent', 'customThemes', 'resetAppearance'])); }
  function drawLayoutPage() { const k = capture(drawAppearance);
    page('Layout and accounts', 'Spacing, corners, text size, motion, and how the selected account is marked in the side panel.', takeIds(k, ['density', 'selStyle', 'selAccent', 'radius', 'fontScale', 'motion'])); }
  function drawHelpPage() { const a = capture(drawAbout), t = capture(drawStatus);
    page('Help', null, [el('h5', { class: 'ssubhead' }, 'About'), ...a.slice(1), el('h5', { class: 'ssubhead', style: 'margin-top:18px' }, 'Status guide'), ...t.slice(1)]); }

  function drawGeneral() {
    const err = el('div', { class: 'serr', role: 'alert' });
    const home = el('input', { type: 'text', value: ui().homeUrl || '', placeholder: 'Leave blank for an empty tab (for example https://example.com)', 'aria-label': 'Default home page', autocomplete: 'off', spellcheck: 'false' });
    const commit = async () => {
      if (home.value.trim() === (ui().homeUrl || '')) return;
      const r = await save({ homeUrl: home.value }); err.textContent = r.ok ? '' : r.error;
      if (r.ok) view.note = 'Saved.';
    };
    home.onchange = commit; home.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } };
    const isDefault = !ui().downloadDir;
    const dirNote = el('div', { class: 'serr', role: 'alert' }), helloNote = el('div', { class: 'serr', role: 'alert' });
    // Search engine: what the address bar uses when you type words instead of an address. Pick one, or type your own address.
    const engNote = el('div', { class: 'serr', role: 'alert' });
    const engSel = el('select', { 'aria-label': 'Default search engine' },
      ...Engines.ENGINES.map(e => el('option', { value: e.id, selected: (ui().searchEngine || Engines.DEFAULT_ID) === e.id }, e.name)),
      el('option', { value: 'custom', selected: ui().searchEngine === 'custom' }, 'Other (type the address)…'));
    const customIn = el('input', { type: 'text', value: ui().searchCustom || '', placeholder: 'https://example.com/search?q=%s', 'aria-label': 'Custom search address', autocomplete: 'off', spellcheck: 'false' });
    const customRow = el('label', { class: 'sfield', hidden: ui().searchEngine !== 'custom' }, el('span', { class: 'shint' }, 'Use %s where the search words go.'), customIn);
    engSel.onchange = async () => {
      customRow.hidden = engSel.value !== 'custom';
      if (engSel.value === 'custom') { customIn.focus(); if (!Engines.checkTemplate(customIn.value).ok) return; }   // saved once a valid address is typed
      const r = await save({ searchEngine: engSel.value, ...(engSel.value === 'custom' ? { searchCustom: customIn.value } : {}) });
      engNote.textContent = r.ok ? '' : r.error; if (r.ok) redraw();
    };
    const commitCustom = async () => {
      const r = await save({ searchCustom: customIn.value, searchEngine: 'custom' });
      engNote.textContent = r.ok ? '' : r.error; if (r.ok) redraw();
    };
    customIn.onchange = commitCustom; customIn.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); commitCustom(); } };
    // A page of the same website asking for a new window: ask, open it in this account, or open a new tab.
    const ssSel = el('select', { 'aria-label': 'When a page opens a new window on the same website' },
      ...[['ask', 'Ask me each time (a balloon)'], ['here', 'Open it in this account'], ['tab', 'Open it in a new tab']].map(([v, t]) => el('option', { value: v, selected: (ui().sameSiteOpen || 'ask') === v }, t)));
    ssSel.onchange = () => save({ sameSiteOpen: ssSel.value });
    // Developer console (F12): docked beside the page with an icon column, or in a window of its own.
    const devSel = el('select', { 'aria-label': 'Developer console opens' },
      ...[['dock', 'Docked beside the page, with icons'], ['window', 'In its own window']].map(([v, t]) => el('option', { value: v, selected: (ui().devDock || 'dock') === v }, t)));
    devSel.onchange = () => save({ devDock: devSel.value });
    // Dictionary for the right-click Define and Synonyms (see lookup.js, lookupDefinition and lookupSynonyms in main.js). Greyed out while word lookup is off.
    const synCur = Lookup.valid(ui().dictionarySource) ? ui().dictionarySource : Lookup.DEFAULT_ID;
    const synSel = el('select', { 'aria-label': 'Dictionary', disabled: ui().synonymLookup === false },
      ...Lookup.SOURCES.map(x => el('option', { value: x.id, selected: x.id === synCur }, x.name)));
    const synNote = el('div', { class: 'shint', role: 'status' }, (Lookup.byId(synCur).note) + (Lookup.byId(synCur).host ? ' Asks ' + Lookup.byId(synCur).host + '.' : ''));
    synSel.onchange = async () => { const r = await save({ dictionarySource: synSel.value }); if (r.ok) redraw(); else synNote.textContent = r.error; };
    // Spelling language: red underlines and the Spelling submenu of the right-click menu. Australian English until one is chosen.
    const spellSel = el('select', { 'aria-label': 'Spelling language' }, el('option', {}, 'Loading…'));
    const spellNote = el('div', { class: 'serr', role: 'alert' });
    sb.invoke('spell:languages').then(r => {
      if (!r.ok) { spellSel.replaceChildren(el('option', {}, 'Not available')); return; }
      let dn; try { dn = new Intl.DisplayNames(['en-AU'], { type: 'language' }); } catch { dn = null; }
      const name = c => { try { return (dn && dn.of(c)) || c; } catch { return c; } };
      const list = r.value.available.slice().sort((a, b) => name(a).localeCompare(name(b)));
      spellSel.replaceChildren(...list.map(c => el('option', { value: c, selected: c === r.value.current }, `${name(c)} (${c})`)));
      spellSel.value = r.value.current;
    });
    spellSel.onchange = async () => { const r = await save({ spellLanguage: spellSel.value }); spellNote.textContent = r.ok ? '' : r.error; };
    // Custom dictionary: the words added with "Add to dictionary", shared by every account.
    const wordList = el('div', { class: 'words', role: 'list', 'aria-label': 'Words in your dictionary' }), wordErr = el('div', { class: 'serr', role: 'alert' });
    const wordIn = el('input', { type: 'text', placeholder: 'Add a word', 'aria-label': 'Word to add', autocomplete: 'off', spellcheck: 'false', maxlength: '60' });
    const showWords = words => {
      wordList.replaceChildren(...(words.length ? words.map(w => el('span', { class: 'word', role: 'listitem' }, w,
        el('button', { type: 'button', class: 'wx', title: `Remove “${w}”`, 'aria-label': `Remove ${w} from the dictionary`, onclick: async () => { const r = await sb.invoke('dict:remove', w); if (r.ok) showWords(r.value); else wordErr.textContent = r.error; } }, '×')))
        : [el('span', { class: 'shint' }, 'No words yet. Right-click a red-underlined word and choose Add to dictionary.')]));
    };
    const addWordNow = async () => { const w = wordIn.value.trim(); if (!w) return; const r = await sb.invoke('dict:add', w); wordErr.textContent = r.ok ? '' : r.error; if (r.ok) { wordIn.value = ''; showWords(r.value); } };
    wordIn.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addWordNow(); } };
    sb.invoke('dict:list').then(r => showWords(r.ok ? r.value : []));
    // Peak download speed (fastest the app has seen, smoothed over a few seconds).
    const peak = ui().maxDownloadSpeed;
    const speedText = p => { const mb = p.bps / 1048576; return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)} MB/s (${(p.bps * 8 / 1e6).toFixed(p.bps * 8 / 1e6 >= 100 ? 0 : 1)} Mbit/s)`; };
    put(el('h4', {}, 'General'), el('p', { class: 'shint' }, 'How new tabs start, how the address bar searches, and where downloads go. Each tab keeps its own default address once it exists.'),
      el('label', { class: 'sfield', 'data-sid': 'home' }, el('span', { class: 'slabel' }, 'Default home page for new tabs (+)'), home, el('div', { class: 'shint' }, 'Changes apply to tabs you create next.'), err),
      el('div', { class: 'sfield', 'data-sid': 'engine' }, el('label', { class: 'slabel' }, 'Search engine'),
        el('div', { class: 'shint' }, 'Used when you type words instead of an address in the address bar, and for “Search the web for…” in the right-click menu.'),
        engSel, customRow, engNote),
      el('div', { class: 'sfield', 'data-sid': 'sameSiteOpen' }, el('label', { class: 'slabel' }, 'New windows opened by a page on the same website'),
        el('div', { class: 'shint' }, 'Links that open a new window on the website you are already on. Other websites always open in a new tab.'), ssSel),
      el('div', { class: 'sfield', 'data-sid': 'devDock' }, el('label', { class: 'slabel' }, 'Developer console (F12)'),
        el('div', { class: 'shint' }, 'Docked: it sits beside the page with an icon for each panel, and has an Undock button. Press F12 again to close it.'), devSel),
      el('div', { class: 'sfield', 'data-sid': 'spellLanguage' }, el('label', { class: 'slabel' }, 'Spelling language'),
        el('div', { class: 'shint' }, 'Used for red underlines and the Spelling suggestions in the right-click menu. The dictionary is downloaded the first time it is used.'),
        spellSel, spellNote),
      el('div', { class: 'sfield', 'data-sid': 'customWords' }, el('div', { class: 'slabel' }, 'Custom dictionary'),
        el('div', { class: 'shint' }, 'Words you added with Add to dictionary. They are known in every account. Remove one to see it underlined again.'),
        el('div', { class: 'wordadd' }, wordIn, el('button', { type: 'button', class: 'btn', onclick: addWordNow }, 'Add')), wordErr, wordList),
      radio('hoverSpell', 'Spelling suggestions on hover', 'Rest the pointer on a misspelled word in a text box and a small list of suggested spellings appears under it. Click one to correct the word, or Add to dictionary. Works without the right-click menu.',
        [['on', 'Show on hover'], ['off', 'Don’t show']], ui().hoverSpell === false ? 'off' : 'on', async v => { await save({ hoverSpell: v === 'on' }); redraw(); }),
      radio('dblSpell', 'Double-click to correct a word', 'Double-click a misspelled word in a text box and it is replaced with the first (most likely) suggestion. Words spelled right, or with no suggestion, are left alone. Ctrl+Z undoes it.',
        [['on', 'Correct on double-click'], ['off', 'Don’t']], ui().dblSpell === false ? 'off' : 'on', async v => { await save({ dblSpell: v === 'on' }); redraw(); }),
      el('div', { class: 'sfield', 'data-sid': 'spellLog' }, el('div', { class: 'slabel' }, 'Spelling corrections'),
        el('div', { class: 'shint' }, 'Every word you corrected with the right-click menu, the hover list or a double-click: what it was and what it became. Kept on this computer.'),
        (() => {
          const box = el('div', { class: 'tklogbox', role: 'log', 'aria-live': 'off' }, el('div', { class: 'shint' }, 'Loading…')), note = el('div', { class: 'shint', role: 'status' });
          const WAY = { menu: 'right-click', hover: 'hover', 'double-click': 'double-click' };
          const paint = async () => { const r = await sb.invoke('spell:log'), list = r.ok && Array.isArray(r.value) ? r.value : [];
            fill(box, list.length ? el('ul', {}, ...list.slice(0, 50).map(e => el('li', {}, `${Tasks.ymd(e.at)} ${Tasks.fmtTime(Tasks.hm(e.at), Alarm.use12h ? Alarm.use12h() : false)} · ${e.from} → ${e.to} · ${WAY[e.how] || e.how}${e.account ? ' · ' + e.account : ''}`))) : el('div', { class: 'shint' }, 'No corrections yet.'));
            note.textContent = list.length > 50 ? `Showing the latest 50 of ${list.length}. Export has them all.` : ''; };
          paint();
          return el('div', {}, box, note, el('div', { class: 'buttons', style: 'margin-top:6px' },
            el('button', { type: 'button', class: 'btn', onclick: async () => { const r = await sb.invoke('spell:logexport'); if (!r.ok) note.textContent = r.error; else if (r.value) note.textContent = `Exported ${r.value.count} correction${r.value.count === 1 ? '' : 's'}.`; } }, 'Export as CSV'),
            el('button', { type: 'button', class: 'btn', onclick: async () => { await sb.invoke('spell:logclear'); paint(); } }, 'Clear log')));
        })()),
      radio('synonymLookup', 'Definitions and synonyms', 'Right-click a selected word (or a misspelled one) and choose Define for its definition, or Synonyms for other words. Turn off to look nothing up and remove both from the menu.',
        [['on', 'Look up words'], ['off', 'Don’t look up']], ui().synonymLookup === false ? 'off' : 'on', async v => { await save({ synonymLookup: v === 'on' }); redraw(); }),
      el('div', { class: 'sfield', 'data-sid': 'dictionarySource' }, el('label', { class: 'slabel' }, 'Dictionary'),
        el('div', { class: 'shint' }, 'Where definitions and synonyms come from. Only the one word is sent to an online dictionary (no page address, no account). The built-in offline dictionary sends nothing.'),
        synSel, synNote),
      radio('saveHistory', 'Recent pages', 'Remembers every page you open (address and title, never the part after ? or #) so you can find it in Search. Pages opened in an account are removed with the account.',
        [['on', 'Remember'], ['off', 'Don’t remember']], ui().saveHistory === false ? 'off' : 'on', async v => { await save({ saveHistory: v === 'on' }); redraw(); }),
      el('div', { class: 'sfield', 'data-sid': 'clearHistory' }, el('button', { type: 'button', class: 'btn danger', disabled: !S.historyCount, onclick: async () => { await sb.invoke('history:clear'); redraw(); } }, 'Clear recent pages')),
      el('h5', { class: 'ssubhead' }, 'Timed actions'),
      radio('taskShow', 'While a timed action runs', 'Keep the account hidden (the account you are using is not disturbed), or show it so you can watch. A single account can override this in its Timed actions window.',
        [['hidden', 'Keep it hidden'], ['shown', 'Show the account']], ui().taskShow === 'shown' ? 'shown' : 'hidden', async v => { await save({ taskShow: v }); redraw(); }),
      radio('taskNotify', 'Tell me about timed actions', 'A run you start yourself is always reported. This is for the scheduled ones.',
        [['fail', 'Only when one fails'], ['always', 'After every run'], ['never', 'Never']], ['always', 'never'].includes(ui().taskNotify) ? ui().taskNotify : 'fail', async v => { await save({ taskNotify: v }); redraw(); }),
      el('div', { class: 'sfield', 'data-sid': 'taskDelay' }, el('label', { class: 'slabel' }, 'Start delay'),
        el('div', { class: 'shint' }, 'Every scheduled timed action waits this long after its time before it starts (it shows as waiting). Runs you start yourself with Run now or Test start at once. Different accounts run at the same time, up to four together.'),
        el('select', { 'aria-label': 'Start delay', onchange: async e => { await save({ taskDelay: Number(e.target.value) }); redraw(); } },
          ...[[0, 'No delay'], [10, '10 seconds'], [30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes'], [600, '10 minutes']].map(([v, t]) => el('option', { value: String(v), selected: (Number.isInteger(ui().taskDelay) ? ui().taskDelay : 30) === v }, t)))),
      el('div', { class: 'sfield', 'data-sid': 'taskCatchUp' }, el('label', { class: 'slabel' }, 'If the app was not running at the time'),
        el('div', { class: 'shint' }, 'A run that is late because the computer slept or the app was closed still runs if it is no more than this late. Later than that it is skipped and noted in the account’s log. “Just run it” runs the missed time as soon as the app is back, however late.'),
        el('select', { 'aria-label': 'Catch-up allowance', onchange: async e => { await save({ taskCatchUp: Number(e.target.value) }); redraw(); } },
          ...[[0, 'Skip it'], [5, 'Run if up to 5 minutes late'], [10, 'Run if up to 10 minutes late'], [30, 'Run if up to 30 minutes late'], [60, 'Run if up to 1 hour late'], [99999, 'Just run it, however late']].map(([v, t]) => el('option', { value: String(v), selected: (Number.isInteger(ui().taskCatchUp) ? ui().taskCatchUp : 10) === v }, t)))),
      radio('taskAutoOpen', 'A closed account at its time', 'Open the account in the background to run its timed action, or skip the run (and say so in its log).',
        [['on', 'Open it and run'], ['off', 'Skip the run']], ui().taskAutoOpen === false ? 'off' : 'on', async v => { await save({ taskAutoOpen: v === 'on' }); redraw(); }),
      radio('taskRetry', 'If a timed action fails', 'Load the page address saved with the action (or reload the page if none is saved) and run the steps again from the start.',
        [['0', 'Do not try again'], ['1', 'Refresh and try again once'], ['2', 'Refresh and try again twice']], String([0, 2].includes(ui().taskRetry) ? ui().taskRetry : 1), async v => { await save({ taskRetry: Number(v) }); redraw(); }),
      check({ class: 'sfield', 'data-sid': 'taskRetrySafe' }, 'taskRetrySafe', 'Only try again if nothing has been sent yet', 'Skips the retry when the failed run had already pressed Enter or clicked after typing, so a message is not sent twice.', ui().taskRetrySafe !== false),
      check({ class: 'sfield', 'data-sid': 'taskClipTime' }, 'clipTime', 'Offer to set a timed action when I copy a time or date', 'On by default: copy text with a time (such as 5:10 PM) or a date (such as 14 Dec) in it and a small card offers to set a timed action. If the account already has one, it can be moved to that date and time on the page in front. The copied text is only checked; it is not kept.', ui().clipTime !== false),
      check({ class: 'sfield', 'data-sid': 'taskAlarmMenu' }, 'showAlarmMenu', 'Show Alarm in the account menu', 'Off by default: the right-click menu of an account has Highlight but not the Alarm… and Clear alarm entries. Alarms that are already set still ring.', ui().showAlarmMenu === true),
      check({ class: 'sfield', 'data-sid': 'taskShots' }, 'taskShots', 'Keep screenshots of a timed action that fails', 'Takes a small picture of the page at the start and after every step. They are thrown away if the run works, and kept (in memory only, for the last 10 failed runs) if it fails. Open them from the run log with Screenshots.', ui().taskShots !== false),
      check({ class: 'sfield', 'data-sid': 'taskKeepAwake' }, 'taskKeepAwake', 'Keep the computer awake while timed actions are scheduled', 'Stops the computer going to sleep (the screen can still turn off) while at least one account has a schedule switched on. Off by default. Nothing runs while the computer sleeps or the app is closed.', ui().taskKeepAwake === true),
      radio('taskPause', 'All timed actions', 'Pause every schedule without losing any of them. Runs you start yourself still work.',
        [['off', 'Running on schedule'], ['on', 'Paused']], ui().taskPause === true ? 'on' : 'off', async v => { await save({ taskPause: v === 'on' }); redraw(); }),
      el('div', { class: 'sfield', 'data-sid': 'taskStop' }, el('button', { type: 'button', class: 'btn', onclick: async () => { await sb.invoke('task:stopall'); } }, 'Stop all running timed actions now')),
      el('div', { class: 'sfield', 'data-sid': 'taskLog' }, el('div', { class: 'slabel' }, 'Timed action log'),
        el('div', { class: 'shint' }, 'What ran since the app was started. It is kept in memory only and is gone when the app closes.'),
        (() => {
          const box = el('div', { class: 'tklogbox', role: 'log', 'aria-live': 'off' }, el('div', { class: 'shint' }, 'Loading…'));
          const h12 = Alarm.use12h ? Alarm.use12h() : false;
          const paint = async () => { const r = await sb.invoke('task:log'); const list = r.ok && Array.isArray(r.value) ? r.value : [];
            fill(box, list.length ? el('ul', {}, ...list.map(e => { const li = el('li', { class: e.ok ? '' : 'bad' }, `${e.label || 'Account'}: ${Tasks.describeRun(e, h12)}`); addShotLink(li, e.rid, e.label || 'Account'); return li; })) : el('div', { class: 'shint' }, 'Nothing has run since the app started.')); };
          window.tkLogRefresh = paint; paint();
          return el('div', {}, box, el('div', { class: 'buttons', style: 'margin-top:6px' }, el('button', { type: 'button', class: 'btn', onclick: async () => { await sb.invoke('task:logclear'); paint(); } }, 'Clear log')));
        })()),
      el('div', { class: 'sfield', 'data-sid': 'hello' }, el('div', { class: 'slabel' }, 'Saved passwords and Windows Hello'),
        S.helloSupported
          ? el('div', {}, el('div', { class: 'shint' }, 'Ask Windows (PIN, fingerprint or face) before saved logins can be shown, filled or changed. Saving a new login never asks.'),
              el('div', { class: 'sradios', role: 'radiogroup', 'aria-label': 'Windows Hello' },
                ...[['off', 'Off'], ['on', 'Require Windows Hello']].map(([v, t]) => el('label', { class: 'sradio' + ((S.helloOn ? 'on' : 'off') === v ? ' on' : '') },
                  el('input', { type: 'radio', name: 'hello', value: v, checked: (S.helloOn ? 'on' : 'off') === v, onchange: async () => { const r = await sb.invoke('hello:set', v === 'on'); helloNote.textContent = r.ok ? '' : r.error; redraw(); } }), el('span', {}, t)))),
              S.helloOn ? el('div', { class: 'sradios', style: 'margin-top:8px', role: 'radiogroup', 'aria-label': 'Lock after' },
                ...[[1, '1 min'], [5, '5 min'], [15, '15 min'], [60, '1 hour']].map(([m, t]) => el('label', { class: 'sradio' + ((ui().helloMinutes || 5) === m ? ' on' : '') },
                  el('input', { type: 'radio', name: 'hellomin', value: String(m), checked: (ui().helloMinutes || 5) === m, onchange: async () => { await save({ helloMinutes: m }); redraw(); } }), el('span', {}, 'Lock after ' + t)))) : null)
          : el('div', { class: 'shint' }, 'Windows Hello is only available on Windows.'), helloNote),
      el('div', { class: 'sfield', 'data-sid': 'peakSpeed' }, el('div', { class: 'slabel' }, 'Fastest download speed recorded'),
        peak ? el('div', {}, el('div', { class: 'sdir' }, speedText(peak)),
            el('div', { class: 'shint' }, `Reached ${new Date(peak.at).toLocaleString()}${peak.name ? ' while downloading ' + peak.name : ''}. It is the speed averaged over a few seconds, not a single burst.`),
            el('div', { class: 'srow' }, el('button', { type: 'button', class: 'btn', onclick: async () => { await save({ maxDownloadSpeed: null }); redraw(); } }, 'Reset record')))
          : el('div', { class: 'shint' }, 'Nothing recorded yet. The fastest speed of any download is kept here, with its date and time.')),
      check({ class: 'sfield', 'data-sid': 'autoRename' }, 'autoRenameExisting', 'When a name is already taken, rename the existing file automatically', 'Off by default: a new file is saved as “name (1)” and the list offers “Rename existing?”. On: the new file (or the file you rename) takes the name straight away, the old file becomes “name (1)”, and the list offers Revert.', !!ui().autoRenameExisting),
      check({ class: 'sfield', 'data-sid': 'hideSite' }, 'hideSite', 'Capture: remove the website’s address from traffic.md', 'The address becomes site.example in that file. The saved pages and the zip’s name keep the real one.', ui().hideSite !== false),
      sizeRow({ class: 'sfield', 'data-sid': 'captureReplyMB' }, 'captureReplyMB', 'Capture: largest reply kept', 'Text replies longer than this are cut off in traffic.md. You are told and can capture again with a higher limit.', [1, 2, 4, 8, 16, 32], 4),
      sizeRow({ class: 'sfield', 'data-sid': 'captureTotalMB' }, 'captureTotalMB', 'Capture: most traffic kept', 'All the replies of one capture, held in memory.', [50, 100, 200, 400], 100),
      sizeRow({ class: 'sfield', 'data-sid': 'saveFileMB' }, 'saveFileMB', 'Capture: largest file', 'A larger file (a 3D model or a video, say) is left out. You are told and can capture again with a higher limit.', [50, 100, 150, 250], 150),
      sizeRow({ class: 'sfield', 'data-sid': 'saveTotalMB' }, 'saveTotalMB', 'Capture: most saved files', 'All the files of one capture together.', [200, 400, 600, 1000], 200),
      el('div', { class: 'sfield', 'data-sid': 'downloadDir' }, el('div', { class: 'slabel' }, 'Download folder'),
        el('div', { class: 'sdir', title: S.downloadDir || '' }, S.downloadDir || ''),
        el('div', { class: 'shint' }, isDefault ? 'The default: a folder named after the application inside your Downloads folder. It is created when the first file arrives.' : 'A folder you chose.'),
        el('div', { class: 'srow' },
          el('button', { type: 'button', class: 'btn', onclick: async () => { const r = await sb.invoke('dl:choose'); dirNote.textContent = r.ok ? '' : r.error; redraw(); } }, 'Change…'),
          el('button', { type: 'button', class: 'btn', onclick: () => sb.invoke('dl:folder') }, 'Open folder'),
          el('button', { type: 'button', class: 'btn', disabled: isDefault, onclick: async () => { const r = await save({ downloadDir: null }); dirNote.textContent = r.ok ? '' : r.error; redraw(); } }, 'Reset to default')), dirNote));
  }

  // ---------- Appearance
  const all = () => Themes.all(customs());
  const shown = () => {
    const q = view.q.trim().toLowerCase();
    return all().filter(t => (view.fam === 'all' || (view.fam === 'light' || view.fam === 'dark' ? t.mode === view.fam : t.family === view.fam)) && (!q || t.name.toLowerCase().includes(q) || t.id.includes(q)));
  };
  async function pickTheme(t) {
    const u = ui(), patch = { theme: t.id, recentThemes: [t.id, ...(u.recentThemes || []).filter(x => x !== t.id)].slice(0, 6) };
    patch[t.mode === 'dark' ? 'themeDark' : 'themeLight'] = t.id;   // remembered, so switching mode never discards it
    await save(patch); redraw();
  }
  const preview = (t, accent) => {
    const k = Themes.tokens(t, accent);
    return el('span', { class: 'tprev', style: `background:${k['--bg']};border-color:${k['--line']}` },
      el('span', { class: 'tbar', style: `background:${k['--chrome']}` }),
      el('span', { class: 'tmini', style: `background:${k['--panel']};border-color:${k['--line']}` },
        el('i', { style: `background:${k['--ink']}` }), el('i', { class: 'short', style: `background:${k['--muted']}` }),
        el('b', { style: `background:${k['--accent']};color:${k['--on-accent']}` }, 'Aa')));
  };
  const card = t => {
    const sel = t.id === current().themeId;
    return el('button', { type: 'button', class: 'tcard' + (sel ? ' sel' : ''), 'aria-pressed': String(sel), title: t.name, onclick: () => pickTheme(t) },
      preview(t), el('span', { class: 'tname' }, t.name), el('span', { class: 'tmeta' }, (t.mode === 'dark' ? 'Dark' : 'Light') + (sel ? ' · ✓ Selected' : '')));
  };

  function drawAppearance() {
    const u = ui(), a = current(), mode = (u.theme || 'system') === 'system' ? 'system' : a.mode;
    const gallery = el('div', { class: 'tgrid', role: 'group', 'aria-label': 'Themes' });
    const count = el('div', { class: 'shint', 'aria-live': 'polite' });
    const recent = el('div', { class: 'trecent' });
    const search = el('input', { type: 'search', class: 'tsearch', placeholder: 'Search themes', 'aria-label': 'Search themes', value: view.q, autocomplete: 'off', spellcheck: 'false' });
    const chips = el('div', { class: 'tchips', role: 'group', 'aria-label': 'Theme categories' });
    const drawGallery = () => {
      const list = shown();
      gallery.replaceChildren(...(list.length ? list.map(card) : [el('div', { class: 'sempty' }, view.fam === 'custom' ? 'No custom themes yet. Create one below.' : 'No theme matches. Try another name or category.')]));
      count.textContent = `${list.length} of ${all().length} themes`;
      const rec = (u.recentThemes || []).map(id => Themes.find(id, customs())).filter(Boolean);
      recent.replaceChildren(...(rec.length && !view.q && view.fam === 'all' ? [el('span', { class: 'slabel' }, 'Recently used'), ...rec.map(t => el('button', { type: 'button', class: 'chip' + (t.id === a.themeId ? ' on' : ''), onclick: () => pickTheme(t) }, t.name))] : []));
      chips.replaceChildren(...Themes.FAMILIES.map(([id, name]) => el('button', { type: 'button', class: 'chip' + (view.fam === id ? ' on' : ''), 'aria-pressed': String(view.fam === id), onclick: () => { view.fam = id; drawGallery(); } }, name)));
    };
    search.oninput = () => { view.q = search.value; drawGallery(); };
    drawGallery();

    // accent
    const accents = el('div', { class: 'swatches', role: 'group', 'aria-label': 'Accent colour' },
      ...Themes.ACCENTS.map(([name, hex]) => el('button', { type: 'button', class: 'sw' + (u.accent === hex ? ' on' : ''), style: `background:${hex}`, title: name, 'aria-label': name, 'aria-pressed': String(u.accent === hex),
        onclick: async () => { await save({ accent: hex }); redraw(); } }, u.accent === hex ? '✓' : '')));
    const picker = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(u.accent || '') ? u.accent : (a.vars && a.vars['--accent']) || '#2563eb', 'aria-label': 'Custom accent colour' });
    picker.onchange = async () => { await save({ accent: picker.value }); redraw(); };
    const selPicker = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(u.selAccent || '') ? u.selAccent : (/^#[0-9a-f]{6}$/i.test(u.accent || '') ? u.accent : (a.vars && a.vars['--accent']) || '#2563eb'), 'aria-label': 'Custom accent side colour' });
    selPicker.onchange = async () => { await save({ selAccent: selPicker.value }); redraw(); };

    put(el('h4', {}, 'Appearance'),
      el('p', { class: 'shint' }, 'Themes, accent colour and interface style. Websites that follow the system appearance (auto) follow this theme too.'),
      radio('mode', 'Mode', 'System follows your computer’s light/dark setting and uses your chosen light and dark themes.',
        [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']], mode, async v => {
          const slot = v === 'light' ? (Themes.find(u.themeLight || '', customs())?.mode === 'light' ? u.themeLight : 'light') : v === 'dark' ? (Themes.find(u.themeDark || '', customs())?.mode === 'dark' ? u.themeDark : 'dark') : 'system';
          await save({ theme: slot }); redraw();
        }),
      el('div', { class: 'sfield', 'data-sid': 'theme' }, el('div', { class: 'slabel' }, 'Theme'), search, chips, recent, count, gallery),
      el('div', { class: 'sfield', 'data-sid': 'accent' }, el('div', { class: 'slabel' }, 'Accent colour'),
        el('div', { class: 'shint' }, 'Overrides the theme’s accent for buttons, links, focus rings and selection. The theme underneath is unchanged.'), accents,
        el('div', { class: 'srow' }, el('label', { class: 'sinline' }, el('span', {}, 'Custom'), picker),
          el('button', { type: 'button', class: 'btn', disabled: !u.accent, onclick: async () => { await save({ accent: null }); redraw(); } }, 'Use the theme’s accent'))),
      radio('density', 'Density', 'Spacing in lists.', [['compact', 'Compact'], ['comfortable', 'Comfortable'], ['spacious', 'Spacious']], u.density || 'comfortable', async v => { await save({ density: v }); redraw(); }),
      el('fieldset', { class: 'sfield', 'data-sid': 'selStyle' }, el('legend', {}, 'Selected account'),
        el('div', { class: 'shint' }, 'How the account you are viewing is marked in the side panel. Tick as many as you like; with none ticked it is not marked.'),
        el('div', { class: 'sradios', role: 'group', 'aria-label': 'Selected account' }, ...SEL_STYLES.map(([v, t]) => el('label', { class: 'sradio' + (selList(u).includes(v) ? ' on' : '') },
          el('input', { type: 'checkbox', value: v, checked: selList(u).includes(v), onchange: async e => { const cur = new Set(selList(u)); if (e.target.checked) cur.add(v); else cur.delete(v); await save({ selStyles: SEL_STYLES.map(x => x[0]).filter(x => cur.has(x)) }); redraw(); } }), el('span', {}, t))))),
      el('div', { class: 'sfield', 'data-sid': 'selAccent' }, el('div', { class: 'slabel' }, 'Accent side of the two-halves row'),
        el('div', { class: 'shint' }, 'Used by the “Two halves” selected-account styles. By default it follows the app accent. The other half is the account’s own highlight colour.'),
        el('div', { class: 'swatches', role: 'group', 'aria-label': 'Accent side colour' },
          ...Themes.ACCENTS.map(([name, hex]) => el('button', { type: 'button', class: 'sw' + (u.selAccent === hex ? ' on' : ''), style: `background:${hex}`, title: name, 'aria-label': name, 'aria-pressed': String(u.selAccent === hex),
            onclick: async () => { await save({ selAccent: hex }); redraw(); } }, u.selAccent === hex ? '✓' : ''))),
        el('div', { class: 'srow' }, el('label', { class: 'sinline' }, el('span', {}, 'Custom'), selPicker),
          el('button', { type: 'button', class: 'btn', disabled: !u.selAccent, onclick: async () => { await save({ selAccent: null }); redraw(); } }, 'Use the app accent'))),
      radio('radius', 'Corners', null, [['sharp', 'Sharp'], ['subtle', 'Subtle'], ['rounded', 'Rounded']], u.radius || 'subtle', async v => { await save({ radius: v }); redraw(); }),
      radio('fontScale', 'Text size', null, [['small', 'Small'], ['default', 'Default'], ['large', 'Large'], ['xl', 'Extra large']], u.fontScale || 'default', async v => { await save({ fontScale: v }); redraw(); }),
      radio('motion', 'Motion', 'System follows your computer’s reduce-motion setting.', [['system', 'System'], ['reduced', 'Reduced'], ['off', 'Off']], u.motion || 'system', async v => { await save({ motion: v }); redraw(); }),
      drawBuilder(),
      el('div', { class: 'sfield', 'data-sid': 'resetAppearance' }, el('button', { type: 'button', class: 'btn', onclick: async () => {
        await save({ theme: 'system', themeLight: 'light', themeDark: 'dark', accent: null, density: 'comfortable', radius: 'subtle', fontScale: 'default', motion: 'system' }); redraw();
      } }, 'Reset appearance to defaults'), el('div', { class: 'shint' }, 'Your custom themes are kept.')));
  }

  // ---------- Custom theme builder
  const ed = { id: null, name: 'My theme', mode: 'light', bg: '#f4f6fa', panel: '#ffffff', ink: '#1b2430', accent: '#2563eb' };
  const loadFrom = (t, asNew) => { Object.assign(ed, { id: asNew ? null : (t.builtin ? null : t.id), name: asNew ? t.name + ' copy' : t.name, mode: t.mode, bg: t.bg, panel: t.panel, ink: t.ink, accent: t.accent }); };
  function drawBuilder() {
    const status = el('div', { class: 'shint', role: 'status', 'aria-live': 'polite' });
    const prevBox = el('div', { class: 'bprev' });
    const report = el('ul', { class: 'breport' });
    const row = (label, key) => {
      const inp = el('input', { type: 'color', value: ed[key], 'aria-label': label });
      inp.oninput = () => { ed[key] = inp.value; update(); };
      return el('label', { class: 'sinline' }, el('span', {}, label), inp);
    };
    const nameIn = el('input', { type: 'text', value: ed.name, maxlength: 40, 'aria-label': 'Theme name' });
    nameIn.oninput = () => { ed.name = nameIn.value; };
    const modeSel = el('select', { 'aria-label': 'Base mode' }, el('option', { value: 'light', selected: ed.mode === 'light' }, 'Light'), el('option', { value: 'dark', selected: ed.mode === 'dark' }, 'Dark'));
    modeSel.onchange = () => { ed.mode = modeSel.value; update(); };
    const line = (label, a, b, min) => { const r = Themes.contrast(a, b); return el('li', {}, `${r >= min ? '✓' : '⚠'} ${label}: ${r.toFixed(1)} : 1${r >= min ? '' : ` (below ${min}). The app will adjust it so it stays readable.`}`); };
    function update() {
      prevBox.replaceChildren(preview({ ...ed }));
      report.replaceChildren(line('Text on background', ed.ink, ed.bg, 4.5), line('Text on surface', ed.ink, ed.panel, 4.5), line('Accent on background', ed.accent, ed.bg, 3));
    }
    update();
    const mine = customs().find(t => t.id === ed.id);
    const mk = id => ({ id, name: ed.name.trim() || 'My theme', mode: ed.mode, bg: ed.bg, panel: ed.panel, ink: ed.ink, accent: ed.accent });
    const delBtn = el('button', { type: 'button', class: 'btn danger', disabled: !mine }, 'Delete');
    let armed = false;
    delBtn.onclick = async () => {
      if (!armed) { armed = true; delBtn.textContent = 'Click again to delete'; setTimeout(() => { armed = false; delBtn.textContent = 'Delete'; }, 4000); return; }
      const wasSelected = current().themeId === ed.id;
      await save({ customThemes: customs().filter(t => t.id !== ed.id), ...(wasSelected ? { theme: 'system' } : {}) });
      ed.id = null; redraw();
    };
    return el('details', { class: 'sfield builder', 'data-sid': 'customThemes', open: !!ed.id || view.builderOpen, ontoggle: e => { view.builderOpen = e.target.open; } },
      el('summary', {}, 'Custom themes'),
      el('p', { class: 'shint' }, 'Make your own theme from four colours. Everything else is derived and checked for contrast.'),
      el('div', { class: 'bgrid' },
        el('div', {}, el('label', { class: 'sinline' }, el('span', {}, 'Name'), nameIn), el('label', { class: 'sinline' }, el('span', {}, 'Base mode'), modeSel),
          row('Background', 'bg'), row('Surface', 'panel'), row('Text', 'ink'), row('Accent', 'accent'), report),
        prevBox),
      el('div', { class: 'srow' },
        el('button', { type: 'button', class: 'btn primary', onclick: async () => {
          const t = mk('custom-' + Math.random().toString(36).slice(2, 8));
          if (customs().length >= 30) { status.textContent = 'You can keep up to 30 custom themes.'; return; }
          await save({ customThemes: [...customs(), t], theme: t.id }); ed.id = t.id; view.fam = 'custom'; redraw();
        } }, 'Save as new theme'),
        el('button', { type: 'button', class: 'btn', disabled: !mine, onclick: async () => { await save({ customThemes: customs().map(t => t.id === ed.id ? mk(ed.id) : t) }); status.textContent = 'Updated.'; redraw(); } }, 'Update this theme'),
        el('button', { type: 'button', class: 'btn', onclick: () => { loadFrom(Themes.find(current().themeId, customs()), true); redraw(); } }, 'Duplicate current theme'),
        delBtn), status);
  }

  // ---------- About
  function drawAbout() {
    put(el('h4', {}, 'About'), el('img', { class: 'applogo', src: 'logo.png', alt: 'Session Browser logo', width: '72', height: '72', style: 'margin:0 0 12px' }),
      el('p', {}, 'Session Browser keeps each account of a website in its own isolated session.'),
      el('dl', { class: 'sabout', 'data-sid': 'aboutApp' }, el('dt', {}, 'Version'), el('dd', {}, S.appVersion ? 'v' + S.appVersion.split('.')[0] : ''), el('dt', {}, 'Build'), el('dd', {}, buildText().replace(/^Build /, '')),
        el('dt', {}, 'Themes'), el('dd', {}, `${Themes.BUILTIN.length} built in, ${customs().length} custom`)),
      el('h4', { style: 'margin-top:18px', 'data-sid': 'planned' }, 'Planned'),
      el('p', { class: 'shint' }, 'Ideas that are not built yet. Nothing here works today.'),
      el('ul', { class: 'splan' }, ...ROADMAP.map(r => el('li', {}, el('strong', {}, r.title), el('div', { class: 'shint' }, r.note)))));
  }
  // ---------- Resources: this computer, this app, each tab, each account in a tab. Refreshed every two seconds while shown.
  let resTimer = null, resOpen = new Set(), resData = null, resMsg = null;   // resMsg: { key, text } shown under the button that was used
  const resArmed = new Set();
  const fmt = n => n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(1) + ' GB' : Math.round(n / 1024 ** 2) + ' MB';
  const pct = (a, b) => b > 0 ? Math.max(0, Math.min(100, a / b * 100)) : 0;
  function drawResources() {
    clearInterval(resTimer);
    const mount = el('div', { class: 'resbody', 'data-sid': 'memoryUse' });
    // Free memory automatically: above the limit, the account used longest ago is unloaded first (see autofree.js). Changing the limit does not redraw the page, so dragging is smooth.
    const limit = ui().autoFreePercent || 85, autoOn = !!ui().autoFreeOn;
    const limitOut = el('output', { class: 'rout', 'aria-live': 'off' }, limit + '%');
    const limitBar = el('input', { type: 'range', min: '50', max: '98', step: '0.5', value: String(limit), disabled: !autoOn, 'aria-label': 'Memory use limit in percent', title: 'Memory use of the whole computer that starts the freeing' });
    limitBar.oninput = () => { limitOut.textContent = limitBar.value + '%'; };
    limitBar.onchange = async () => { await save({ autoFreePercent: Number(limitBar.value) }); };
    // Freeze accounts that have not been used for a while (see freezeSession in main.js), and keep scroll and typed text across an unload (off by default).
    const frzOn = ui().freezeOn === true, frzMin = ui().freezeMinutes || 5;
    const frzSel = el('select', { 'aria-label': 'Freeze after', disabled: !frzOn }, ...[2, 5, 10, 15, 30, 60].map(m => el('option', { value: String(m), selected: m === frzMin }, m < 60 ? m + ' minutes' : '1 hour')));
    frzSel.onchange = async () => { await save({ freezeMinutes: Number(frzSel.value) }); };
    const freezeBox = el('div', { class: 'autobox' },
      radio('freezeOn', 'Freeze accounts you are not using', 'A frozen account keeps everything on its page but stops running, so it uses no processor time and Windows can move its memory to the page file when it needs the room. It wakes the moment you select it. Never done to the account in view, or one that is loading, playing sound or working. Notifications from a frozen account do not arrive until you open it. If the page keeps running after the freeze is asked for, Resources says “Could not freeze” instead. A site may behave oddly when it wakes: turn this off if one does.',
        [['off', 'Off'], ['on', 'On']], frzOn ? 'on' : 'off', async v => { await save({ freezeOn: v === 'on' }); redraw(); }),
      el('div', { class: 'sfield', 'data-sid': 'freezeMinutes' }, el('label', { class: 'sinline' }, el('span', {}, 'Freeze after'), frzSel), el('div', { class: 'shint' }, 'Time since you last viewed the account.')),
      radio('freezePurge', 'Let go of spare memory first', 'Before freezing, the page runs a garbage collection to give back memory it no longer needs. Nothing on the page is lost. (In a test this brought a 350 MB page back to about 100 MB; real pages give back less.)',
        [['on', 'Yes'], ['off', 'No']], ui().freezePurge === false ? 'off' : 'on', async v => { await save({ freezePurge: v === 'on' }); redraw(); }));
    const restoreBox = radio('restoreOn', 'Keep where you were when an account is unloaded', 'When memory is freed by unloading an account, remember how far down the page you were and the text typed in ordinary text boxes, and put them back when the account loads again. Kept in memory only, and only into boxes that are still empty once the page has settled. Not for passwords or card boxes, or for rich editors such as chat message boxes. Pages that scroll inside a panel instead of the whole page are not restored.',
      [['off', 'Off'], ['on', 'On']], ui().restoreOn === true ? 'on' : 'off', async v => { await save({ restoreOn: v === 'on' }); redraw(); });
    // Header readouts: what is shown beside the address bar. CPU is off and RAM is on until chosen otherwise (see renderLayout in ui.js).
    const headerBox = el('div', { class: 'autobox' }, el('h5', { class: 'ssubhead' }, 'Header'),
      check({ class: 'sfield', 'data-sid': 'showCpu' }, 'showCpu', 'Show CPU use in the header', 'This app’s share of the processor, then the whole computer’s (for example 5% of 22%). Off by default.', ui().showCpu === true),
      check({ class: 'sfield', 'data-sid': 'showRam' }, 'showRam', 'Show RAM use in the header', 'This app’s share of the computer’s memory, then the whole computer’s, with the bar. On by default. With both unticked the header shows neither.', ui().showRam !== false));
    const autoStatus = el('div', { class: 'shint autostat', role: 'status' });
    const autoBox = el('div', { class: 'autobox' },
      radio('autoFreeOn', 'Free memory automatically', 'When the whole computer’s memory use goes above the limit, the pages of the accounts you used longest ago are unloaded first, one at a time, until use drops below it. Never unloaded: the page you are looking at, a page that is loading, playing sound or working (such as a chat writing a reply), or one you used in the last 2 minutes. Accounts stay signed in and load again when you open them. An unloaded page cannot show notifications until then.',
        [['off', 'Off'], ['on', 'On']], autoOn ? 'on' : 'off', async v => { await save({ autoFreeOn: v === 'on' }); redraw(); }),
      el('div', { class: 'sfield', 'data-sid': 'autoFreePercent' }, el('label', { class: 'sinline' }, el('span', {}, 'Start freeing when memory use is above'), limitBar, limitOut)),
      autoStatus);
    fill(content, el('h4', {}, 'Memory and speed'), el('p', { class: 'shint' }, 'Memory first for the whole computer, then this app, then each tab. Click a tab to see each of its accounts and when each was last used. “Free memory” unloads pages to give their memory back.'), headerBox, autoBox, freezeBox, restoreBox, mount);
    const bar = parts => el('div', { class: 'resbar', role: 'img', 'aria-label': parts.map(p => `${p.name} ${fmt(p.v)}`).join(', ') },
      ...parts.map(p => el('i', { class: p.cls, style: `width:${p.w}%`, title: `${p.name}: ${fmt(p.v)}` })));
    const line = (name, val, extra) => el('div', { class: 'resline' }, el('span', { class: 'rn2' }, name), extra ? el('span', { class: 'rx' }, extra) : null, el('b', {}, val));
    // "Free memory": click once to see what it does, click again to do it. The pages are unloaded (the account stays signed in and loads again when
    // opened); the page you are looking at is reloaded instead. Anything on a page that is not saved is lost, and so is a reply being written.
    // The result is shown under the row that was clicked (not at the top, where it could be scrolled out of sight). The button is never silently dead:
    // with nothing to free it says why.
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const freeBtn = (key, accts, emptyWhy = 'Nothing is open here.') => {
      const list = accts.filter(a => a.open), armed = resArmed.has(key);
      const inView = list.filter(a => a.current), unload = list.filter(a => !a.current), working = list.filter(a => a.busy);
      const doIt = async () => {
        if (!list.length) { resMsg = { key, text: emptyWhy }; paint(); return; }
        if (!armed) { resMsg = null; resArmed.add(key); setTimeout(() => { resArmed.delete(key); paint(); }, 7000); paint(); return; }
        resArmed.delete(key);
        let r; try { r = await sb.invoke('res:free', list.map(a => a.id)); } catch (e) { r = { ok: false, error: 'Could not free memory (' + ((e && e.message) || 'unknown error') + ').' }; }
        const parts = r.ok ? [r.value.freed.length ? 'Freed: ' + r.value.freed.join(', ') : '', r.value.reloaded.length ? 'Reloaded: ' + r.value.reloaded.join(', ') : '', r.value.skipped.length ? 'Skipped: ' + r.value.skipped.join(', ') : ''].filter(Boolean) : [];
        resMsg = { key, text: r.ok ? (parts.length ? parts.join('. ') + '.' : 'Nothing was freed.') : r.error };
        await poll();
      };
      const what = unload.length
        ? `This unloads ${plural(unload.length, 'open page')}.` + (inView.length ? ' The page you are looking at is reloaded instead.' : '')
        : 'This reloads the page you are looking at. Nothing is unloaded, because it is the one in view.';
      return { btn: el('button', { type: 'button', class: 'btn small' + (armed ? ' danger' : ''), title: list.length ? 'Unload these pages to free their memory' : emptyWhy, onclick: doIt }, armed ? 'Confirm' : 'Free memory'),
        warn: armed ? el('div', { class: 'reswarn', role: 'alert' },
          what + ' Accounts stay signed in and load again when you open them. Anything not saved on those pages (typed text, a video, a reply being written) is lost.'
          + (working.length ? ` Working right now: ${working.map(a => a.label).join(', ')}. This stops that work.` : ''))
          : resMsg && resMsg.key === key ? el('div', { class: 'resmsg', role: 'status' }, resMsg.text) : null };
    };
    const stamp = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const paintAuto = d => {
      if (!d || !d.auto || !d.auto.on) { autoStatus.textContent = d && d.auto && d.auto.last ? lastAuto(d.auto.last) : ''; return; }
      const a = d.auto, now = Math.round(d.system.usedPercent), msg = { watching: `Watching. Computer memory use is ${now}% (limit ${a.percent}%).`, freeing: `Memory use is ${now}%, above the limit. Unloading the account used longest ago…`,
        nothing: `Memory use is ${now}%, above the limit, but nothing can be unloaded right now: the rest are in view, busy, or used in the last 2 minutes.`, 'waiting-download': `Memory use is ${now}%, above the limit. Waiting for the download to finish first.`, off: '' }[a.state] || `Memory use is ${now}% (limit ${a.percent}%).`;
      autoStatus.textContent = msg + (a.last ? ' ' + lastAuto(a.last) : '');
    };
    const lastAuto = l => `Last time (${stamp(l.at)}): unloaded ${l.labels.join(', ') || 'nothing'}; memory ${l.from}% → ${l.to}%.`;
    const usedText = a => (a.frozen ? (a.frozen.ineffective ? 'Could not freeze (the page kept running)' : 'Frozen' + (a.frozen.before ? ` (was ${fmt(a.frozen.before)})` : '')) + ' · ' : '') + (a.viewing ? 'In view now' : a.lastUsed ? 'Last used ' + Ago.ago(a.lastUsed) : 'No use recorded yet');
    const paint = () => {
      const d = resData; paintAuto(d); if (!d) { fill(mount, el('p', { class: 'shint' }, 'Reading…')); return; }
      const t = d.system.total, sysOthers = d.system.others, appMem = d.app.mem, free = d.system.free;
      const unused = d.tabs.flatMap(x => x.accounts.filter(a => a.open && !a.current));
      const all = freeBtn('all', unused, 'Nothing to free: every other account is already closed (the one you are looking at is not included).');
      const kids = [
        el('h5', {}, 'This computer'),
        line('Total memory', fmt(t)),
        bar([{ name: 'Other programs and Windows', v: sysOthers, w: pct(sysOthers, t), cls: 'sys' }, { name: 'Session Browser', v: appMem, w: pct(appMem, t), cls: 'app' }, { name: 'Free', v: free, w: pct(free, t), cls: 'free' }]),
        line('Used by the system and other programs', fmt(sysOthers), Math.round(pct(sysOthers, t)) + '%'),
        line('Used by Session Browser', fmt(appMem), Math.round(pct(appMem, t) * 10) / 10 + '%'),
        line('Free', fmt(free), Math.round(pct(free, t)) + '%'),
        el('h5', {}, 'Session Browser'),
        line(`All of the app (${d.app.procs} processes)`, fmt(appMem), `CPU ${d.app.cpu.toFixed(1)}%`),
        line('Tabs and accounts', fmt(d.tabs.reduce((n, x) => n + x.mem, 0))),
        line('The app window, panels and helper processes', fmt(d.app.other)),
        el('div', { class: 'resact' }, all.btn, el('span', { class: 'shint' }, 'Frees every open account except the one you are looking at.')), all.warn,
        el('h5', {}, 'Tabs')
      ];
      for (const tab of d.tabs) {
        const open = resOpen.has(tab.id), f = freeBtn('t' + tab.id, tab.accounts.filter(a => !a.current), 'Nothing to free in this tab: no account is open apart from the one you are looking at.');
        kids.push(el('div', { class: 'restabrow' },
          el('button', { type: 'button', class: 'restab' + (open ? ' open' : ''), 'aria-expanded': String(open), onclick: () => { open ? resOpen.delete(tab.id) : resOpen.add(tab.id); paint(); } },
            el('span', { class: 'caret', 'aria-hidden': 'true' }, open ? '▾' : '▸'), el('span', { class: 'rn2' }, tab.label), el('span', { class: 'rx' }, `CPU ${tab.cpu.toFixed(1)}%`), el('b', {}, fmt(tab.mem))), f.btn), f.warn);
        if (open) kids.push(el('div', { class: 'resaccts' }, ...(tab.accounts.length ? tab.accounts.map(a => {
          const af = freeBtn('a' + a.id, [a]);
          return el('div', {}, el('div', { class: 'resline' + (a.open ? '' : ' off') },
            el('span', { class: 'rn2 two' }, el('span', {}, a.label), el('small', { class: 'rused' }, usedText(a))), el('span', { class: 'rx' }, a.open ? (a.shared ? 'shares a process' : `CPU ${a.cpu.toFixed(1)}%`) : 'not open'), el('b', {}, a.open && !a.shared ? fmt(a.mem) : '–'),
            a.open ? af.btn : el('span', { class: 'btn small ph', 'aria-hidden': 'true' }, 'Free memory')), af.warn);
        }) : [el('div', { class: 'shint' }, 'No accounts.')])));
      }
      if (!d.tabs.length) kids.push(el('div', { class: 'shint' }, 'No tabs open.'));
      const keep = content.scrollTop; fill(mount, ...kids.filter(Boolean)); content.scrollTop = keep;
    };
    const poll = async () => {
      if (settingsCat !== 'resources' || scrim.hidden) { clearInterval(resTimer); return; }
      const r = await sb.invoke('res:detail'); if (r.ok) { resData = r.value; paint(); }
    };
    paint(); poll(); resTimer = setInterval(() => { if (!resArmed.size) poll(); }, 2000);   // not redrawn while a confirmation is showing
  }

  // ---------- Status guide: what the rings, dots and bars on the account rows mean.
  function drawStatus() {
    const sample = (st, dot) => el('div', { class: 'item sample st-' + st }, el('span', { class: 'av' }, el('span', { class: 'avatar', style: 'background:hsl(210 45% 38%)' }, 'A'), el('i', { class: 'ring' }), dot ? el('span', { class: 'dot ' + dot }) : null));
    const entry = (visual, title, text) => el('div', { class: 'guide' }, el('div', { class: 'gv' }, visual), el('div', {}, el('div', { class: 'gt' }, title), el('div', { class: 'shint' }, text)));
    put(el('h4', {}, 'Status guide'),
      el('p', { class: 'shint' }, 'Each account in the list has a ring round its picture (what the page is doing), a dot on the picture (whether you are signed in) and sometimes a bar along the bottom (the page is loading). Point at an account to see the same words as a tooltip.'),
      el('h5', { class: 'gh', 'data-sid': 'statusRing' }, 'The ring: what the page is doing'),
      entry(sample('working'), 'Working: blue, spinning', 'The page is loading, playing sound, using noticeable processor time, or says it is busy (for example a chat that is writing a reply, or showing a Stop button).'),
      entry(sample('idle'), 'Idle: green, steady', 'The page is open and quiet.'),
      entry(sample('waiting'), 'Waiting: amber, pulsing', 'The page finished something (or its title changed) while you were looking at another account. Open the account to clear it.'),
      entry(sample('limited'), 'Limit reached: red, thick', 'The page shows a message that you are out of messages, credits or usage for now. It is found by looking for that kind of wording in the page’s alerts and banners, so a site that words it differently may not show it. It goes away when the page stops saying it.'),
      entry(sample('inactive'), 'Not open: grey, dashed', 'The account is closed: its page is unloaded to save memory. It stays signed in and opens when you click it.'),
      el('h5', { class: 'gh', 'data-sid': 'statusDot' }, 'The dot: are you signed in?'),
      entry(sample('idle', 'in'), 'Green: signed in', 'The site’s login cookies are there, or its page shows a signed-in sign (an account menu, a Log out link, a stored session).'),
      entry(sample('idle', 'out'), 'Red: signed out', 'The site asked for a password or the account was logged out.'),
      entry(sample('idle', 'unknown'), 'Hollow: not sure', 'Nothing clearly says signed in or out yet. Settings, Diagnostics shows what was looked at.'),
      el('h5', { class: 'gh', 'data-sid': 'statusBar' }, 'The bar and the row'),
      entry(el('div', { class: 'resbar gbar' }, el('i', { class: 'app', style: 'width:40%' })), 'Blue bar along the bottom', 'The page is loading. It is only for loading, not for a page that is busy (that is the spinning ring).'),
      entry(el('div', { class: 'item sample closed' }, el('span', { class: 'sub' }, 'Aa')), 'Faded row', 'A closed account. Click it to open it again.'),
      entry(el('div', { class: 'item sample sel gsel' }, el('span', { class: 'sub' }, 'Aa')), 'Highlighted row', 'The account you are looking at.'));
  }

  // ---------- Diagnostics: why is a sign-in (not) detected? Names and yes/no answers only, never cookie or page values.
  function drawDiagnostics() {
    const accts = S.sessions.filter(x => x.status === 'assigned'), ws = S.workspaces.find(w => w.id === S.activeWorkspaceId), cur = ws && ws.lastSessionId;
    const wname = x => (S.workspaces.find(w => w.id === x.workspaceId) || {}).label || '';
    const sel = el('select', { 'aria-label': 'Account to check' }, ...accts.map(x => el('option', { value: x.id, selected: x.id === cur ? 'selected' : null }, `${x.label} (${wname(x)})`)));
    const out = el('pre', { class: 'diagout', tabindex: '0', 'aria-live': 'polite' }, accts.length ? 'Choose an account and press Check.' : 'No accounts yet.');
    let text = '';
    const report = r => {
      const yes = v => v ? 'yes' : 'no', L = [];
      L.push('Session Browser sign-in report (cookie and page values are never included)');
      L.push(`App ${r.app}  |  Account: ${r.account} (${r.status})  |  Site: ${r.site}  |  Provider rules: ${r.provider}`);
      L.push(`Verdict shown: ${r.verdict}  |  Signed in judged by: ${r.signedInBy || '-'}  |  Ever signed in: ${yes(r.everSignedIn)}  |  Marked logged out: ${yes(r.markedLoggedOut)}`);
      L.push(`Page address: ${r.address}`);
      L.push('');
      L.push(`Cookies: ${r.cookiesTotal} in this account. Counted as a login for this site: ${r.cookiesThatCount.length ? r.cookiesThatCount.join(', ') : 'NONE'}`);
      if (r.page) {
        L.push('');
        L.push(`Page (${r.page.path}): password box showing: ${yes(r.page.hasPasswordBox)}  |  busy: ${yes(r.page.busy)}  |  limit message: ${r.page.limitMessage ? '“' + r.page.limitMessage + '”' : 'none'}`);
        L.push(`Stored entries that look like a login: ${r.page.storageEntries.length ? r.page.storageEntries.join(', ') : 'none'}`);
        L.push(`Parts of the page that look signed in: ${r.page.pageShowsSignedIn.length ? r.page.pageShowsSignedIn.join(', ') : 'none'}`);
      } else L.push('', 'The page did not answer (it is not open, or still loading).');
      L.push('', 'name | domain | flags | expires | this site | live | login-like');
      for (const c of r.cookies) L.push([c.name, c.domain, [c.httpOnly ? 'HttpOnly' : '', c.secure ? 'Secure' : '', c.sameSite].filter(Boolean).join('+') || '-', c.session ? 'session' : c.expires, yes(c.forThisSite), yes(c.live), yes(c.looksLikeLogin)].join(' | '));
      return L.join('\n');
    };
    const run = async () => { out.textContent = 'Checking…'; const r = await sb.invoke('diag:signin', sel.value); text = r.ok ? report(r.value) : 'Could not check: ' + r.error; out.textContent = text; };
    const copy = async () => { if (!text) return; try { await navigator.clipboard.writeText(text); copyBtn.textContent = 'Copied'; setTimeout(() => { copyBtn.textContent = 'Copy report'; }, 1500); } catch { const rg = document.createRange(); rg.selectNodeContents(out); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(rg); } };
    const copyBtn = el('button', { type: 'button', class: 'btn', onclick: copy }, 'Copy report');
    put(el('h4', {}, 'Diagnostics'),
      el('p', { class: 'shint' }, 'Shows what the app looks at to decide whether an account is signed in: the names and flags of its cookies, which of them count as a login, and what the open page shows. Values are never shown or copied, so the report is safe to share.'),
      el('div', { class: 'sfield', 'data-sid': 'signinCheck' }, el('div', { class: 'slabel' }, 'Sign-in check'), el('div', { class: 'wordadd' }, sel, el('button', { type: 'button', class: 'btn primary', disabled: !accts.length, onclick: run }, 'Check'), copyBtn), out));
  }
  // Features that were asked for and are not built yet.
  const ROADMAP = [
    { title: 'A different VPN for each account', note: 'Private Internet Access (PIA) built in, so every account session can connect through its own VPN. A future idea: not started.' }
  ];

  const DRAW = { general: drawGeneralPage, spelling: drawSpellingPage, tasks: drawTasksPage, privacy: drawPrivacyPage, appearance: drawAppearancePage, layout: drawLayoutPage, resources: drawResources, help: drawHelpPage };
  const CATS = SettingsIndex.CATEGORIES.map(([id, name]) => [id, name, DRAW[id]]);

  // ---------- Search settings (header). Finds settings only, never page content; see settingsindex.js. While a query is typed the results replace the
  // page, grouped by category, and the rail shows how many matches each category has. Choosing a result goes to that setting (never changes it).
  const sr = { on: false, q: '', list: [], active: 0, counts: null, cat: settingsCat, scroll: 0, flash: 0 };
  const queryIn = el('input', { type: 'text', id: 'set-query', class: 'sq', role: 'combobox', autocomplete: 'off', spellcheck: 'false', placeholder: 'Search settings', 'aria-label': 'Search settings', 'aria-controls': 'set-results', 'aria-expanded': 'false', 'aria-autocomplete': 'list' });
  const queryClear = el('button', { type: 'button', class: 'sqx', 'aria-label': 'Clear search', title: 'Clear search', hidden: true }, '×');
  const statusEl = el('p', { class: 'sstatus', role: 'status' });
  const ctx = () => ({ helloSupported: !!S.helloSupported, lookupOn: ui().synonymLookup !== false, autoOn: !!ui().autoFreeOn, freezeOn: ui().freezeOn === true });
  const themeList = () => all().map(t => ({ id: t.id, name: t.name, mode: t.mode }));
  const marked = (label, words) => el('span', { class: 'sl' }, ...SettingsIndex.mark(label, words).map(p => p.m ? el('mark', {}, p.t) : p.t));

  function drawResults() {
    const r = SettingsIndex.find(sr.q, ctx(), themeList());
    sr.list = r.flat; sr.counts = r.counts; sr.active = Math.min(sr.active, Math.max(0, r.flat.length - 1));
    drawNav();
    queryIn.setAttribute('aria-expanded', String(r.flat.length > 0));
    statusEl.textContent = r.flat.length ? `${r.flat.length} matching setting${r.flat.length === 1 ? '' : 's'}${r.moreThemes ? `, and ${r.moreThemes} more theme${r.moreThemes === 1 ? '' : 's'} (type more of the name)` : ''}` : `No settings match “${sr.q.trim()}”. Try another word.`;
    if (!r.flat.length) { fill(content, el('div', { class: 'sempty' }, statusEl.textContent)); queryIn.removeAttribute('aria-activedescendant'); return; }
    fill(content, el('div', { id: 'set-results', class: 'sresults', role: 'listbox', 'aria-label': 'Matching settings' },
      ...r.groups.map(g => el('div', { role: 'group', 'aria-label': g.label },
        el('div', { class: 'sgroup', 'aria-hidden': 'true' }, g.label),
        ...g.items.map(it => { const i = r.flat.indexOf(it);
          return el('div', { class: 'sres' + (i === sr.active ? ' sel' : ''), id: 'set-res-' + i, role: 'option', 'aria-selected': String(i === sr.active), 'data-i': String(i) },
            marked(it.label, r.words), it.section && it.kind !== 'theme' ? el('span', { class: 'ssec' }, ' · ' + it.section) : null,
            el('small', { class: it.disabled ? 'swhy' : '' }, it.helpText)); })))));
    queryIn.setAttribute('aria-activedescendant', 'set-res-' + sr.active);
    content.scrollTop = 0;
  }
  function pick(i) {
    if (!sr.list.length) return;
    sr.active = (i + sr.list.length) % sr.list.length;
    content.querySelectorAll('.sres').forEach(o => { const on = Number(o.dataset.i) === sr.active; o.classList.toggle('sel', on); o.setAttribute('aria-selected', String(on)); });
    queryIn.setAttribute('aria-activedescendant', 'set-res-' + sr.active);
    const o = $('#set-res-' + sr.active); if (o) o.scrollIntoView({ block: 'nearest' });
  }
  function onQuery() {
    sr.q = queryIn.value; queryClear.hidden = !sr.q;
    if (!sr.q.trim()) return endSearch();
    if (!sr.on) { sr.on = true; sr.cat = settingsCat; sr.scroll = content.scrollTop; clearInterval(resTimer); sr.active = 0; }
    else sr.active = 0;
    drawResults();
  }
  // Query cleared: back to the page and place it was at. restore = false when the caller is about to show something else.
  function endSearch(restore = true) {
    queryIn.value = ''; sr.q = ''; queryClear.hidden = true; statusEl.textContent = '';
    queryIn.setAttribute('aria-expanded', 'false'); queryIn.removeAttribute('aria-activedescendant');
    sr.list = []; sr.counts = null;
    if (!sr.on) return;
    sr.on = false; settingsCat = sr.cat;
    if (restore) { paintNow(); content.scrollTop = sr.scroll; } else drawNav();
  }
  function jump(it) {
    if (!it) return;
    endSearch(false);
    settingsCat = it.cat;
    if (it.kind === 'theme') { view.q = it.themeName; view.fam = 'all'; }   // the gallery's own search is filled in; the theme is not applied
    paintNow();
    const row = content.querySelector(`[data-sid="${it.kind === 'theme' ? 'theme' : it.id}"]`);
    if (!row) { content.scrollTop = 0; return; }
    if (row.tagName === 'DETAILS') row.open = true; else { const d = row.closest('details'); if (d) d.open = true; }
    document.querySelectorAll('.sfound').forEach(r => r.classList.remove('sfound'));
    clearTimeout(sr.flash); row.classList.add('sfound'); sr.flash = setTimeout(() => row.classList.remove('sfound'), 2000);
    let target = row.matches('input,select,textarea,button,summary') ? row : row.querySelector('input:not([disabled]),select:not([disabled]),textarea,button:not([disabled]),summary');
    if (it.kind === 'theme') target = row.querySelector('input.tsearch') || target;
    if (!target) { target = row; row.tabIndex = -1; }
    target.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center' });
  }
  queryIn.oninput = onQuery;
  queryClear.onclick = () => { endSearch(); queryIn.focus(); };
  queryIn.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' && sr.list.length) { e.preventDefault(); pick(sr.active + 1); }
    else if (e.key === 'ArrowUp' && sr.list.length) { e.preventDefault(); pick(sr.active - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); jump(sr.list[sr.active]); }
    else if (e.key === 'Escape' && queryIn.value) { e.preventDefault(); e.stopPropagation(); endSearch(); }   // the first Escape clears the query; the next closes Settings
  };
  const onResult = e => e.target.closest && e.target.closest('.sres');
  content = el('div', { class: 'scontent', onpointermove: e => { const o = onResult(e); if (o && Number(o.dataset.i) !== sr.active) pick(Number(o.dataset.i)); },
    onmousedown: e => { if (onResult(e)) e.preventDefault(); },   // keeps the focus in the search box
    onclick: e => { const o = onResult(e); if (o) jump(sr.list[Number(o.dataset.i)]); } });

  const drawNav = () => nav.replaceChildren(...CATS.map(([id, name]) => {
    const n = sr.counts ? (sr.counts[id] || 0) : null;
    return el('button', { type: 'button', class: 'snavitem' + (!sr.on && id === settingsCat ? ' on' : '') + (n === 0 ? ' dim' : ''), 'aria-current': !sr.on && id === settingsCat ? 'page' : null,
      onclick: () => { endSearch(false); settingsCat = id; redraw(); } }, name, n != null ? el('span', { class: 'scount' }, String(n)) : null);
  }));
  // Drawing straight away would show the OLD values: the app sends its new state a moment after it answers a change, so a radio button
  // seemed to need a second click before it showed the choice. redraw first asks for the current state, then draws. paintNow draws at once.
  const paintNow = () => {
    if (sr.on) { drawResults(); return; }   // a saved change while searching: keep showing the results
    const keep = content && content.scrollTop; drawNav(); (CATS.find(c => c[0] === settingsCat) || CATS[4])[2](); if (keep) content.scrollTop = keep;
  };
  redraw = async () => { try { const st = await sb.invoke('state:get'); if (st.ok) S = st.value; } catch { /* draw with what we have */ } if (!scrim.hidden) paintNow(); };

  nav = el('nav', { class: 'snav', 'aria-label': 'Settings categories' });
  fill(box, el('div', { class: 'shead' }, el('h3', { id: 'set-title' }, 'Settings'),
    el('div', { class: 'ssearch' }, queryIn, queryClear),
    el('button', { type: 'button', class: 'x', 'aria-label': 'Close settings', title: 'Close (Esc)', onclick: close }, '×')),
    statusEl,
    el('div', { class: 'sbody' }, nav, content));
  box.onkeydown = e => {
    if (e.key === '/' && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target.closest && e.target.closest('input,textarea,select,[contenteditable]'))) { e.preventDefault(); queryIn.focus(); return; }
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close(); }
  };
  scrim.onmousedown = e => { if (e.target === scrim) close(); };
  box._goto = id => { endSearch(false); settingsCat = id; paintNow(); };
  box._search = q => { queryIn.value = q; onQuery(); };   // for tests
  paintNow();
  // Desktop: the search box has the focus. Touch screens: the current category, so the keyboard does not pop up.
  sb.invoke('ui:modal', true).then(() => { scrim.hidden = false; if (matchMedia('(pointer: coarse)').matches) (nav.querySelector('.on') || nav.firstChild).focus(); else queryIn.focus(); });
}
