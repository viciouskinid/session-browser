'use strict';
// What the right-click menu shows, by what was clicked (like a mainstream browser). Pure: it turns the click's parameters and a
// set of actions into a menu template, so every case can be tested without a window.
//   misspelled word in a text field -> Spelling (one submenu at the very bottom of the menu: the suggestions, then a divider and Add to dictionary)
//   a single word -> Define (shows its definition; unless the app found the word misspelled), Synonyms (selected or misspelled, when looked up)
// Every item that has a picture names it in `icon` (see menuicons.js); the main process turns the name into the image.
//   link            -> Open link in new tab, Copy link address (or Copy email address)
//   image / media   -> Open in new tab, Copy image, Copy address, Save as
//   text field      -> Undo, Redo, Cut, Copy, Paste, Paste as plain text, Select all (no Cut/Copy in a password field)
//   selected text   -> Copy, Search the web for it
//   plain page      -> Back, Forward, Reload, Copy page address, Print
const isHttp = u => /^https?:\/\//i.test(String(u || ''));
const trunc = (t, n) => { t = String(t).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

function buildTemplate(p, a) {
  const t = [];
  const sep = () => { if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' }); };
  const ef = p.editFlags || {};
  const secret = p.isEditable && p.inputFieldType === 'password';
  let spellItem = null;   // the Spelling submenu goes last, below everything else

  if (p.isEditable && p.misspelledWord) {
    // All the suggested spellings live in one submenu, so the menu stays short however many there are. Add to dictionary closes the submenu, below a divider.
    const sug = (p.dictionarySuggestions || []).slice(0, 12);
    spellItem = { label: 'Spelling', icon: 'spell', submenu: [
      ...(sug.length ? sug.map(s => ({ label: s, click: () => a.replaceMisspelling(s) })) : [{ label: 'No spelling suggestions', enabled: false }]),
      { type: 'separator' },
      { label: 'Add to dictionary', icon: 'add', click: () => a.addToDictionary(p.misspelledWord) }] };
  }
  // The definition of the selected word is looked up when the item is clicked, so the menu never waits for it. The app passes defineWord only for a correctly spelled word.
  if (p.defineWord) { t.push({ label: `Define “${trunc(p.defineWord, 24)}”`, icon: 'define', click: () => a.define(p.defineWord) }); }
  // Synonyms for the selected (or misspelled) word, looked up by the app before the menu opens. They replace the word in a text box, or are copied.
  const syn = Array.isArray(p.synonyms) ? p.synonyms.filter(x => typeof x === 'string' && x).slice(0, 12) : [];
  if (syn.length) {
    const replaceable = p.misspelledWord ? 'replaceMisspelling' : (p.isEditable && ef.canCut ? 'insertText' : null);
    const word = String(p.synonymWord || p.misspelledWord || p.selectionText || '').trim().slice(0, 24);
    t.push({ label: replaceable ? `Synonyms for “${word}”` : `Synonyms for “${word}” (click to copy)`, icon: 'synonyms', submenu: syn.map(x => ({ label: x, click: () => (replaceable ? a[replaceable](x) : a.copyText(x)) })) });
    sep();
  } else if (p.defineWord) sep();
  if (p.linkURL) {
    if (/^mailto:/i.test(p.linkURL)) t.push({ label: 'Copy email address', icon: 'copy', click: () => a.copyText(p.linkURL.replace(/^mailto:/i, '').split('?')[0]) });
    else {
      if (isHttp(p.linkURL)) {
        t.push({ label: 'Open link in new tab', icon: 'newtab', click: () => a.openTab(p.linkURL) });
        if (a.openExternal) t.push({ label: 'Open link in system browser', icon: 'external', click: () => a.openExternal(p.linkURL) });
      }
      t.push({ label: 'Copy link address', icon: 'link', click: () => a.copyText(p.linkURL) });
    }
    sep();
  }
  if (p.mediaType === 'image' && p.srcURL) {
    if (isHttp(p.srcURL)) t.push({ label: 'Open image in new tab', icon: 'newtab', click: () => a.openTab(p.srcURL) });
    t.push({ label: 'Copy image', icon: 'image', click: () => a.copyImage(p.x, p.y) });
    if (isHttp(p.srcURL)) { t.push({ label: 'Copy image address', icon: 'link', click: () => a.copyText(p.srcURL) }); t.push({ label: 'Save image as…', icon: 'save', click: () => a.saveUrl(p.srcURL) }); }
    sep();
  } else if ((p.mediaType === 'video' || p.mediaType === 'audio') && isHttp(p.srcURL)) {
    t.push({ label: `Copy ${p.mediaType} address`, icon: 'link', click: () => a.copyText(p.srcURL) });
    t.push({ label: `Save ${p.mediaType} as…`, icon: 'save', click: () => a.saveUrl(p.srcURL) });
    sep();
  }
  if (p.isEditable) {
    if (a.suggestLogins) t.push({ label: 'Use a saved login…', icon: 'key', click: () => a.suggestLogins() }, { type: 'separator' });
    t.push({ label: 'Undo', icon: 'undo', enabled: !!ef.canUndo, click: () => a.edit('undo') }, { label: 'Redo', icon: 'redo', enabled: !!ef.canRedo, click: () => a.edit('redo') }, { type: 'separator' });
    if (!secret) t.push({ label: 'Cut', icon: 'cut', enabled: !!ef.canCut, click: () => a.edit('cut') }, { label: 'Copy', icon: 'copy', enabled: !!ef.canCopy, click: () => a.edit('copy') });
    t.push({ label: 'Paste', icon: 'paste', enabled: !!ef.canPaste, click: () => a.edit('paste') });
    if (!secret) t.push({ label: 'Paste as plain text', icon: 'pasteplain', enabled: !!ef.canPaste, click: () => a.edit('pasteAsPlainText') });
    t.push({ type: 'separator' }, { label: 'Select all', enabled: !!ef.canSelectAll, icon: 'selectall', click: () => a.edit('selectAll') });
  } else if (p.selectionText && p.selectionText.trim()) {
    t.push({ label: 'Copy', icon: 'copy', click: () => a.edit('copy') });
    t.push({ label: `Search the web for “${trunc(p.selectionText, 28)}”`, icon: 'search', click: () => a.search(p.selectionText.trim()) });
  } else if (!p.linkURL && !(p.mediaType && p.mediaType !== 'none')) {
    t.push({ label: 'Back', icon: 'back', enabled: !!a.canGoBack, click: () => a.back() }, { label: 'Forward', icon: 'forward', enabled: !!a.canGoForward, click: () => a.forward() }, { label: 'Reload', icon: 'reload', click: () => a.reload() },
      { type: 'separator' }, { label: 'Copy page address', icon: 'link', click: () => a.copyText(p.pageURL) }, { label: 'Print…', icon: 'print', click: () => a.print() }, { type: 'separator' }, { label: 'Select all', icon: 'selectall', click: () => a.edit('selectAll') });
  }
  while (t.length && t[t.length - 1].type === 'separator') t.pop();
  if (spellItem) { if (t.length) t.push({ type: 'separator' }); t.push(spellItem); }
  return t;
}

// The three-dot menu at the top right (it replaces the application menu). `s` = { hasPage, canSuggest, hasView, capturing }; `a` = the actions.
function buildMainMenu(s, a) {
  return [
    { label: 'Settings', icon: 'settings', click: () => a.settings() },
    { type: 'separator' },
    { label: 'Use a saved login…', icon: 'key', accelerator: 'CmdOrCtrl+Shift+L', enabled: !!(s.hasPage && s.canSuggest), click: () => a.suggestLogin() },
    { label: 'Open in system browser', icon: 'external', enabled: !!s.hasPage, click: () => a.external() },
    ...(s.capturing   // v75: a capture is running while the page is used
      ? [{ label: 'Finish saving this site', icon: 'save', click: () => a.saveFinish() }, { label: 'Cancel saving this site', icon: 'exit', click: () => a.saveCancel() }]
      : [{ label: 'Save this site\'s files', icon: 'save', enabled: !!s.hasPage, click: () => a.saveSite() }, { label: 'Record and save while I use the page', icon: 'save', enabled: !!s.hasPage, click: () => a.saveLive() }]),
    { label: 'Record site traffic…', icon: 'search', enabled: !!s.hasView, click: () => a.traffic() },
    { label: 'Site scripts…', icon: 'settings', click: () => a.scripts() },
    { type: 'separator' },
    { label: 'Exit', icon: 'exit', click: () => a.exit() }
  ];
}
module.exports = { buildTemplate, buildMainMenu };
