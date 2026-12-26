'use strict';
// The list of every setting in the Settings window, and the matcher behind the search box in its header (see skills/settings-ui, part B).
// Pure: shared by settings.js and the tests. Settings.js tags each row on the page with data-sid="<id>", and tests/settings-index.test.js fails
// if a tagged row has no entry here or an entry here has no row, so the list and the page cannot drift apart.
// An entry: id, cat (category id), section (the group within the page), label (the visible name), help (one line), keywords (extra words that
// should find it: "night" for dark mode), options (the choices it offers), and optionally reason(ctx) -> text when it is unavailable right now.
// Only names are listed, never stored values (no home address, no words from the custom dictionary, no passwords).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SettingsIndex = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CATEGORIES = [['general', 'General'], ['spelling', 'Spelling and words'], ['tasks', 'Timed actions'], ['privacy', 'Privacy and sign-in'], ['appearance', 'Appearance'], ['layout', 'Layout and accounts'], ['resources', 'Memory and speed'], ['help', 'Help']];
  // Settings that used to live on pages that were merged: openSettings('about') and the like still work.
  const OLD_PAGES = { status: 'help', about: 'help', diagnostics: 'privacy' };

  const REGISTRY = [
    // ---- General
    { id: 'home', cat: 'general', section: 'New tabs', label: 'Default home page for new tabs (+)', help: 'The address new tabs start on. Leave blank for an empty tab.', keywords: 'homepage start page url new tab address blank' },
    { id: 'engine', cat: 'general', section: 'Address bar', label: 'Search engine', help: 'Used when you type words instead of an address, and for “Search the web for…” in the right-click menu.', keywords: 'google bing duckduckgo ecosia brave search provider omnibox custom', options: 'DuckDuckGo Google Bing Brave Search Startpage Ecosia Qwant Yahoo Kagi Wikipedia Other (type the address)' },
    { id: 'devDock', cat: 'general', section: 'Tabs and windows', label: 'Developer console (F12)', help: 'Docked beside the page with icons, or in its own window.', keywords: 'devtools inspect elements console f12 dock undock panel', options: 'Docked beside the page In its own window' },
    { id: 'sameSiteOpen', cat: 'general', section: 'Tabs and windows', label: 'New windows opened by a page on the same website', help: 'Ask, open it in this account, or open it in a new tab.', keywords: 'popup pop-up new window link target blank', options: 'Ask me each time Open it in this account Open it in a new tab' },
    { id: 'spellLanguage', cat: 'spelling', section: 'Spelling and words', label: 'Spelling language', help: 'Used for red underlines and the Spelling suggestions in the right-click menu.', keywords: 'spellcheck spell check proofing language english australian dictionary underline' },
    { id: 'customWords', cat: 'spelling', section: 'Spelling and words', label: 'Custom dictionary', help: 'Words you added with Add to dictionary. They are known in every account.', keywords: 'add word remove word personal dictionary spelling' },
    { id: 'taskShow', cat: 'tasks', section: 'Timed actions', label: 'While a timed action runs', help: 'Keep the account hidden while a timed action runs, or show it so you can watch.', keywords: 'timed actions automation schedule hidden show watch background run', options: 'Keep it hidden Show the account' },
    { id: 'taskNotify', cat: 'tasks', section: 'Timed actions', label: 'Tell me about timed actions', help: 'Be told when a scheduled timed action fails, after every run, or never.', keywords: 'timed actions automation notify notification message failure toast', options: 'Only when one fails After every run Never' },
    { id: 'taskRetry', cat: 'tasks', section: 'Timed actions', label: 'If a timed action fails', help: 'Refresh the page (the saved address) and run the steps again: not at all, once (default) or twice.', keywords: 'timed actions automation retry again refresh reload fail failed error', options: 'Do not try again Refresh and try again once twice' },
    { id: 'taskRetrySafe', cat: 'tasks', section: 'Timed actions', label: 'Only try again if nothing has been sent yet', help: 'Skips the retry when the failed run had already pressed Enter or clicked after typing, so nothing is sent twice.', keywords: 'timed actions retry safe duplicate twice sent' },
    { id: 'taskDelay', cat: 'tasks', section: 'Timed actions', label: 'Start delay', help: 'Every scheduled timed action waits this long after its time before it starts. Default 30 seconds.', keywords: 'timed actions automation delay wait offset start later seconds', options: 'No delay 10 seconds 30 seconds 1 minute 2 minutes 5 minutes 10 minutes' },
    { id: 'taskCatchUp', cat: 'tasks', section: 'Timed actions', label: 'If the app was not running at the time', help: 'Run a late timed action if it is no more than a few minutes late, or skip it.', keywords: 'timed actions automation missed late catch up sleep closed skip', options: 'Skip it 5 minutes 10 minutes 30 minutes 1 hour Just run it however late always' },
    { id: 'taskAutoOpen', cat: 'tasks', section: 'Timed actions', label: 'A closed account at its time', help: 'Open a closed account in the background to run its timed action, or skip the run.', keywords: 'timed actions automation closed account open load background', options: 'Open it and run Skip the run' },
    { id: 'taskClipTime', cat: 'tasks', section: 'Timed actions', label: 'Offer to set a timed action when I copy a time or date', help: 'A card that offers to open Timed actions with the time or date you copied, or to move an existing one to it.', keywords: 'clipboard copy time overlay suggest timed action paste' },
    { id: 'taskAlarmMenu', cat: 'tasks', section: 'Timed actions', label: 'Show Alarm in the account menu', help: 'The Alarm… and Clear alarm entries of an account’s right-click menu (hidden unless switched on).', keywords: 'alarm context menu right click account hide show timer' },
    { id: 'taskShots', cat: 'tasks', section: 'Timed actions', label: 'Keep screenshots of a timed action that fails', help: 'A picture after every step of a run that fails, to see what the page showed. Kept in memory only.', keywords: 'timed actions automation screenshots pictures screen capture fail fault finding diagnose overlay' },
    { id: 'taskKeepAwake', cat: 'tasks', section: 'Timed actions', label: 'Keep the computer awake while timed actions are scheduled', help: 'Stops the computer sleeping while any account has a schedule switched on. Off by default.', keywords: 'timed actions automation sleep awake power wake schedule', options: '' },
    { id: 'taskPause', cat: 'tasks', section: 'Timed actions', label: 'All timed actions', help: 'Pause every schedule without losing any of them.', keywords: 'timed actions automation pause stop schedules disable', options: 'Running on schedule Paused' },
    { id: 'taskLog', cat: 'tasks', section: 'Timed actions', label: 'Timed action log', help: 'What timed actions ran since the app started: time, account, how it started and the result. Kept in memory only.', keywords: 'timed actions automation log history ran runs missed results', options: 'Clear log' },
    { id: 'taskStop', cat: 'tasks', section: 'Timed actions', label: 'Stop all running timed actions now', help: 'Stops every timed action that is running or waiting.', keywords: 'timed actions automation stop cancel abort emergency', options: '' },
    { id: 'hoverSpell', cat: 'spelling', section: 'Spelling and words', label: 'Spelling suggestions on hover', help: 'Rest the pointer on a misspelled word to see suggested spellings under it, without the right-click menu.', keywords: 'spell spelling suggestions hover correct misspelled word typo underline autocorrect pointer popup', options: 'Show on hover Don’t show' },
    { id: 'dblSpell', cat: 'spelling', section: 'Spelling and words', label: 'Double-click to correct a word', help: 'Double-click a misspelled word to replace it with the first suggestion.', keywords: 'spell spelling double click correct autocorrect fix typo first suggestion' },
    { id: 'spellLog', cat: 'spelling', section: 'Spelling and words', label: 'Spelling corrections', help: 'A list of words you corrected and what they became, with export to CSV.', keywords: 'spell spelling log history corrections export csv misspelt changed' },
    { id: 'synonymLookup', cat: 'spelling', section: 'Spelling and words', label: 'Definitions and synonyms', help: 'Define and Synonyms in the right-click menu. Turn off to look nothing up.', keywords: 'define synonym thesaurus meaning lookup look up word privacy', options: 'Look up words Don’t look up' },
    { id: 'dictionarySource', cat: 'spelling', section: 'Spelling and words', label: 'Dictionary', help: 'Where definitions and synonyms come from. Only the one word is sent to an online dictionary.', keywords: 'datamuse wiktionary free dictionary api wordnet offline definitions synonyms source online', options: 'Datamuse Free Dictionary API Wiktionary Built-in offline dictionary',
      reason: c => c.lookupOn === false ? 'Unavailable while “Definitions and synonyms” is set to Don’t look up.' : '' },
    { id: 'saveHistory', cat: 'privacy', section: 'Privacy', label: 'Recent pages', help: 'Remember every page you open (address and title) so you can find it in Search.', keywords: 'history browsing remember privacy search pages', options: 'Remember Don’t remember' },
    { id: 'clearHistory', cat: 'privacy', section: 'Privacy', label: 'Clear recent pages', help: 'Removes the list of recent pages.', keywords: 'delete history erase browsing privacy' },
    { id: 'hello', cat: 'privacy', section: 'Privacy', label: 'Saved passwords and Windows Hello', help: 'Ask Windows (PIN, fingerprint or face) before saved logins can be shown, filled or changed.', keywords: 'password lock biometric pin fingerprint face vault security login lock after timeout', options: 'Off Require Windows Hello Lock after 1 min 5 min 15 min 1 hour',
      reason: c => c.helloSupported === false ? 'Unavailable: Windows Hello is only available on Windows.' : '' },
    { id: 'peakSpeed', cat: 'general', section: 'Downloads', label: 'Fastest download speed recorded', help: 'The fastest speed of any download, with its date and time.', keywords: 'bandwidth mbps record fastest reset' },
    { id: 'autoRename', cat: 'general', section: 'Downloads', label: 'Rename the existing file automatically when a name is taken', help: 'The new file takes the name and the old one becomes name (1); Revert in the list undoes it.', keywords: 'downloads rename existing file same name duplicate clash swap revert suffix number' },
    { id: 'hideSite', cat: 'general', section: 'Capture site', label: 'Capture: remove the website’s address from traffic.md', help: 'The address becomes site.example in that file.', keywords: 'capture traffic export redact domain hide share privacy' },
    { id: 'captureReplyMB', cat: 'general', section: 'Capture site', label: 'Capture: largest reply kept', help: 'A longer reply is cut off, and you are told.', keywords: 'traffic record limit size response text cut off mb', options: '1 MB 2 MB 4 MB 8 MB 16 MB 32 MB' },
    { id: 'captureTotalMB', cat: 'general', section: 'Capture site', label: 'Capture: most traffic kept', help: 'Kept in memory while the app runs.', keywords: 'traffic record limit size total memory mb', options: '50 MB 100 MB 200 MB 400 MB' },
    { id: 'saveFileMB', cat: 'general', section: 'Capture site', label: 'Capture: largest file', help: 'A larger file is left out, and you are told.', keywords: 'save site files limit size model glb video mb', options: '50 MB 100 MB 150 MB 250 MB' },
    { id: 'saveTotalMB', cat: 'general', section: 'Capture site', label: 'Capture: most saved files', help: 'Saving stops adding files at this size.', keywords: 'save site files limit size total mb', options: '200 MB 400 MB 600 MB 1000 MB' },
    { id: 'downloadDir', cat: 'general', section: 'Downloads', label: 'Download folder', help: 'Where downloaded files go. Change it, open it, or go back to the default.', keywords: 'downloads save location directory path files' },
    // ---- Appearance
    { id: 'mode', cat: 'appearance', section: 'Theme', label: 'Mode', help: 'System follows your computer’s light/dark setting.', keywords: 'dark light night day colour color scheme system automatic', options: 'Light Dark System' },
    { id: 'theme', cat: 'appearance', section: 'Theme', label: 'Theme', help: 'Choose from the gallery of themes. Search it by name.', keywords: 'themes gallery colours colors palette skin look' },
    { id: 'accent', cat: 'appearance', section: 'Theme', label: 'Accent colour', help: 'Overrides the theme’s accent for buttons, links, focus rings and selection.', keywords: 'accent color highlight swatch custom picker' },
    { id: 'density', cat: 'layout', section: 'Layout', label: 'Density', help: 'Spacing in lists.', keywords: 'spacing padding compact roomy', options: 'Compact Comfortable Spacious' },
    { id: 'selStyle', cat: 'layout', section: 'Layout', label: 'Selected account', help: 'How the account you are viewing is marked in the side panel. Tick any of: fill, edge bars, outline, bold, colour, underline, dot, arrow, ring.', keywords: 'selected highlight current active account marker indicator row side panel outline bar checkbox', options: 'Filled background Filled left half only 45 degree split diagonal Filled right half only Bar on the left edge Bar on the right edge Outline Bold name accent colour Underlined Dot Arrow Ring around the picture' },
    { id: 'selAccent', cat: 'layout', section: 'Selected account', label: 'Accent side of the two-halves row', help: 'The colour used on the accent side of the two-halves selected-account style. By default it follows the app accent.', keywords: 'selected account half colour accent choose pick custom two halves split', options: 'Use the app accent' },
    { id: 'radius', cat: 'layout', section: 'Layout', label: 'Corners', help: 'How round the corners of buttons and boxes are.', keywords: 'radius rounded sharp square border', options: 'Sharp Subtle Rounded' },
    { id: 'fontScale', cat: 'layout', section: 'Layout', label: 'Text size', help: 'Size of the text in the app.', keywords: 'font zoom bigger larger smaller scale accessibility', options: 'Small Default Large Extra large' },
    { id: 'motion', cat: 'layout', section: 'Layout', label: 'Motion', help: 'System follows your computer’s reduce-motion setting.', keywords: 'animation animations reduce motion accessibility transitions', options: 'System Reduced Off' },
    { id: 'customThemes', cat: 'appearance', section: 'Custom themes', label: 'Custom themes', help: 'Make your own theme from four colours; contrast is checked.', keywords: 'create theme builder background surface text colour save duplicate delete' },
    { id: 'resetAppearance', cat: 'appearance', section: 'Custom themes', label: 'Reset appearance to defaults', help: 'Puts the theme, accent, density, corners, text size and motion back. Custom themes are kept.', keywords: 'restore default reset' },
    // ---- Resources
    { id: 'showCpu', cat: 'resources', section: 'Header', label: 'Show CPU use in the header', help: 'Shows this app’s processor use, then the whole computer’s, beside the address bar. Off by default.', keywords: 'cpu processor usage readout top bar toolbar show hide percent', options: 'Show Hide' },
    { id: 'showRam', cat: 'resources', section: 'Header', label: 'Show RAM use in the header', help: 'Shows this app’s memory use, then the whole computer’s, with a bar, beside the address bar. On by default.', keywords: 'ram memory usage readout top bar toolbar show hide percent', options: 'Show Hide' },
    { id: 'autoFreeOn', cat: 'resources', section: 'Free memory', label: 'Free memory automatically', help: 'Unloads the pages of the accounts used longest ago when the computer’s memory use goes above the limit.', keywords: 'ram memory unload sleep suspend performance slow auto', options: 'Off On' },
    { id: 'autoFreePercent', cat: 'resources', section: 'Free memory', label: 'Start freeing when memory use is above', help: 'The memory use of the whole computer that starts the freeing.', keywords: 'limit percent threshold ram slider',
      reason: c => c.autoOn === false ? 'Unavailable until “Free memory automatically” is On.' : '' },
    { id: 'freezeOn', cat: 'resources', section: 'Freeze', label: 'Freeze accounts you are not using', help: 'A frozen account keeps its page but stops running, so it uses no processor time and Windows can move its memory to the page file.', keywords: 'suspend pause sleep idle background ram memory page file pagefile hibernate performance', options: 'Off On' },
    { id: 'freezeMinutes', cat: 'resources', section: 'Freeze', label: 'Freeze after', help: 'How long since you last viewed an account before it is frozen.', keywords: 'minutes time idle delay timer 2 5 10 15 30 hour', options: '2 minutes 5 minutes 10 minutes 15 minutes 30 minutes 1 hour',
      reason: c => c.freezeOn === false ? 'Unavailable until “Freeze accounts you are not using” is On.' : '' },
    { id: 'freezePurge', cat: 'resources', section: 'Freeze', label: 'Let go of spare memory first', help: 'Before freezing, the page runs a garbage collection to give back memory it no longer needs. Nothing on the page is lost.', keywords: 'purge garbage collection gc cache release ram', options: 'Yes No',
      reason: c => c.freezeOn === false ? 'Unavailable until “Freeze accounts you are not using” is On.' : '' },
    { id: 'restoreOn', cat: 'resources', section: 'Unloading', label: 'Keep where you were when an account is unloaded', help: 'Remember the scroll position and typed text of an unloaded account and put them back when it loads again.', keywords: 'restore scroll position typed text form draft reload unload remember', options: 'Off On' },
    { id: 'memoryUse', cat: 'resources', section: 'Memory use', label: 'Memory use of this computer, the app and each tab', help: 'Free memory buttons for every account, and when each was last used.', keywords: 'ram usage cpu processes unload free memory button tabs accounts' },
    // ---- Status guide
    { id: 'statusRing', cat: 'help', section: 'Guide', label: 'The ring: what the page is doing', help: 'Working, idle, waiting, limit reached, not open.', keywords: 'status working idle waiting limit reached spinning blue green amber red grey' },
    { id: 'statusDot', cat: 'help', section: 'Guide', label: 'The dot: are you signed in?', help: 'Green signed in, red signed out, hollow not sure.', keywords: 'signed in logged in out login indicator green red hollow' },
    { id: 'statusBar', cat: 'help', section: 'Guide', label: 'The bar and the row', help: 'The loading bar, a faded closed account, the highlighted account.', keywords: 'loading progress closed faded highlighted' },
    // ---- Diagnostics
    { id: 'signinCheck', cat: 'privacy', section: 'Sign-in', label: 'Sign-in check', help: 'Shows why an account is judged signed in or out, as a report safe to share.', keywords: 'diagnose debug cookies login detection report copy troubleshoot' },
    // ---- About
    { id: 'aboutApp', cat: 'help', section: 'About', label: 'Version and build', help: 'The version, the build stamp and how many themes there are.', keywords: 'about version build number release info' },
    { id: 'planned', cat: 'help', section: 'About', label: 'Planned', help: 'Ideas that are not built yet: a VPN for each account.', keywords: 'roadmap future upcoming vpn pia' }
  ];

  // Case- and accent-insensitive.
  const fold = s => String(s == null ? '' : s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const wordsOf = q => fold(q).split(/\s+/).filter(Boolean);
  const catLabel = id => (CATEGORIES.find(c => c[0] === id) || [id, id])[1];

  // Every word of the query must be found somewhere. Rank: the whole label, a label that starts with it, the label, keywords, options,
  // category and section, then the helper text. Returns 0 when something is not found.
  function score(item, words) {
    const f = [[fold(item.label), 50], [fold(item.keywords), 30], [fold(item.options), 20], [fold(catLabel(item.cat) + ' ' + (item.section || '')), 10], [fold(item.help), 5]];
    let total = 0;
    for (const w of words) { const hit = f.find(([s]) => s.includes(w)); if (!hit) return 0; total += hit[1]; }
    const label = f[0][0], phrase = words.join(' ');
    return total + (label === phrase ? 100 : label.startsWith(phrase) ? 50 : 0);
  }

  // The entries, with the reason a setting is unavailable (if any) put into its helper text. ctx = { helloSupported, lookupOn, autoOn }.
  function entries(ctx = {}) {
    return REGISTRY.map(e => { const why = e.reason ? e.reason(ctx) : ''; return { ...e, disabled: !!why, why, helpText: why ? why : e.help }; });
  }

  // themes: [{ id, name, mode }] from the theme gallery. A theme is found by name only; choosing it shows it in the gallery, it never applies it.
  const THEME_CAP = 5;
  function find(query, ctx = {}, themes = []) {
    const words = wordsOf(query);
    if (!words.length) return { words, groups: [], flat: [], counts: {}, moreThemes: 0 };
    let hits = entries(ctx).map(e => ({ ...e, score: score(e, words) })).filter(e => e.score > 0);
    const th = (themes || []).filter(t => { const n = fold(t.name); return words.every(w => n.includes(w)); });
    const exact = t => fold(t.name) === words.join(' ');
    th.slice(0, THEME_CAP).forEach(t => hits.push({ id: 'theme:' + t.id, cat: 'appearance', section: 'Theme gallery', label: t.name, help: (t.mode === 'dark' ? 'Dark' : 'Light') + ' theme. Shows it in the gallery without applying it.', helpText: (t.mode === 'dark' ? 'Dark' : 'Light') + ' theme. Shows it in the gallery without applying it.',
      kind: 'theme', themeId: t.id, themeName: t.name, disabled: false, why: '', score: exact(t) ? 150 : 15 }));
    hits = hits.sort((a, b) => b.score - a.score);
    const groups = new Map();   // insertion order: the category with the best hit comes first
    for (const h of hits) { if (!groups.has(h.cat)) groups.set(h.cat, { cat: h.cat, label: catLabel(h.cat), items: [] }); groups.get(h.cat).items.push(h); }
    const list = [...groups.values()], counts = {};
    list.forEach(g => { counts[g.cat] = g.items.length; });
    return { words, groups: list, flat: list.flatMap(g => g.items), counts, moreThemes: Math.max(0, th.length - THEME_CAP) };
  }

  // The label cut into pieces, the parts that matched marked, so the page can underline them: [{ t: 'Search ', m: false }, { t: 'engine', m: true }].
  function mark(label, words) {
    const s = String(label), f = fold(s), same = f.length === s.length;   // an accent that folds away would shift the positions: then nothing is marked
    if (!same) return [{ t: s, m: false }];
    const on = new Array(s.length).fill(false);
    for (const w of words) for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + w.length)) for (let k = i; k < i + w.length; k++) on[k] = true;
    const out = [];
    for (let i = 0; i < s.length; i++) { const last = out[out.length - 1]; if (last && last.m === on[i]) last.t += s[i]; else out.push({ t: s[i], m: on[i] }); }
    return out;
  }

  return { CATEGORIES, OLD_PAGES, REGISTRY, fold, wordsOf, score, entries, find, mark, THEME_CAP };
});
