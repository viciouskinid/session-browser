'use strict';
// Password-manager helper loaded into website pages (main frame only, sandboxed, context-isolated).
// It exposes NOTHING to the page: the page's own scripts cannot call it or read from it.
//  - When you submit a login (a trusted click/Enter, never a script-made event) it tells the app the username and
//    password so the app can offer to save them. The page's address is taken by the app itself, not from here.
//  - When you choose a saved login from the key button, the app sends it here and it is typed into the visible fields.
const { ipcRenderer, webFrame } = require('electron');

const visible = el => {
  const r = el.getBoundingClientRect(), s = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
};
const passwordFields = root => [...root.querySelectorAll('input[type=password]')].filter(visible);
const TEXTLIKE = /^(text|email|tel)$/i;

function usernameFieldFor(pw) {
  const scope = pw.form || document;
  const cands = [...scope.querySelectorAll('input')].filter(i => i !== pw && visible(i) && TEXTLIKE.test(i.type || 'text'));
  const before = cands.filter(i => i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING);   // fields that come before the password
  const list = before.length ? before : cands;
  return list.find(i => /user|email|login/i.test((i.autocomplete || '') + (i.name || '') + (i.id || ''))) || list[list.length - 1] || null;
}

// The field that takes the username or email: one that says so (type, name, id, placeholder, label). With loose = true, the only text box
// on the page also counts (a one-field sign-in step).
const USERHINT = /user|e-?mail|login|identifier|account/i;
function findUserField(loose) {
  const all = [...document.querySelectorAll('input')].filter(i => visible(i) && TEXTLIKE.test(i.type || 'text') && !i.readOnly && !i.disabled);
  const hinted = all.find(i => /^email$/i.test(i.type) || USERHINT.test([i.autocomplete, i.name, i.id, i.placeholder, i.getAttribute('aria-label')].join(' ')));
  return hinted || (loose && all.length === 1 ? all[0] : null);
}
// Two-step sign-ins (username page, then password page) only show one field at a time: remember the last username typed.
let lastUsername = '';
document.addEventListener('input', e => {
  const t = e.target;
  if (t instanceof HTMLInputElement && TEXTLIKE.test(t.type || 'text') && !passwordFields(document).length && t.value) lastUsername = t.value.slice(0, 320);
}, true);

// First step of a two-step sign-in: tell the app which username was entered, so the password page can be saved with it.
function noteUsername() {
  if (lastUsername && !passwordFields(document).length) ipcRenderer.send('pm:username', { username: lastUsername });
}
function capture(pw) {
  const password = pw.value;
  if (!password) return;
  const u = usernameFieldFor(pw);
  ipcRenderer.send('pm:captured', { username: ((u && u.value) || lastUsername || '').slice(0, 320), password: password.slice(0, 1024) });
}
document.addEventListener('submit', e => {
  const pw = e.target instanceof HTMLFormElement ? passwordFields(e.target)[0] : null;
  if (pw) capture(pw); else noteUsername();
}, true);
document.addEventListener('keydown', e => {
  if (!e.isTrusted || e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
  if (e.target.type === 'password') capture(e.target); else noteUsername();
}, true);
document.addEventListener('click', e => {
  if (!e.isTrusted || !(e.target instanceof Element)) return;
  const b = e.target.closest('button,input[type=submit],[role=button]');
  if (!b) return;
  const pw = passwordFields(b.form || document)[0];
  if (pw) capture(pw); else noteUsername();
}, true);

// Tell the app whether this page shows a password field. After a login is submitted, a page that no longer asks for one
// (and a server-side sign-in) is how the app knows the login worked, so a password is only offered for saving then.
let lastKey = null, reportTimer = null;
// Some sites keep the login in the page's own storage, not in cookies (single-page apps, static sites with a token). A stored value
// under a name like token / jwt / auth / session is evidence that this account is signed in. Only the YES/NO leaves the page.
const AUTHKEY = /(^|[._:\/-])(access[_-]?token|id[_-]?token|refresh[_-]?token|auth[_-]?token|token|jwt|bearer|session([_-]?(id|token))?|auth|credentials?)($|[._:\/-])/i;
function storageAuth() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); if (!AUTHKEY.test(k)) continue;
      const v = localStorage.getItem(k); if (v && v.length >= 16 && !/^(null|undefined|false|true)$/i.test(v)) return true;
    }
  } catch { /* storage blocked: no evidence */ }
  return false;
}
// Many apps keep the login in a cookie the page cannot read and nothing useful in storage, but they do show it: an account or profile menu
// for the signed-in person, or a Log out link. Seeing one is evidence of a sign-in (only the YES/NO leaves the page). A page that is
// asking for a password is never counted.
const ACCOUNT_UI = /(^|[^a-z])(user|account|profile|avatar)[-_ ]?(menu|button|dropdown|switcher|picker)([^a-z]|$)/i;
const LOGOUT_WORD = /^\s*(log\s?out|sign\s?out|log\s?off)\s*$/i;
function uiSignedIn() {
  try {
    if (passwordFields(document).length) return false;
    for (const el of document.querySelectorAll('[data-testid],[id],[aria-label],[data-sidebar-account]')) {
      const tag = (el.getAttribute('data-testid') || '') + ' ' + (el.id || '');
      if ((el.hasAttribute('data-sidebar-account') || ACCOUNT_UI.test(tag) || ACCOUNT_UI.test(el.getAttribute('aria-label') || '')) && visible(el)) return true;
    }
    for (const a of document.querySelectorAll('a[href],button')) {
      const h = a.getAttribute('href') || '';
      if ((/\/(log-?out|sign-?out)(\/|\?|$)/i.test(h) || LOGOUT_WORD.test(a.textContent || '')) && visible(a)) return true;
    }
  } catch { /* no evidence */ }
  return false;
}
function reportPage() {
  const hasPassword = passwordFields(document).length > 0;
  const hasUser = !hasPassword && !!findUserField(false);
  const sa = storageAuth() || uiSignedIn();
  const key = hasPassword + '|' + hasUser + '|' + sa;
  if (key !== lastKey) { lastKey = key; ipcRenderer.send('pm:page', { hasPassword, hasUser, storageAuth: sa }); }
}
const schedule = () => { clearTimeout(reportTimer); reportTimer = setTimeout(reportPage, 400); };
window.addEventListener('DOMContentLoaded', schedule);
window.addEventListener('load', schedule);
window.addEventListener('storage', schedule);
setInterval(() => { if (!document.hidden) reportPage(); }, 5000);   // a token written without any page change
new MutationObserver(schedule).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'style', 'class', 'hidden'] });

// Is the page itself working on something? A chat streaming its reply marks the reply (data-is-streaming) and swaps Send for a Stop button.
// CPU use alone misses that, because streaming text is light work. Reported to the app only when it changes.
const STOP_WORD = /^\s*(stop|cancel)( (generating|generation|response|responding|streaming|answer|run|thinking|reply))?\s*$/i;
let lastBusy = false, busyTimer = null;
function pageIsBusy() {
  try {
    if (document.querySelector('[data-is-streaming="true"],[data-perf-row-streaming="true"],[data-testid="stop-button"],[data-testid="stop-response-button"],.result-streaming')) return true;
    for (const b of document.querySelectorAll('button[aria-label],[role="button"][aria-label]')) if (STOP_WORD.test(b.getAttribute('aria-label') || '') && visible(b)) return true;
  } catch { /* unknown: not busy */ }
  return false;
}
// "Out of messages / credits": the page says a limit was reached. Looked for only in notice-like places (alerts, status regions, banners), not in
// ordinary page text, and only text that is actually on screen.
const LIMIT_RE = /out of (free )?(messages|credits|usage|tokens|quota)|(hit|reached|exceeded) (your|the) [a-z ]{0,24}(limit|quota|cap)|(usage|message|rate|daily|weekly|free) (limit|quota) (reached|exceeded|hit)|limit (reached|exceeded)|no (more )?(messages|credits|usage) (left|remaining)|(limit|usage|messages?) resets? (at|in|on|tomorrow)|resets? (at|in|on|tomorrow) /i;
function limitMessage() {
  try {
    for (const el of document.querySelectorAll('[role="alert"],[role="status"],[data-cds*="Notice" i],[data-testid*="limit" i],[data-testid*="banner" i],[data-testid*="notice" i]')) {
      const t = (el.textContent || '').trim(); if (!t || t.length > 400 || !LIMIT_RE.test(t)) continue;
      const r = el.getBoundingClientRect(); if (r.width > 20 && r.height > 12 && visible(el)) return t.slice(0, 160);
    }
  } catch { /* none */ }
  return '';
}
let lastLimit = false;
function checkBusy() { busyTimer = null; const b = pageIsBusy(), l = !!limitMessage(); if (b !== lastBusy || l !== lastLimit) { lastBusy = b; lastLimit = l; ipcRenderer.send('page:busy', b, l); } }
const scheduleBusy = () => { if (!busyTimer) busyTimer = setTimeout(checkBusy, 400); };
new MutationObserver(scheduleBusy).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-is-streaming', 'data-perf-row-streaming', 'aria-label', 'aria-busy'] });
// The Settings > Diagnostics page asks what this page shows of a sign-in. Only names and yes/no answers go back, never values.
ipcRenderer.on('diag:ask', (_e, token) => {
  const out = { path: location.pathname, hasPasswordBox: passwordFields(document).length > 0, storageEntries: [], pageShowsSignedIn: [], limitMessage: limitMessage(), busy: pageIsBusy() };
  try {
    for (const st of [localStorage, sessionStorage]) for (let i = 0; i < st.length && out.storageEntries.length < 25; i++) { const k = st.key(i); if (AUTHKEY.test(k)) out.storageEntries.push((st === localStorage ? 'local: ' : 'session: ') + k.slice(0, 60)); }
  } catch { /* storage not readable */ }
  try {
    for (const el of document.querySelectorAll('[data-testid],[id],[aria-label],[data-sidebar-account]')) {
      const tag = (el.getAttribute('data-testid') || '') + ' ' + (el.id || '');
      if (out.pageShowsSignedIn.length < 8 && (el.hasAttribute('data-sidebar-account') || ACCOUNT_UI.test(tag) || ACCOUNT_UI.test(el.getAttribute('aria-label') || '')) && visible(el)) out.pageShowsSignedIn.push((el.getAttribute('data-testid') || el.id || el.getAttribute('aria-label') || 'data-sidebar-account').slice(0, 60));
    }
  } catch { /* none */ }
  ipcRenderer.send('diag:reply', token, out);
});
// The right-click menu asks whether a selected word is spelled correctly (Chromium's own spell checker, with the user's added words). Only yes/no goes back.
ipcRenderer.on('spell:ask', (_e, token, word) => {
  let bad = null;
  try { bad = !!webFrame.isWordMisspelled(String(word).slice(0, 60)); } catch { /* spell checker not available */ }
  ipcRenderer.send('spell:reply', token, bad);
});
// Alarm (v35): a real touch of this page (pointer, key, wheel, touch: never one made by a script) switches off a ringing alarm on its account.
// The app decides whether anything is ringing; this only reports the touch, at most twice a second.
(function () {
  let last = 0;
  const poke = e => { if (!e.isTrusted) return; const t = Date.now(); if (t - last < 500) return; last = t; ipcRenderer.send('alarm:page'); };
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, poke, { capture: true, passive: true });
})();
// The app asks whether this page is running (to check that a freeze took effect). A frozen page cannot answer.
ipcRenderer.on('freeze:ping', (_e, token) => ipcRenderer.send('freeze:pong', token));
// Keep where you were (Settings > Resources, off by default). Before the app unloads this page to free memory it asks for the scroll position and the text
// typed into ordinary text boxes; after the page has loaded again it puts them back, but only when nothing has changed in the meantime.
// Never: password, card or code-like boxes, hidden, disabled or read-only ones, rich editors (contenteditable), or a box the site has already filled.
const SKIPNAME = /pass|card|cvv|cvc|otp|pin\b|secret|token|ssn|iban|account.?number/i;
function fieldList() {
  const out = [], seen = new Map();
  for (const el of document.querySelectorAll('input, textarea')) {
    if (out.length >= 40) break;
    const type = (el.type || 'text').toLowerCase();
    if (el.tagName === 'INPUT' && !/^(text|search|email|url|tel|number)$/.test(type)) continue;
    if (el.disabled || el.readOnly) continue;
    const label = el.getAttribute('aria-label') || '', id = [el.name, el.id, label, el.placeholder].join('|');
    if (!(el.name || el.id || label || el.placeholder)) continue;            // nothing stable to find it by again
    if (/cc-|one-time|password/.test((el.autocomplete || '').toLowerCase()) || SKIPNAME.test(id)) continue;
    const base = [el.tagName, type, id].join('|'), n = (seen.get(base) || 0) + 1; seen.set(base, n);
    out.push({ key: base + '#' + n, el });
  }
  return out;
}
ipcRenderer.on('state:capture', (_e, token) => {
  let out = null;
  try {
    const fields = fieldList().filter(f => f.el.value && f.el.value.length <= 5000).map(f => ({ key: f.key, value: f.el.value }));
    out = { scroll: Math.round((document.scrollingElement || document.documentElement).scrollTop || 0), fields };
  } catch { /* nothing to keep */ }
  ipcRenderer.send('state:captured', token, out);
});
let userActed = false;
for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, e => { if (e.isTrusted) userActed = true; }, true);
ipcRenderer.on('state:restore', (_e, data) => {
  userActed = false;
  const fields = Array.isArray(data && data.fields) ? data.fields : [], scroll = Number(data && data.scroll) || 0;
  setTimeout(() => {                                   // let the site settle first, so a draft it restores itself is never overwritten
    if (userActed) return;
    try {
      const have = new Map(fieldList().map(f => [f.key, f.el]));
      for (const f of fields) {
        const el = have.get(f.key);
        if (!el || el.value !== '' || document.activeElement === el || typeof f.value !== 'string') continue;
        const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
        if (!set || !set.set) continue;
        set.set.call(el, f.value);                    // the native setter, then the events a person typing would cause, so the site notices
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } catch { /* leave the page alone */ }
    if (scroll > 0) {
      let tries = 0;
      const go = () => {
        if (userActed || ++tries > 8) return;
        const se = document.scrollingElement || document.documentElement;
        if (se.scrollTop > 4) return;                // the page already scrolled itself somewhere: leave it
        if (se.scrollHeight - se.clientHeight >= scroll - 4) se.scrollTop = scroll; else setTimeout(go, 500);   // wait for the page to grow tall enough
      };
      go();
    }
  }, 2000);
});
setInterval(checkBusy, 3000);
window.addEventListener('DOMContentLoaded', scheduleBusy);

// Pointing into a username or password box asks the app to offer the saved logins (it shows them in its own box; nothing is sent from here
// but the fact that a box was focused).
document.addEventListener('focusin', e => {
  const t = e.target;
  if (!(t instanceof HTMLInputElement) || !visible(t)) return;
  if (t.type === 'password' || t === findUserField(false)) ipcRenderer.send('pm:focus', { kind: t.type === 'password' ? 'pass' : 'user' });
}, true);

// Set a value the way a person typing would, so frameworks such as React notice it.
function setValue(el, v) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
// Submit the login the app just filled (auto sign-in only). A form that would post to a different site is never submitted.
function trySubmit(field) {
  if (!field || !field.isConnected) return;
  const form = field.form;
  if (form) {
    try { if (new URL(form.action || location.href, location.href).origin !== location.origin) return; } catch { return; }
    if (form.requestSubmit) { form.requestSubmit(); return; }
  }
  const word = e => String(e.getAttribute('aria-label') || e.value || e.textContent || '').replace(/\s+/g, ' ').trim();
  const b = [...(form || document).querySelectorAll('button,input[type=submit],[role=button]')].find(e => visible(e) && /^(next|continue|log\s?in|sign\s?in|submit)$/i.test(word(e)));
  if (b) b.click();
}
ipcRenderer.on('pm:fill', (_e, { username, password, submit }) => {
  const pw = passwordFields(document)[0];
  const user = pw ? usernameFieldFor(pw) : findUserField(true);
  if (user && username) { try { user.focus(); } catch {} setValue(user, String(username)); }
  if (pw && password) setValue(pw, String(password));
  if (submit === true) setTimeout(() => trySubmit(pw || user), 300);
});

// A spinner while a web page has loaded but shows nothing yet (slow site, or a script-built page that has not drawn). It disappears the
// moment the page has any content, and after 15 seconds at most. It is drawn with element styles and the Web Animations API, so a
// page's own Content-Security-Policy cannot block it, and it never takes clicks.
(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  const t0 = Date.now();
  let box = null, anim = null;
  const empty = () => {
    const b = document.body; if (!b) return true;
    if ((b.innerText || '').trim().length) return false;
    return !b.querySelector('img,canvas,video,svg,iframe,input,button,textarea,select') && b.children.length < 3;
  };
  const show = () => {
    if (box || !document.documentElement) return;
    box = document.createElement('div'); box.setAttribute('aria-hidden', 'true');
    Object.assign(box.style, { position: 'fixed', inset: '0', display: 'grid', placeItems: 'center', zIndex: '2147483647', pointerEvents: 'none' });
    const ring = document.createElement('div');
    Object.assign(ring.style, { width: '36px', height: '36px', borderRadius: '50%', boxSizing: 'border-box', border: '4px solid rgba(128,128,128,.3)', borderTopColor: '#6b7a90' });
    box.appendChild(ring); document.documentElement.appendChild(box);
    try { anim = ring.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 900, iterations: Infinity }); } catch {}
  };
  const hide = () => { if (!box) return; try { if (anim) anim.cancel(); } catch {} box.remove(); box = null; anim = null; };
  const timer = setInterval(() => {
    const age = Date.now() - t0;
    if (age > 15000) { hide(); clearInterval(timer); return; }
    if (empty()) { if (age > 350) show(); } else { hide(); if (document.readyState === 'complete') clearInterval(timer); }
  }, 250);
})();

// ---------- Spelling suggestions on hover (v37) ----------
// Rest the pointer on a misspelled word in a text box and a small list of suggested spellings appears under it. Click one to correct the word;
// "Add to dictionary" adds it for every account. No right-click menu is involved. Works in text boxes, text areas and editable page areas (main frame).
// It only asks the page's own spell checker about the one word under the pointer. Nothing from the page leaves it: the app is told only the word to add,
// and whether the setting is on. The list is drawn in a closed shadow root with constructed styles, so the page's own styles and CSP do not touch it.
// The pure word rules sit between the two markers so tests can run them in Node (a sandboxed preload cannot require other files).
// SPELLHOVER-PURE-START
function shWords(text) {
  const out = [], re = /[\p{L}\p{M}][\p{L}\p{M}'’]*/gu;
  let m;
  while ((m = re.exec(text))) {
    const w = m[0].replace(/['’]+$/, ''), start = m.index, before = text[start - 1] || '', after = text[start + w.length] || '';
    if (w.length < 2) continue;
    if (/[@\/\\_#\d]/.test(before) || /[@\/\\_\d]/.test(after)) continue;                                            // addresses, paths, tags, words glued to digits
    if (after === ':' && text.slice(start + w.length + 1, start + w.length + 3) === '//') continue;   // the http of http://
    if ((before === '.' && /[\p{L}\d]/u.test(text[start - 2] || '')) || (after === '.' && /\p{L}/u.test(text[start + w.length + 1] || ''))) continue;   // example.com
    if (w === w.toUpperCase() && /\p{Lu}/u.test(w)) continue;                                                    // acronyms
    if (/\p{Ll}\p{Lu}/u.test(w)) continue;                                                                       // camelCase names
    out.push({ word: w, start, end: start + w.length });
  }
  return out;
}
function shWordAt(text, offset) { return shWords(text).find(x => offset >= x.start && offset <= x.end) || null; }
// SPELLHOVER-PURE-END

(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  const DWELL = 450, MAX_TEXT = 20000;
  const MIRROR = ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant', 'fontStretch', 'fontKerning', 'letterSpacing', 'wordSpacing', 'textTransform', 'textIndent',
    'textAlign', 'lineHeight', 'tabSize', 'direction', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth',
    'borderLeftWidth', 'borderTopStyle', 'borderRightStyle', 'borderBottomStyle', 'borderLeftStyle'];
  let timer = 0, closeTimer = 0, ptr = { x: 0, y: 0 }, enabled = null, enabledAt = 0, pop = null;

  // The editable thing under the pointer: a text box or text area, or the editable page area (a rich editor), with spell checking not switched off.
  function editableOf(t) {
    if (!(t instanceof Element)) return null;
    if (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && /^(text|search)$/i.test(t.type || 'text'))) return t.readOnly || t.disabled || t.spellcheck === false ? null : t;
    return t.isContentEditable && t.spellcheck !== false ? t : null;
  }
  // The word under the pointer in a text box or text area. The browser cannot say which word a point is over, so the text is laid out again in an
  // off-screen copy with the same font, padding and width, each word in its own span, and the pointer is looked up there.
  function wordInField(el, x, y) {
    const text = el.value; if (!text || text.length > MAX_TEXT) return null;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el), multi = el instanceof HTMLTextAreaElement;
    if (!r.width || Math.abs(r.width - el.offsetWidth) > 2) return null;   // scaled or transformed: not reliable, so no suggestions
    const m = document.createElement('div');
    for (const k of MIRROR) m.style[k] = cs[k];
    const bar = Math.max(0, el.offsetWidth - el.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth));   // a scroll bar narrows the lines
    Object.assign(m.style, { position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden', boxSizing: 'border-box', width: el.offsetWidth + 'px', height: 'auto', overflow: 'hidden',
      whiteSpace: multi ? 'pre-wrap' : 'pre', overflowWrap: multi ? 'break-word' : 'normal', paddingRight: (parseFloat(cs.paddingRight) + bar) + 'px' });
    const words = shWords(text), spans = []; let at = 0;
    for (const w of words) {
      if (w.start > at) m.appendChild(document.createTextNode(text.slice(at, w.start)));
      const s = document.createElement('span'); s.textContent = w.word; m.appendChild(s); spans.push([s, w]); at = w.end;
    }
    m.appendChild(document.createTextNode(text.slice(at)));
    document.documentElement.appendChild(m);
    let hit = null;
    try {
      const mr = m.getBoundingClientRect(), px = x - r.left + el.scrollLeft, py = y - r.top + el.scrollTop;
      for (const [s, w] of spans) {
        for (const q of s.getClientRects()) {
          const l = q.left - mr.left, t = q.top - mr.top;
          if (px >= l - 1 && px <= l + q.width + 1 && (!multi || (py >= t - 1 && py <= t + q.height + 1))) {
            hit = { field: el, word: w.word, start: w.start, end: w.end,
              rect: { left: r.left + l - el.scrollLeft, right: r.left + l + q.width - el.scrollLeft, top: multi ? r.top + t - el.scrollTop : r.top + 2, bottom: multi ? r.top + t + q.height - el.scrollTop : r.bottom - 2 } };
            break;
          }
        }
        if (hit) break;
      }
    } finally { m.remove(); }
    if (hit && (hit.rect.right < r.left || hit.rect.left > r.right || hit.rect.bottom < r.top || hit.rect.top > r.bottom)) return null;   // scrolled out of the box
    return hit;
  }
  // The word under the pointer in an editable page area: the page can say which text position a point is at.
  function wordInEditable(x, y) {
    let node = null, off = 0;
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; off = p.offset; } }
    else if (document.caretRangeFromPoint) { const g = document.caretRangeFromPoint(x, y); if (g) { node = g.startContainer; off = g.startOffset; } }
    if (!node || node.nodeType !== 3 || !node.parentElement || !node.parentElement.isContentEditable || node.data.length > MAX_TEXT) return null;
    const w = shWordAt(node.data, off); if (!w) return null;
    const g = document.createRange(); g.setStart(node, w.start); g.setEnd(node, w.end);
    for (const q of g.getClientRects()) {
      if (x >= q.left - 2 && x <= q.right + 2 && y >= q.top - 2 && y <= q.bottom + 2) return { node, word: w.word, start: w.start, end: w.end, rect: { left: q.left, right: q.right, top: q.top, bottom: q.bottom } };
    }
    return null;
  }

  function close() {
    clearTimeout(closeTimer);
    if (pop) { pop.host.remove(); pop = null; }
  }
  // Replace the word: select it where it is now (only if it is still the same word), then insert the suggestion the way typing would (so undo works).
  function apply(hit, replacement) {
    try {
      if (hit.field) {
        if (!hit.field.isConnected || hit.field.value.slice(hit.start, hit.end) !== hit.word) return false;
        hit.field.focus(); hit.field.setSelectionRange(hit.start, hit.end);
      } else {
        if (!hit.node.isConnected || hit.node.data.slice(hit.start, hit.end) !== hit.word) return false;
        const host = hit.node.parentElement.closest('[contenteditable]'); if (host && host.focus) host.focus();
        const g = document.createRange(); g.setStart(hit.node, hit.start); g.setEnd(hit.node, hit.end);
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(g);
      }
      return !!document.execCommand('insertText', false, String(replacement));
    } catch { return false; /* the page's box changed under us: leave it alone */ }
  }
  const CSS = `:host{all:initial}
.box{position:fixed;z-index:2147483647;min-width:140px;max-width:280px;padding:4px;border-radius:8px;font:13px/1.35 system-ui,'Segoe UI',sans-serif;background:#fff;color:#1b1f24;border:1px solid #c9ced6;box-shadow:0 6px 18px rgba(0,0,0,.22)}
@media (prefers-color-scheme:dark){.box{background:#2a2e35;color:#e8eaed;border-color:#454b55}}
button{all:unset;display:block;box-sizing:border-box;width:100%;padding:5px 10px;border-radius:5px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
button:hover,button:focus-visible{background:rgba(80,120,200,.22)}
button[disabled]{opacity:.55;cursor:default}button[disabled]:hover{background:none}
hr{border:0;border-top:1px solid rgba(128,128,128,.35);margin:4px 2px}
.note{display:block;padding:2px 10px 4px;font-size:11px;opacity:.65}`;
  function open(hit, sug) {
    close();
    const host = document.createElement('div'); host.style.all = 'initial';
    const root = host.attachShadow({ mode: 'closed' }), sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); root.adoptedStyleSheets = [sheet];
    const box = document.createElement('div'); box.className = 'box'; box.setAttribute('role', 'menu'); box.setAttribute('aria-label', 'Spelling suggestions');
    const item = (label, fn, disabled) => {
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = label; if (disabled) b.disabled = true;
      b.addEventListener('mousedown', e => e.preventDefault());   // keeps the cursor and focus where they are in the page
      b.addEventListener('click', e => { if (!e.isTrusted || disabled) return; e.preventDefault(); close(); fn(); });
      box.appendChild(b);
    };
    if (sug.length) for (const s of sug) item(s, () => { if (apply(hit, s)) ipcRenderer.send('spell:fixed', hit.word, s, 'hover'); }); else item('No suggestions', () => {}, true);
    box.appendChild(document.createElement('hr'));
    item('Add to dictionary', () => ipcRenderer.send('spell:add', hit.word));
    root.appendChild(box); document.documentElement.appendChild(host);
    const w = box.offsetWidth, h = box.offsetHeight, vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    const left = Math.max(4, Math.min(hit.rect.left, vw - w - 4));
    const below = hit.rect.bottom - 1, top = below + h + 4 <= vh ? below : Math.max(4, hit.rect.top - h + 1);   // under the word, or above it near the bottom of the page
    box.style.left = left + 'px'; box.style.top = top + 'px';
    pop = { host, rect: hit.rect };
  }

  function check(x, y, target) {
    const el = editableOf(target); if (!el) return;
    const hit = (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) ? wordInField(el, x, y) : wordInEditable(x, y);
    if (!hit) return;
    let bad = false, sug = [];
    try { bad = webFrame.isWordMisspelled(hit.word); if (bad) sug = webFrame.getWordSuggestions(hit.word).slice(0, 6); } catch { return; }
    if (!bad) return;
    const show = on => { if (on && Math.abs(ptr.x - x) < 8 && Math.abs(ptr.y - y) < 8) open(hit, sug); };
    if (enabled !== null && Date.now() - enabledAt < 3000) show(enabled);
    else ipcRenderer.invoke('spell:hover-on').then(on => { enabled = !!on; enabledAt = Date.now(); show(enabled); }).catch(() => {});
  }
  // Double-click a misspelled word in a text box: it becomes the first (most likely) suggestion. Words that are spelled right, or have no suggestion, are left alone.
  document.addEventListener('dblclick', e => {
    if (!e.isTrusted || e.button !== 0) return;
    const el = editableOf(e.target); if (!el) return;
    const hit = (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) ? wordInField(el, e.clientX, e.clientY) : wordInEditable(e.clientX, e.clientY);
    if (!hit) return;
    let to = '';
    try { if (!webFrame.isWordMisspelled(hit.word)) return; to = String(webFrame.getWordSuggestions(hit.word)[0] || ''); } catch { return; }
    if (!to || to === hit.word) return;
    ipcRenderer.invoke('spell:dbl-on').then(on => { if (!on) return; close(); if (apply(hit, to)) ipcRenderer.send('spell:fixed', hit.word, to, 'double-click'); }).catch(() => {});
  }, true);
  const over = r => ptr.x >= r.left - 4 && ptr.x <= r.right + 4 && ptr.y >= r.top - 4 && ptr.y <= r.bottom + 4;
  document.addEventListener('mousemove', e => {
    if (!e.isTrusted) return;
    ptr = { x: e.clientX, y: e.clientY };
    clearTimeout(timer);
    if (pop) {
      if (e.target === pop.host || over(pop.rect)) { clearTimeout(closeTimer); return; }   // on the list, or still on the word
      clearTimeout(closeTimer); closeTimer = setTimeout(close, 250);
    }
    if (e.buttons || !editableOf(e.target)) return;
    const t = e.target, x = e.clientX, y = e.clientY;
    timer = setTimeout(() => { try { check(x, y, t); } catch { /* never let a page break this */ } }, DWELL);
  }, true);
  // Anything else you do closes the list.
  for (const ev of ['keydown', 'wheel', 'scroll', 'resize', 'blur']) window.addEventListener(ev, () => { clearTimeout(timer); close(); }, true);
  document.addEventListener('mousedown', e => { if (pop && e.target !== pop.host) close(); }, true);
})();

// ---------- Timed actions: the page side (v38) ----------
// The app (taskrun.js) asks this script small questions and it answers: where is this element, which box has the cursor, did the text arrive. The clicks and
// key presses themselves are sent by the app as real input; nothing here clicks or types for the page, except the fallback "insert" (an editor's own paste).
// Recording: while the app says so, your own (trusted) clicks, typed text and special keys are reported as steps. A password box, a card number or a
// one-time code is never recorded (only "a box was skipped" is reported). Only the main frame of an account page takes part.
(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  const norm = t => String(t == null ? '' : t).replace(/\s+/g, ' ').trim(), low = t => norm(t).toLowerCase();
  const INTERACTIVE = 'a,button,input,textarea,select,summary,label,[role],[contenteditable],[tabindex],[aria-label]';
  const CLOSEST = 'button,a,input,textarea,select,summary,label,[role=button],[role=link],[role=menuitem],[role=tab],[role=checkbox],[role=radio],[role=option],[role=switch],[role=textbox],[contenteditable=""],[contenteditable=true],[tabindex]';
  const TAGS = ['button', 'a', 'input', 'textarea', 'select', 'div', 'span', 'li', 'label', 'summary', 'p', 'img', 'svg', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'tr', 'option'];
  const shown = el => {
    const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false;
    const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  };
  const labelOf = el => {
    let t = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || '';
    if (!t && el.labels && el.labels[0]) t = el.labels[0].innerText || el.labels[0].textContent;
    if (!t) { const id = el.getAttribute('aria-labelledby'); const n = id && document.getElementById(id.split(/\s+/)[0]); if (n) t = n.innerText || n.textContent; }
    return norm(t).slice(0, 120);
  };
  const textOf = el => {
    if (el instanceof HTMLInputElement && /^(submit|button|reset)$/i.test(el.type)) return norm(el.value);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return '';
    return norm(el.innerText || el.textContent).slice(0, 200);
  };
  const roleOf = el => el.getAttribute('role') || ({ button: 'button', a: 'link', textarea: 'textbox', select: 'combobox' }[el.tagName.toLowerCase()] || '');
  const editable = el => !!el && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|email|url|tel|number|)$/i.test(el.type)) || el.isContentEditable) && !el.readOnly && !el.disabled;
  const secret = el => {
    if (!(el instanceof Element)) return false;
    if (el instanceof HTMLInputElement && el.type === 'password') return true;
    const hint = (el.getAttribute('autocomplete') || '') + ' ' + (el.getAttribute('name') || '') + ' ' + (el.id || '');
    return /password|passwd|pwd|one-time-code|cc-(number|csc|exp)|\bcvv\b|\bcvc\b|card.?num/i.test(hint);
  };

  // How well an element matches a locator (-1: not at all).
  function score(el, loc) {
    if (loc.tag && el.tagName.toLowerCase() !== loc.tag) return -1;
    let s = 0, ident = 0;
    if (loc.id && el.id === loc.id) { s += 6; ident++; }
    if (loc.label) { const a = low(labelOf(el)), b = low(loc.label); if (a && a === b) { s += 6; ident++; } else if (a && b.length >= 4 && (a.includes(b) || b.includes(a))) { s += 2; ident++; } }
    if (loc.text) { const a = low(textOf(el)), b = low(loc.text); if (a && a === b) { s += 5; ident++; } else if (a && b.length >= 4 && a.includes(b) && a.length <= b.length * 3) { s += 2; ident++; } }
    if (loc.placeholder && low(el.getAttribute('placeholder')) === low(loc.placeholder)) { s += 4; ident++; }
    if (loc.name && el.getAttribute('name') === loc.name) { s += 3; ident++; }
    const named = loc.id || loc.label || loc.text || loc.placeholder || loc.name;
    if (loc.role && low(roleOf(el)) === loc.role) { s += 1; if (!named) ident++; }
    if (loc.css) { try { if (el.matches(loc.css)) { s += 2; if (!named) ident++; } } catch { /* a bad selector matches nothing */ } }
    if (el.matches(INTERACTIVE)) s += 0.5;
    return ident ? s : -1;
  }
  // ---- Dialogs (v47): what is on top of the page, for the failure diagnosis and the "Close any dialog" step.
  const DIALOG_SEL = '[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog[open]';
  const CLOSE_RE = /^(close|dismiss|no,? thanks?|not now|maybe later|got it|ok(ay)?|cancel|skip|×|✕|x)$/i;
  const clip = (t, n) => norm(t).slice(0, n);
  const dialogEls = () => { const out = []; try { for (const d of document.querySelectorAll(DIALOG_SEL)) if (shown(d) && !out.some(o => o.contains(d))) out.push(d); } catch { /* none */ } return out.slice(0, 10); };
  const btnLabel = b => clip(b.getAttribute('aria-label') || b.innerText || b.textContent || b.value || '', 40);
  const dialogOf = d => {
    const h = d.querySelector('h1,h2,h3,[role="heading"]'), lab = d.getAttribute('aria-label') || (h && (h.innerText || h.textContent)) || '';
    const text = clip(d.innerText || d.textContent || '', 160), buttons = [];
    for (const b of d.querySelectorAll('button,[role="button"],input[type=button],input[type=submit]')) { const l = btnLabel(b); if (l && !buttons.includes(l) && shown(b)) buttons.push(l); if (buttons.length >= 8) break; }
    const key = clip(lab || text, 80) + '|' + (d.getAttribute('role') || d.tagName.toLowerCase());
    return { key, label: clip(lab, 160), text, buttons, limit: LIMIT_RE.test(norm(d.innerText || d.textContent || '').slice(0, 600)) ? text : '' };
  };
  const coverOf = el => { try { const d = (el && el.closest && el.closest(DIALOG_SEL)) || dialogEls()[0]; const t = d ? dialogOf(d) : null; return t ? (t.label || t.text || 'a dialog') : clip(el.getAttribute && (el.getAttribute('aria-label') || el.textContent) || el.tagName.toLowerCase(), 60); } catch { return ''; } };
  let lastPick = null, probeHit = false;
  document.addEventListener('mousedown', e => { if (e.isTrusted) probeHit = true; }, true);   // did the app's real click reach this page? (a page out of view may not take input)
  function find(loc, quiet) {
    lastPick = null;
    if (!loc || typeof loc !== 'object') return { ok: false, error: 'No element described.' };
    let pool;
    if (loc.id && document.getElementById(loc.id)) pool = [document.getElementById(loc.id)];
    else if (loc.tag) pool = document.querySelectorAll(loc.tag);
    else if (loc.css && !(loc.label || loc.text || loc.placeholder || loc.name)) { try { pool = document.querySelectorAll(loc.css); } catch { pool = []; } }
    else pool = document.querySelectorAll(INTERACTIVE + ',div,span,p,li,h1,h2,h3,h4,h5,h6,td,th');
    const list = [];
    let n = 0;
    for (const el of pool) { if (++n > 5000) break; const sc = score(el, loc); if (sc >= 2) list.push({ el, sc }); }
    if (!list.length) return { ok: true, found: false };
    const vis = list.filter(c => shown(c.el)), use = vis.length ? vis : list;
    const top = Math.max(...use.map(c => c.sc)), tier = use.filter(c => c.sc === top);
    const pick = tier[Math.min(tier.length, loc.nth || 1) - 1].el; lastPick = pick;
    if (!vis.length) return { ok: true, found: true, covered: false, disabled: false, shown: false };
    const inView = () => { const r = pick.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; };
    if (!quiet && !inView()) { try { pick.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch { /* keep going */ } }
    const r = pick.getBoundingClientRect(), x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top2 = document.elementFromPoint(x, y), covered = !(top2 && (top2 === pick || pick.contains(top2) || top2.contains(pick)));
    const disabled = !!pick.disabled || pick.getAttribute('aria-disabled') === 'true';
    return { ok: true, found: true, shown: true, covered, cover: covered ? coverOf(top2) : undefined, disabled, x, y, w: r.width, h: r.height, tag: pick.tagName.toLowerCase(), editable: editable(pick) };
  }
  const activeEl = () => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; };
  const contentOf = el => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ? el.value : (el.innerText || el.textContent || '');
  const ops = {
    find: a => find(a.loc),
    // State change watch: is the element there (and showing), and a short fingerprint of how it looks. Never scrolls or clicks.
    peek: a => {
      const r = find(a.loc, true); if (!r.ok) return r;
      const el = lastPick, present = !!(r.found && r.shown);
      const sig = present && el ? [String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300), el.disabled ? 'd' : '', el.getAttribute('aria-disabled') || '', el.getAttribute('aria-checked') || '', el.getAttribute('aria-expanded') || '', el instanceof HTMLInputElement ? el.value.slice(0, 100) + (el.checked ? 'c' : '') : ''].join('|') : '';
      return { ok: true, present, found: !!r.found, sig };
    },
    active: () => ({ ok: true, editable: editable(activeEl()) }),
    // Fallback when a click did not give the box the cursor (a page that is not in view): focus it directly and put the cursor at its end.
    focusloc: a => {
      const r = find(a.loc); if (!r.found || !lastPick) return { ok: false };
      lastPick.focus({ preventScroll: true });
      if (lastPick.isContentEditable) { const sel = getSelection(); sel.selectAllChildren(lastPick); sel.collapseToEnd(); }
      return { ok: true, editable: editable(activeEl()) };
    },
    // Scrolling is done by the page script, not a wheel event (a page that is not drawing frames does not act on a wheel): the scrollable area under the
    // middle of the page, or the page itself. Sites do not treat scrolling differently by who asked.
    scroll: a => {
      const dy = Math.max(-5000, Math.min(5000, Number(a.dy) || 0));
      let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      while (el && el !== document.body && el !== document.documentElement) { const o = getComputedStyle(el).overflowY; if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1) break; el = el.parentElement; }
      if (!el || el === document.body || el === document.documentElement) window.scrollBy({ top: dy, behavior: 'instant' }); else el.scrollBy({ top: dy, behavior: 'instant' });
      return { ok: true };
    },
    probe: a => { if (a.arm) probeHit = false; return { ok: true, hit: probeHit }; },
    selectall: () => {
      const a = activeEl(); if (!editable(a)) return { ok: false };
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) a.select(); else document.execCommand('selectAll');
      return { ok: true };
    },
    typed: a => { const el = activeEl(); if (!editable(el)) return { ok: true, typed: false }; const want = norm(String(a.text || '')).slice(-40); return { ok: true, typed: !!want && norm(contentOf(el)).includes(want) }; },
    insert: a => { const el = activeEl(); if (!editable(el)) return { ok: false }; return { ok: !!document.execCommand('insertText', false, String(a.text || '').slice(0, 5000)) }; },
    survey: () => { const dialogs = dialogEls().map(dialogOf); return { ok: true, dialogs: dialogs.map(({ limit, ...d }) => d), limit: (dialogs.find(d => d.limit) || {}).limit || limitMessage() }; },
    // The close-like button of the topmost dialog, found the same way as any element: { found, x, y } or { found: false, dialog: true/false }.
    closebtn: () => {
      const ds = dialogEls(); if (!ds.length) return { ok: true, dialog: false };
      for (const d of ds.slice().reverse()) {
        for (const b of d.querySelectorAll('button,[role="button"],a[role="button"]')) {
          if (!shown(b) || b.disabled || !CLOSE_RE.test(btnLabel(b).trim()) || /^(ok(ay)?|cancel|skip|x)$/i.test(btnLabel(b).trim()) && d.querySelectorAll('button').length > 2) continue;
          const r = b.getBoundingClientRect(), x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
          const t = document.elementFromPoint(x, y); if (t && (t === b || b.contains(t) || t.contains(b))) return { ok: true, dialog: true, found: true, x, y, label: btnLabel(b) };
        }
      }
      return { ok: true, dialog: true, found: false };
    },
    record: a => { recording(!!a.on, !!a.pick); return { ok: true }; }
  };
  ipcRenderer.on('task:op', (_e, token, op, arg) => {
    let res;
    try { res = Object.prototype.hasOwnProperty.call(ops, op) ? ops[op](arg && typeof arg === 'object' ? arg : {}) : { ok: false, error: 'Unknown request.' }; }
    catch (e) { res = { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
    ipcRenderer.send('task:reply', token, res);
  });

  // ---- Recording
  let on = false, buf = '', bufField = null, idleTimer = 0;
  const stableId = id => !!id && id.length <= 40 && /^[A-Za-z][\w-]*$/.test(id) && !/\d{3,}/.test(id) && !/[0-9a-f]{8,}/i.test(id) && !/^(radix|headlessui|react|mui)/i.test(id);
  function cssPath(el) {
    const parts = []; let n = el;
    for (let i = 0; n && n.nodeType === 1 && n !== document.body && i < 4; i++, n = n.parentElement) {
      const tag = n.tagName.toLowerCase(); let k = 1;
      for (let p = n.previousElementSibling; p; p = p.previousElementSibling) if (p.tagName === n.tagName) k++;
      parts.unshift(`${tag}:nth-of-type(${k})`);
    }
    return parts.join(' > ').slice(0, 240);
  }
  function locOf(target) {
    if (!(target instanceof Element)) return null;
    const el = target.closest(CLOSEST) || target;
    if (el === document.body || el === document.documentElement) return null;
    const tag = el.tagName.toLowerCase(), text = textOf(el), loc = { tag: TAGS.includes(tag) ? tag : undefined, role: roleOf(el) || undefined, label: labelOf(el) || undefined,
      text: text && text.length <= 60 ? text : undefined, id: stableId(el.id) ? el.id : undefined, name: el.getAttribute('name') || undefined, placeholder: el.getAttribute('placeholder') || undefined, css: cssPath(el) };
    for (const k of Object.keys(loc)) if (loc[k] === undefined) delete loc[k];
    return loc;
  }
  const send = step => ipcRenderer.send('task:recstep', { t: Date.now(), step });
  function flush() {
    clearTimeout(idleTimer);
    if (buf) send({ type: 'type', text: buf.slice(0, 5000) });
    buf = ''; bufField = null;
  }
  let pick = false;   // pick mode: the app catches the person's clicks and keys (they become steps) and the website receives none of them
  function recording(v, pk) { if (on && !v) flush(); on = v; pick = !!(v && pk); pickSecret = false; buf = ''; bufField = null; }
  const REC_KEYS = new Set(['Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);
  let pickSecret = false;   // pick mode: the last thing clicked was a password-type box, so what is typed next is not recorded
  const onClick = e => {
    if (!on || !e.isTrusted || !(e.target instanceof Element)) return;
    pickSecret = secret(e.target);
    if (pickSecret) { flush(); ipcRenderer.send('task:recstep', { t: Date.now(), skipped: true }); return; }
    const loc = locOf(e.target); if (!loc) return;
    flush(); send({ type: 'click', loc });
  };
  document.addEventListener('click', e => { if (!pick) onClick(e); }, true);
  // Pick mode: registered on window before any page script, so the page's own handlers never see these events.
  for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'touchstart', 'touchend', 'submit', 'wheel'])
    window.addEventListener(t, e => { if (!on || !pick || !e.isTrusted) return; if (t === 'click') onClick(e); if (t === 'keydown') pickKey(e); if (t !== 'wheel') e.preventDefault(); e.stopImmediatePropagation(); }, true);
  // In pick mode the website gets no keys, so the keys are recorded here: letters and numbers join into one Type step, Enter, Tab and the arrows become Key steps.
  function pickKey(e) {
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta' || e.key === 'CapsLock') return;
    if (pickSecret) { if (REC_KEYS.has(e.key) || e.key.length === 1) ipcRenderer.send('task:recstep', { t: Date.now(), skipped: true }); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { buf += e.key; clearTimeout(idleTimer); idleTimer = setTimeout(flush, 400); return; }
    if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey) { buf = buf.slice(0, -1); clearTimeout(idleTimer); idleTimer = setTimeout(flush, 400); return; }
    if (REC_KEYS.has(e.key) && !((e.ctrlKey || e.metaKey || e.altKey) && e.key !== 'Enter')) { flush(); send({ type: 'key', key: e.key, ...(e.ctrlKey || e.metaKey ? { ctrl: true } : {}), ...(e.shiftKey ? { shift: true } : {}), ...(e.altKey ? { alt: true } : {}) }); }
  }
  document.addEventListener('keydown', e => {
    if (!on || !e.isTrusted || !REC_KEYS.has(e.key)) return;
    if ((e.ctrlKey || e.metaKey || e.altKey) && e.key !== 'Enter') return;
    if (secret(e.target)) { ipcRenderer.send('task:recstep', { t: Date.now(), skipped: true }); return; }
    flush(); send({ type: 'key', key: e.key, ...(e.ctrlKey || e.metaKey ? { ctrl: true } : {}), ...(e.shiftKey ? { shift: true } : {}), ...(e.altKey ? { alt: true } : {}) });
  }, true);
  document.addEventListener('beforeinput', e => {
    if (!on || !e.isTrusted) return;
    const t = e.target;
    if (secret(t)) { ipcRenderer.send('task:recstep', { t: Date.now(), skipped: true }); return; }
    if (bufField && bufField !== t) flush();
    bufField = t;
    if (e.inputType === 'insertText' && typeof e.data === 'string') buf += e.data;
    else if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') buf += (e.dataTransfer ? e.dataTransfer.getData('text/plain') : e.data) || '';
    else if (e.inputType === 'deleteContentBackward') buf = buf.slice(0, -1);
    else return;
    clearTimeout(idleTimer); idleTimer = setTimeout(flush, 2000);
  }, true);
  document.addEventListener('compositionend', e => { if (on && e.isTrusted && typeof e.data === 'string' && !secret(e.target)) { buf += e.data; bufField = e.target; clearTimeout(idleTimer); idleTimer = setTimeout(flush, 2000); } }, true);
  document.addEventListener('focusout', () => { if (on) flush(); }, true);
})();
