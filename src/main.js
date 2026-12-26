'use strict';
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, Menu, nativeTheme, dialog, safeStorage, webContents, clipboard, systemPreferences, nativeImage, net, powerSaveBlocker, screen } = require('electron');
// No QUIC/HTTP3: it opens UDP sockets, which is what makes Windows Firewall ask whether to allow the app.
app.commandLine.appendSwitch('disable-quic');
// Startup/runtime errors are written to startup-error.log in the app's data folder (no URLs or page data) so a silent failure can be diagnosed.
const bootLog = msg => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'startup-error.log'), `${new Date().toISOString()} ${msg}\n`); } catch {} };
process.on('unhandledRejection', err => bootLog('unhandledRejection ' + (err && err.stack || err)));
process.on('uncaughtException', err => {
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'startup-error.log'), `${new Date().toISOString()} ${err && err.stack || err}\n`); } catch {}
  console.error(err);
});
if (process.env.SB_USER_DATA) app.setPath('userData', process.env.SB_USER_DATA);
const { Store, normalizeUrl, persistedUrl, isHttp } = require('./store');
const sg = require('./signin');
const { Vault, eligibleOrigin } = require('./vault');
const scope = require('./sitescope');
const providers = require('./providers');
const ctxmenu = require('./contextmenu');
const APP = require('./appinfo');
const hello = require('./hello');
const { DownloadManager, isZip, RISKY } = require('./downloads');
const Explorer = require('./explorer');
const { zipFolder: zipDir } = require('./zipwrite');
const siteSave = require('./sitesave');
const CaptureLimits = require('./capturelimits');
let savingSite = null;   // v73: the account whose page is being saved
let liveSave = null;   // v75: a capture running while the user uses the page
let savedOver = null;   // v74: the account whose last save left something out
let siteScripts = null;   // v72: made on first use, once the data folder is known
const scripts = () => siteScripts || (siteScripts = require('./sitescripts').create(path.join(app.getPath('userData'), 'site-scripts.json')));
// v69: the traffic recorder. Changes are sent on at most twice a second (a busy page makes hundreds).
let trafficTimer = null, trafficWasOn = false;
const traffic = require('./traffic').create({ settings: () => store.data.ui, onChange: () => {
  const tell = () => { trafficTimer = null; const st = traffic.state(); if (panel && !panel.webContents.isDestroyed()) panel.webContents.send('traffic', st); if (st.on !== trafficWasOn) { trafficWasOn = st.on; push(); } };
  if (traffic.state().on !== trafficWasOn) { clearTimeout(trafficTimer); tell(); } else if (!trafficTimer) trafficTimer = setTimeout(tell, 500);
} });
const localSite = require('./localsite').create();
const { ActivityTracker } = require('./activity');
const activity = new ActivityTracker();
const sysload = require('./sysload'), autofree = require('./autofree'), { Trails } = require('./trail');
const cpuMeter = new sysload.CpuMeter();
const Engines = require('./ui/engines.js');
const Lookup = require('./ui/lookup.js');
const Alarm = require('./ui/alarm.js');
const reveal = require('./reveal');
const searchTemplate = () => Engines.template(store && store.data.ui);   // where typed words go (Settings > General > Search engine)
const APP_ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const winIcon = () => (fs.existsSync(APP_ICON) ? APP_ICON : undefined);   // the application logo, for every window the app opens

const TOP_H = 88;   // 42px tab strip + 46px toolbar
// Panel widths: the accounts list (left), the docked panel (right) and the all-notes window. Dragged by their edges; kept in Settings data.
const uiW = (key, lo, hi, d) => { const n = Number(store && store.data.ui[key]); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };
const SB_MINI = 64;   // the accounts panel, collapsed to a column of avatars (v60)
let allOpen = false;   // true while the All notes tab is showing
const sidebarRealW = () => uiW('sidebarWidth', SB_MINI, 460, 240);   // the width the person chose (saved)
const sidebarExpandW = () => { const n = Number(store && store.data.ui.sidebarExpandW); return Number.isFinite(n) && n >= 180 ? Math.min(460, n) : 240; };   // the width it opens to when expanded again
// v61: the All notes list cannot be read in the avatar column, so while it shows, a collapsed panel is drawn expanded. Nothing is saved for that: leaving the tab
// puts the panel back exactly as it was (collapsed or not).
const sidebarW = () => (allOpen && sidebarRealW() <= SB_MINI + 6 ? sidebarExpandW() : sidebarRealW()), panelW = () => uiW('panelWidth', 260, 760, 320), devW = () => uiW('devWidth', 360, 1000, 560);
// --- Appearance. The chosen theme (built in or custom) is turned into semantic tokens once, here, and the result is sent to
// every page (main UI, side panel, top-right box). The window buttons use the same tokens. Websites follow too: the page's
// "auto" appearance (prefers-color-scheme) is made to match the app, so an auto site is light under a light theme and dark
// under a dark one. With "System" the OS decides, for the app and for websites alike.
const Themes = require('./ui/themes.js');
const RADIUS = { sharp: [2, 3, 4], subtle: [6, 8, 12], rounded: [10, 14, 18] };
const FONT = { small: 0.92, default: 1, large: 1.12, xl: 1.25 };
function resolveTheme(ui) {
  const custom = ui.customThemes || [];
  let id = ui.theme || 'system';
  if (id === 'system') {
    if (nativeTheme.themeSource !== 'system') nativeTheme.themeSource = 'system';   // read the real OS setting
    id = nativeTheme.shouldUseDarkColors ? (ui.themeDark || 'dark') : (ui.themeLight || 'light');
  }
  return Themes.find(id, custom) || Themes.find('light');
}
function appearance() {
  const ui = (store && store.data.ui) || {}, t = resolveTheme(ui);
  if ((ui.theme || 'system') !== 'system' && nativeTheme.themeSource !== t.mode) nativeTheme.themeSource = t.mode;   // websites follow the app
  const r = RADIUS[ui.radius] || RADIUS.subtle;
  return { themeId: t.id, mode: t.mode, vars: Themes.tokens(t, ui.accent), density: ui.density || 'comfortable',
    radius: r, fontScale: FONT[ui.fontScale] || 1, motion: ui.motion || 'system' };
}
function applyTitleBarTheme() {
  if (process.platform === 'darwin' || !win || win.isDestroyed()) return;
  const v = appearance().vars;
  try { win.setTitleBarOverlay({ color: v['--chrome'], symbolColor: v['--ink'], height: 42 }); } catch {}
}

const ALLOWED_PERMS = ['fullscreen', 'clipboard-sanitized-write'];
let win, store, downloads, vault, modalOpen = false, quitting = false, pushQueued = false;
let panelTab = 'downloads';   // which tab the docked side panel shows: downloads | passwords | sessions
const devdock = require('./devdock');
let dev = null;   // the docked developer console (v55): { rail, host, sid, wc, timer, ok, last }
// The collapsed accounts column (v60): the page sits on top of the app's own page, so a row that grows over the page is drawn by this see-through window above it.
// The overlay shows the hovered account's avatar where it already is, and its name and status to the right. It is the same one-at-a-time view each time.
let mini = null;   // { view, ready, info, rect, right }
// The step recorder's box (v64): its own view above the page (nothing may be drawn over a page by the app's own window), dragged by the person, position remembered.
let rec = null;   // { view, ready, h, x, y }
const REC_W = 352;
function recView() {
  if (rec && rec.view && !rec.view.webContents.isDestroyed()) return rec.view;
  if (!win || win.isDestroyed()) return null;
  const u = (store && store.data.ui) || {};
  rec = { view: null, ready: false, h: 170, x: Number.isFinite(u.recX) ? u.recX : null, y: Number.isFinite(u.recY) ? u.recY : null };
  rec.view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  rec.view.setBackgroundColor('#00000000'); rec.view.setVisible(false); win.contentView.addChildView(rec.view);
  rec.view.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); rec.view.webContents.on('will-navigate', e => e.preventDefault());
  rec.view.webContents.once('did-finish-load', () => { rec.ready = true; sendRec(); });
  rec.view.webContents.loadFile(path.join(__dirname, 'ui', 'recorder.html')).catch(() => {});
  return rec.view;
}
function sendRec() { if (rec && rec.ready && rec.view && !rec.view.webContents.isDestroyed() && recorder) rec.view.webContents.send('rec-state', { rec: recordingState(), appearance: appearance() }); }
function placeRec() {   // shown while recording the account that is on screen; hidden otherwise
  const cur = win && !win.isDestroyed() ? currentSession() : null;
  const want = !!(recorder && cur && cur.id === recorder.id && !modalOpen);
  if (!want) { if (rec && rec.view && !rec.view.webContents.isDestroyed()) { rec.view.setVisible(false); rec.shown = false; } return; }
  const v = recView(); if (!v) return;
  const [cw, ch] = win.getContentSize(), rw = rightW(), H = rec.h || 170;
  let x = rec.x, y = rec.y;
  if (x == null || y == null) { x = cw - rw - REC_W - 14; y = TOP_H + 8; }   // the first time: top right of the page
  x = Math.max(0, Math.min(x, Math.max(0, cw - REC_W))); y = Math.max(TOP_H, Math.min(y, Math.max(TOP_H, ch - H)));
  v.setBounds({ x, y, width: REC_W, height: H });
  win.contentView.addChildView(v); v.setVisible(true); rec.shown = true;
}
const isMini = () => !!sidebarOpen() && sidebarW() <= SB_MINI + 6;
function hideMini() { clearInterval(hideMini.t); if (mini && mini.view && !mini.view.webContents.isDestroyed()) { mini.shown = false; mini.view.setVisible(false); mini.info = null; } }
// The overlay goes away when the pointer is no longer on the hovered row or on the overlay itself. This is checked against the pointer's real place on screen
// (a window that appears under a still pointer is never told the pointer entered it), twice running so a jitter at the edge does not close it.
function watchMini() {
  clearInterval(hideMini.t); let miss = 0;
  hideMini.t = setInterval(() => {
    if (!mini || !mini.shown || !mini.rect || !win || win.isDestroyed()) { clearInterval(hideMini.t); return; }
    const c = screen.getCursorScreenPoint(), b = win.getContentBounds();
    const inside = c.x >= b.x && c.x <= b.x + mini.right && c.y >= b.y + mini.rect.top && c.y <= b.y + mini.rect.bottom;
    miss = inside ? 0 : miss + 1;
    if (miss >= 2) { hideMini(); notesHover(null); }
  }, 120); hideMini.t.unref?.();
}
function showMini(info, rect) {
  if (!win || win.isDestroyed() || modalOpen || !isMini() || !info || !rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) return;
  if (!mini) mini = { view: null, ready: false, info: null, rect: null, right: 0, shown: false };
  if (!mini.view || mini.view.webContents.isDestroyed()) {
    mini.ready = false;
    mini.view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
    mini.view.setBackgroundColor('#00000000'); mini.view.setVisible(false); win.contentView.addChildView(mini.view);
    mini.view.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); mini.view.webContents.on('will-navigate', e => e.preventDefault());
    mini.view.webContents.once('did-finish-load', () => { mini.ready = true; if (mini.info) sendMini(); });
    mini.view.webContents.loadFile(path.join(__dirname, 'ui', 'minirow.html')).catch(() => {});
  }
  mini.info = info; mini.rect = { top: Math.round(rect.top), bottom: Math.round(rect.bottom) };
  if (info.id) notesHover(info.id, mini.rect);   // the notes window opens beside the overlay, as it does beside a full row
  if (mini.ready) sendMini();
}
function sendMini() { if (mini && mini.view && !mini.view.webContents.isDestroyed() && mini.info) mini.view.webContents.send('mini-row', { ...mini.info, appearance: appearance() }); }
function placeMini(cardW, cardH) {   // the page measured its card: put the window over the row and show it
  if (!mini || !mini.view || mini.view.webContents.isDestroyed() || !mini.info || !mini.rect) return;
  const PAD = 8, w = Math.max(SB_MINI, Math.min(320, Math.ceil(cardW)));
  if (Number.isFinite(cardH) && cardH > 0) mini.rect.bottom = mini.rect.top + Math.min(400, Math.ceil(cardH));   // the header card (v61) is taller than one row: the pointer may stay anywhere on it
  const h = Math.max(30, mini.rect.bottom - mini.rect.top);
  mini.view.setBounds({ x: 0, y: mini.rect.top - PAD, width: w + PAD, height: h + 2 * PAD }); mini.right = w;
  win.contentView.addChildView(mini.view); mini.view.setVisible(true); mini.shown = true; layoutNotes(); watchMini();
}
const DEV_RAIL = 44;   // the icon column; while one button is hovered the view is widened (dev.hover) so the button can extend over the console

const rightW = () => panelOpen ? panelW() : dev ? devW() : 0;   // width the page gives up on its right: the side panel or the developer console
let panel = null, panelOpen = false;   // the docked Downloads panel (its own native view, to the right of the page)
const icons = new Map();      // workspaceId -> { url, data } favicon as a data: URL, in memory only
const views = new Map();       // sessionId -> WebContentsView (one isolated partition each)
const titles = new Map();      // in-memory only, never persisted
const errors = new Map();      // in-memory only
const hardened = new Set();
const pmSenders = new Set();       // webContents ids allowed to report logins to the password manager
const blankLoading = new Set();   // sessions whose page has not committed yet (nothing to show): the UI shows a spinner instead
const candidates = new Map();     // sessionId -> a submitted login waiting to be CONFIRMED as successful (memory only, 10 min)
const loginState = new Map();
const APP_START = Date.now();   // sessions created before this are 'restored' (see establishBaseline)
const pageAuthFirst = new Map();   // sessionId -> first storage-token report of a waiting session (to tell 'was already signed in' from 'just signed in')
const pageAuth = new Map();   // sessionId -> true/false: does the loaded page keep a login token in its own storage? (evidence, in memory)     // sessionId -> 'in' | 'out' | 'unknown' (shown as the dot on each account)
const pendingUser = new Map();    // webContents id -> { origin, username, at }: the username typed on a first sign-in step (memory only)
const offers = new Map();         // offerId -> { origin, username, password } waiting for the user's answer (memory only)
const baselines = new Map();           // sessionId -> Map(cookie name|domain -> value hash), in memory only
const authSeen = new Set();            // sessions where a new login-like cookie appeared
const sessionByPartition = new Map();
const googleWins = new Map();
let googleSuffixes = sg.GOOGLE_SUFFIXES;
let googleInfoUrl = sg.LIST_ACCOUNTS_URL;
const googleBusy = new Set(), googleTimers = new Map(), suppressGoogle = new Set(), googlePrompted = new Set();

// Logs carry event names and opaque ids only. Never URLs, titles, cookies or headers.
const log = (event, id) => console.log(`[sb] ${event}${id ? ' ' + id.slice(0, 8) : ''}`);
const partitionOf = s => 'persist:' + s.partition;
const hostOf = u => { try { return new URL(u).hostname; } catch { return ''; } };
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hardenSession(part) {
  if (hardened.has(part)) return;
  hardened.add(part);
  const ses = session.fromPartition(part);
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(ALLOWED_PERMS.includes(perm)));
  ses.setPermissionCheckHandler((_wc, perm) => ALLOWED_PERMS.includes(perm));
  if (downloads) downloads.attach(ses);
  applySpell(ses);
}
// Spell checking language: the saved choice, Australian English until one is chosen (Chromium alone would pick American English).
const DEFAULT_SPELL = 'en-AU';
function applySpell(ses) {
  try {
    const want = (store && store.data.ui.spellLanguage) || DEFAULT_SPELL, avail = ses.availableSpellCheckerLanguages;
    const use = avail.includes(want) ? want : avail.includes(DEFAULT_SPELL) ? DEFAULT_SPELL : null;
    if (use) ses.setSpellCheckerLanguages([use]);
    syncDictionary(ses);
  } catch { /* spell checking is a convenience */ }
}
// The custom dictionary. Every account is its own browser session, so a word added in one would be unknown in the others: the list is kept here
// (Settings shows it) and put into every session. A word an account already had in its own dictionary is picked up into the list.
const wordsOf = key => (Array.isArray(store && store.data.ui[key]) ? store.data.ui[key] : []);
const spellSessions = () => [session.defaultSession, ...[...hardened].map(part => session.fromPartition(part))];
function syncDictionary(ses) {
  try {
    for (const w of wordsOf('customWords')) ses.addWordToSpellCheckerDictionary(w);
    ses.listWordsInSpellCheckerDictionary().then(have => {
      const gone = new Set(wordsOf('removedWords').map(w => w.toLowerCase())), ours = new Set(wordsOf('customWords').map(w => w.toLowerCase())), fresh = [];
      for (const w of have) { const k = w.toLowerCase(); if (gone.has(k)) ses.removeWordFromSpellCheckerDictionary(w); else if (!ours.has(k) && !/\s/.test(w)) { fresh.push(w); ours.add(k); } }
      if (fresh.length) store.setSettings({ customWords: [...wordsOf('customWords'), ...fresh] });
    }).catch(() => {});
  } catch { /* spell checking is a convenience */ }
}
function addWord(w) {
  w = String(w || '').trim();
  if (!w || /\s/.test(w) || w.length > 60) throw new Error('Enter one word, without spaces.');
  const k = w.toLowerCase();
  store.setSettings({ customWords: [...wordsOf('customWords'), w], removedWords: wordsOf('removedWords').filter(x => x.toLowerCase() !== k) });
  for (const ses of spellSessions()) try { ses.addWordToSpellCheckerDictionary(w); } catch {}
}
function removeWord(w) {
  const k = String(w || '').toLowerCase(), had = wordsOf('customWords').find(x => x.toLowerCase() === k) || String(w);
  store.setSettings({ customWords: wordsOf('customWords').filter(x => x.toLowerCase() !== k), removedWords: [...wordsOf('removedWords'), had] });
  for (const ses of spellSessions()) try { ses.removeWordFromSpellCheckerDictionary(had); } catch {}
}
const applySpellEverywhere = () => { for (const part of hardened) applySpell(session.fromPartition(part)); };

// Zip downloads: extract next to the zip, open the folder, then offer to delete the zip (to the Recycle Bin / Trash, so it can be recovered).
const binName = process.platform === 'win32' ? 'the Recycle Bin' : process.platform === 'darwin' ? 'the Trash' : 'the trash';
async function extractAndOpen(id, { deleteAfter = false } = {}) {
  const r = downloads && downloads.items.get(id); if (!r) return;
  try {
    const first = !(r.extractedDir && fs.existsSync(r.extractedDir));
    if (first) notify(`Extracting ${r.name}…`);
    const out = await downloads.extract(id);
    // v77: unzipping never opens the system's file explorer. Asking again for an extracted zip shows it in the app's own explorer.
    if (!first && !deleteAfter) return exploreInPanel(id);
    if (deleteAfter) {   // "Extract and delete zip": the zip goes to the Recycle Bin / Trash
      await downloads.trashZip(id);
      return notify(`Extracted ${out.files ? out.files + ' file' + (out.files === 1 ? '' : 's') + ' from ' : ''}${r.extractedFrom || r.name}, and moved the zip to ${binName}. The folder is now in Downloads in its place.`);
    }
    if (!first) return;
    const cur = currentSession(), body = `${out.files} file${out.files === 1 ? '' : 's'} from ${r.name}`;
    const shown = cur && views.has(cur.id) && !modalOpen && showToast({ kind: 'download', id: require('crypto').randomUUID(), dlId: id, ttl: 25000, title: 'Extracted', body,
      buttons: [{ id: 'trashzip', label: 'Delete the zip (to ' + binName + ')', icon: 'trash' }] });
    if (!shown) notify(`Extracted ${body}. The folder is in the Downloads panel, where you can explore it or delete the zip.`);
  } catch (e) { notify(`Could not extract ${r.name}: ${e.message}`); }
}
function exploreInPanel(id) {
  showPanel('downloads');
  if (!panel || panel.webContents.isDestroyed()) return;
  const go = () => panel.webContents.send('dl-explore', id);
  if (panel.webContents.isLoading()) panel.webContents.once('did-finish-load', go); else go();
}
const tellPanel = (ch, ...a) => { if (panel && !panel.webContents.isDestroyed()) panel.webContents.send(ch, ...a); };
// v67: right-click entries that lead back to where a download came from: the account (session) it was saved in and the page it started on.
function sourceItems(r) {
  const s = r.sessionId && store.session(r.sessionId), page = r.page || null;
  if (!r.sessionId && !page) return [{ type: 'separator' }, { label: 'Source account not recorded (older download)', enabled: false }];
  const ws = s && store.workspace(s.workspaceId), name = s ? [ws && ws.label, s.status === 'assigned' && s.label ? s.label : 'unassigned session'].filter(Boolean).join(' · ') : 'that account no longer exists';
  return [{ type: 'separator' }, { label: ('From: ' + name).slice(0, 90), enabled: false },
    { label: "Go to that account's tab", enabled: !!s, click: () => actions.selectSession(r.sessionId) },
    { label: 'Open its page in that account', enabled: !!s && !!page, click: () => { actions.selectSession(r.sessionId); const v = views.get(r.sessionId); if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(page).catch(() => {}); } },
    { label: 'Copy the page address', enabled: !!page, click: () => clipboard.writeText(page) }];
}
// Rename: opens the Downloads panel with that download's name ready to edit (the balloon has no text box).
function renameInPanel(id) {
  showPanel('downloads');
  const send = () => { if (panel && !panel.webContents.isDestroyed()) panel.webContents.send('dl-rename', id); };
  if (panel && panel.webContents.isLoading()) panel.webContents.once('did-finish-load', () => setTimeout(send, 150)); else setTimeout(send, 150);
}
async function trashZipNow(id) {
  const r = downloads && downloads.items.get(id); if (!r) return;
  try { await downloads.trashZip(id); notify(`Moved ${r.name} to ${binName}.`); } catch (e) { notify(`Could not delete ${r.name}: ${e.message}`); }
}

// Every website always has one waiting (unassigned) session ready, created without opening a page.
function ensurePending(wsId) {
  if (!store.workspace(wsId)) return null;
  return store.sessionsOf(wsId).find(x => x.status === 'pending') || store.addSession(wsId);
}

// Every saved Google account that is signed in. Accounts already used by a session (open or Closed) are NOT excluded:
// choosing one switches to / reopens that session instead of creating a duplicate (see useGoogle).
function chooserAccounts(provider = 'google') {
  return store.data.googleAccounts.filter(g => g.signedIn && (g.provider || 'google') === provider);
}

// Downloads go to <your Downloads folder>\<application name> unless a folder was chosen in Settings.
const defaultDownloadDir = () => path.join(app.getPath('downloads'), APP.NAME);
const downloadDir = () => process.env.SB_DOWNLOADS_DIR || (store && store.data.ui.downloadDir) || defaultDownloadDir();
function setDownloadDir(dir) {
  let d = null;
  if (dir) {
    d = path.resolve(String(dir));
    fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK);   // throws a clear error if it cannot be written
  }
  store.setSettings({ downloadDir: d }); if (downloads) downloads.dir = downloadDir(); push();
}
function currentSession() {
  const ws = store.workspace(store.activeWorkspaceId);
  const s = ws && store.session(ws.lastSessionId);
  return s && s.workspaceId === ws.id ? s : null;
}

const currentWorkspace = () => store.workspace(store.activeWorkspaceId);
const sidebarOpen = () => store.data.ui.sidebarOpen !== false;
// A tab is LOCKED to its site once it has an account: its default address can no longer be edited, and other sites open in tabs of their own.
// Until then (a new tab, or only the Unassigned session) the address is free, and the tab's default follows where you go.
const wsLocked = ws => !!ws && /^https?:/i.test(ws.startUrl || '') && store.sessionsOf(ws.id).some(x => x.status === 'assigned');
// Point a tab at a different site (only while it is not locked). The label follows if it was derived from the old address.
function setDefaultAddress(ws, url) {
  const old = hostOf(ws.startUrl).replace(/^www\./, ''), next = persistedUrl(url) || url;
  const patch = { startUrl: next, loginUrl: null };
  if (ws.label === 'New Tab' || ws.label === old) patch.label = hostOf(next).replace(/^www\./, '') || ws.label;
  store.updateWorkspace(ws.id, patch); push();
}
function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const sbw = sidebarOpen() ? sidebarW() : 0, dlw = rightW();
  const bounds = { x: sbw, y: TOP_H, width: Math.max(0, w - sbw - dlw), height: Math.max(0, h - TOP_H) };
  const cur = currentSession();
  for (const [id, v] of views) {
    if (taskWake.has(id)) continue;   // being woken for a timed action (see wakeView): leave it as wakeView set it
    v.setBounds(bounds); v.setVisible(!!cur && id === cur.id && !modalOpen && !blankLoading.has(id));
  }
  if (panel) {
    panel.setBounds({ x: Math.max(0, w - panelW()), y: TOP_H, width: panelW(), height: Math.max(0, h - TOP_H) });
    panel.setVisible(panelOpen && !modalOpen);
  }
  if (!isMini()) { hideMini(); if (mini) mini.right = 0; }
  if (dev) {
    const x = Math.max(0, w - devW()), ph = Math.max(0, h - TOP_H);
    dev.rail.setBounds({ x, y: TOP_H, width: Math.max(DEV_RAIL, dev.hover || 0), height: ph }); dev.rail.setVisible(!modalOpen);
    if (dev.host) { dev.host.setBounds({ x: x + DEV_RAIL, y: TOP_H, width: Math.max(0, devW() - DEV_RAIL), height: ph }); dev.host.setVisible(!modalOpen); }
  }
  if (notesFor && (modalOpen || !store.session(notesFor))) hideNotes(); else layoutNotes();
  placeRec();
  if (findFor && (modalOpen || !currentSession() || currentSession().id !== findFor)) hideFind(); else layoutFind();
}

// --- When was each account last looked at? Kept in memory while it is in view (so it is exact), and saved when you switch away, every minute
// while it stays in view, and on quit. Settings > Resources shows it, and "free memory automatically" unloads the longest-unused first.
const viewedAt = new Map(), savedViewedAt = new Map();
let lastViewing = null;
const lastViewedOf = s => Math.max(viewedAt.get(s.id) || 0, s.lastViewedAt || 0, s.lastUsedAt || 0);   // lastUsedAt: accounts from before this was tracked
function saveViewed(id) { const t = viewedAt.get(id); if (t && store.session(id) && t !== savedViewedAt.get(id)) { savedViewedAt.set(id, t); store.updateSession(id, { lastViewedAt: t }); } }
function noteViewing(now = Date.now()) {
  const cur = currentSession(), id = cur && isViewed(cur.id) ? cur.id : null;
  if (id) { viewedAt.set(id, now); if (now - (savedViewedAt.get(id) || 0) > 60000) saveViewed(id); }
  if (lastViewing && lastViewing !== id) saveViewed(lastViewing);
  lastViewing = id;
}
// --- Account activity: once a second, read each open account's page and update Idle / Working / Waiting / Inactive (see activity.js).
const isViewed = id => { const cur = currentSession(); return !!(cur && cur.id === id && win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()); };
function activityTick() {
  if (!win || win.isDestroyed()) return;
  let cpu = new Map();
  try { for (const m of app.getAppMetrics()) cpu.set(m.pid, m.cpu.percentCPUUsage); } catch { /* no readings: only loading and sound count */ }
  let changed = false;
  noteViewing();
  for (const s of store.data.sessions) {
    if (s.status !== 'assigned') continue;
    const v = views.get(s.id), wc = v && !v.webContents.isDestroyed() ? v.webContents : null, before = activity.state(s.id);
    let pid = 0; try { pid = wc ? wc.getOSProcessId() : 0; } catch {}
    const ld = !!wc && wc.isLoading();
    if (ld !== loadingNow.has(s.id)) { if (ld) loadingNow.add(s.id); else loadingNow.delete(s.id); changed = true; }   // the blue bar is for loading only
    const now = activity.update(s.id, { hasView: !!wc, loading: !!wc && wc.isLoading(), audible: !!wc && wc.isCurrentlyAudible(), cpu: cpu.get(pid) || 0, viewed: isViewed(s.id), pageBusy: pageBusy.has(s.id) });
    if (now !== before) changed = true;
  }
  if (changed) push();
}
// What the whole app (every window, tab, account and helper process) is using, shown beside the address bar.
const TYPE_NAMES = { Browser: 'App', Tab: 'Pages', GPU: 'Graphics', Utility: 'Helpers', Zygote: 'Helpers', 'Sandbox helper': 'Helpers' };
function resourceTick() {
  if (!win || win.isDestroyed() || win.isMinimized() || !win.isVisible()) return;
  let cpu = 0, mem = 0, procs = 0; const by = {};
  for (const m of app.getAppMetrics()) {
    const kb = (m.memory && (m.memory.privateBytes || m.memory.workingSetSize)) || 0, name = TYPE_NAMES[m.type] || 'Other';
    cpu += (m.cpu && m.cpu.percentCPUUsage) || 0; mem += kb * 1024; procs++;
    by[name] = (by[name] || 0) + kb * 1024;
  }
  // sys: how loaded the whole computer is (not just this app). The colour behind CPU and RAM follows these.
  win.webContents.send('res', { cpu: Math.max(0, Math.min(100, cpu / (require('os').cpus().length || 1))), mem, procs, by, sys: { cpu: cpuMeter.sample(), mem: sysload.memPercent(), total: require('os').totalmem() } });
}
// The full breakdown shown in Settings > Resources: this computer's memory, then this app, then each website tab, then each account in a tab.
// A page's memory is its own process (its renderer). Accounts that share a process are counted once, under the first.
function resourceDetail() {
  const os = require('os'), cores = os.cpus().length || 1;
  const total = os.totalmem(), free = os.freemem();
  const metrics = app.getAppMetrics(), byPid = new Map(metrics.map(m => [m.pid, m]));
  const memOf = m => ((m.memory && (m.memory.privateBytes || m.memory.workingSetSize)) || 0) * 1024, cpuOf = m => (m.cpu && m.cpu.percentCPUUsage) || 0;
  const appMem = metrics.reduce((n, m) => n + memOf(m), 0), appCpu = metrics.reduce((n, m) => n + cpuOf(m), 0);
  const counted = new Set(), tabs = [];
  for (const ws of store.workspaces) {
    const accounts = [];
    for (const s of store.sessionsOf(ws.id)) {
      const v = views.get(s.id), wc = v && !v.webContents.isDestroyed() ? v.webContents : null;
      let mem = 0, cpu = 0, shared = false;
      if (wc) { let pid = 0; try { pid = wc.getOSProcessId(); } catch {} const m = byPid.get(pid); if (m) { if (counted.has(pid)) shared = true; else { counted.add(pid); mem = memOf(m); cpu = cpuOf(m) / cores; } } }
      accounts.push({ id: s.id, label: s.status === 'assigned' ? (s.label || 'Account') : 'Not signed in yet', open: !!wc, mem, cpu, shared, assigned: s.status === 'assigned', current: !!currentSession() && currentSession().id === s.id, busy: !!wc && (taskRunning.has(s.id) || pageBusy.has(s.id) || activity.state(s.id) === 'working'), lastUsed: lastViewedOf(s), viewing: isViewed(s.id), frozen: frozen.has(s.id) ? { at: frozen.get(s.id).at, before: frozen.get(s.id).before, purged: frozen.get(s.id).purged, ineffective: !!frozen.get(s.id).ineffective } : null });
    }
    tabs.push({ id: ws.id, label: ws.label || hostOf(ws.startUrl) || 'New Tab', mem: accounts.reduce((n, a) => n + a.mem, 0), cpu: accounts.reduce((n, a) => n + a.cpu, 0), accounts });
  }
  const tabsMem = tabs.reduce((n, t) => n + t.mem, 0);
  return { auto: autoFreeStatus(), system: { total, free, used: total - free, usedPercent: sysload.memPercent(total, free), others: Math.max(0, total - free - appMem) }, app: { mem: appMem, cpu: Math.min(100, appCpu / cores), procs: metrics.length, other: Math.max(0, appMem - tabsMem) }, tabs };
}
// Why is an account's sign-in (not) detected? Lists what the detector looks at, with NO values: cookie names and flags, the names of page
// storage entries that look like a login, and which parts of the page look signed in. For the Settings > Diagnostics page.
const diagWaiters = new Map();
ipcMain.on('diag:reply', (e, token, data) => { const w = diagWaiters.get(token); if (w && w.id === e.sender.id) { diagWaiters.delete(token); w.resolve(data); } });
function askPage(wc, ms = 1500) {
  return new Promise(resolve => {
    const token = require('crypto').randomUUID(); diagWaiters.set(token, { id: wc.id, resolve });
    setTimeout(() => { if (diagWaiters.delete(token)) resolve(null); }, ms);
    try { wc.send('diag:ask', token); } catch { diagWaiters.delete(token); resolve(null); }
  });
}
async function signinDiagnostics(id) {
  const s = store.session(id); if (!s) throw new Error('That account no longer exists.');
  const sg = require('./signin'), host = siteHost(s), prov = providers.forHost ? providers.forHost(host) : null, now = Date.now() / 1000;
  const ses = session.fromPartition(partitionOf(s));
  const all = await ses.cookies.get({});
  const cookies = all.map(c => ({
    name: c.name, domain: c.domain, path: c.path, httpOnly: !!c.httpOnly, secure: !!c.secure, session: !c.expirationDate,
    expires: c.expirationDate ? new Date(c.expirationDate * 1000).toISOString().slice(0, 10) : '', sameSite: c.sameSite || '',
    forThisSite: !!sg.siteMatches(c.domain, host), live: !c.expirationDate || c.expirationDate > now, looksLikeLogin: !!sg.isAuthLike(c)
  })).sort((a, b) => (b.looksLikeLogin - a.looksLikeLogin) || a.name.localeCompare(b.name));
  const v = views.get(id), wc = v && !v.webContents.isDestroyed() ? v.webContents : null;
  const page = wc ? await askPage(wc) : null;
  const hits = cookies.filter(c => c.looksLikeLogin && c.forThisSite && c.live);
  return {
    app: app.getVersion(), account: s.label || '(unnamed)', status: s.status, site: host, provider: prov ? (prov.name || 'known') : 'none (generic rules)',
    verdict: s.login || 'unknown', signedInBy: s.authBy || '', everSignedIn: !!s.everSignedIn, markedLoggedOut: !!s.loggedOut,
    address: wc ? (() => { try { const u = new URL(wc.getURL()); return u.origin + u.pathname; } catch { return ''; } })() : '(page not open)',
    cookiesTotal: cookies.length, cookiesThatCount: hits.map(c => c.name), cookies, page
  };
}
// Free the memory of accounts: their pages are unloaded (the same as closing the account). They stay signed in and load again when opened.
// The page being looked at is reloaded instead of unloaded. Nothing is freed while a download is running. Returns what was done.
async function freeSessions(ids) {
  if ([...downloads.items.values()].some(r => r.state === 'progressing')) throw new Error('A download is running. Wait for it to finish, then free memory.');
  const cur = currentSession() && currentSession().id, out = { freed: [], reloaded: [], skipped: [] };
  for (const id of ids) {
    const s = store.session(id), v = views.get(id); if (!s || !v || v.webContents.isDestroyed()) continue;
    const label = s.status === 'assigned' ? (s.label || 'Account') : 'Not signed in yet';
    if (s.status !== 'assigned') { out.skipped.push(label + ' (nothing is saved to come back to)'); continue; }
    if (id === cur) { try { v.webContents.reload(); out.reloaded.push(label); } catch { out.skipped.push(label); } continue; }
    try { await session.fromPartition(partitionOf(s)).cookies.flushStore(); } catch { /* best effort */ }
    await keepWhereYouWere(id);
    destroyView(id); out.freed.push(label);
  }
  layout(); push();
  return out;
}
// --- Free memory automatically: when the computer's memory use is at or above the limit set in Settings > Resources, unload ONE account page
// (the one used longest ago; see autofree.js for what is never touched), wait for the system to give the memory back, measure again, and
// repeat until the use is below the limit or nothing is left that may be unloaded. One notice sums up each spell of freeing.
let autoLastRun = 0, autoBusy = false, autoSpell = null, autoLast = null, autoState = 'off';
const autoOn = () => !!(store && store.data.ui.autoFreeOn), autoLimit = () => autofree.clampPercent(store && store.data.ui.autoFreePercent);
function autoFreeStatus() { return { on: autoOn(), percent: autoLimit(), state: autoOn() ? autoState : 'off', last: autoLast }; }
const loadedAt = new Map();
function autoCandidates() {
  const out = [];
  for (const s of store.data.sessions) {
    const v = views.get(s.id), wc = v && !v.webContents.isDestroyed() ? v.webContents : null;
    out.push({ id: s.id, open: !!wc, assigned: s.status === 'assigned', current: !!currentSession() && currentSession().id === s.id,
      busy: !!wc && (traffic.recordingSession() === s.id || savingSite === s.id || pageBusy.has(s.id) || loadingNow.has(s.id) || activity.state(s.id) === 'working' || (() => { try { return wc.isCurrentlyAudible(); } catch { return false; } })() || !!popupFor(s.id)), frozen: frozen.has(s.id), lastUsed: Math.max(lastViewedOf(s), loadedAt.get(s.id) || 0) });   // loadedAt: just loaded by the refresh button, so not the first to be unloaded or frozen
  }
  return out;
}
function endAutoSpell(used) {
  if (!autoSpell) return;
  const sp = autoSpell; autoSpell = null;
  autoLast = { at: Date.now(), labels: sp.labels, from: Math.round(sp.from), to: Math.round(used) };
  notify(`Memory use was ${autoLast.from}%. Unloaded ${sp.labels.length === 1 ? sp.labels[0] : sp.labels.length + ' accounts (' + sp.labels.join(', ') + ')'} to free it, now ${autoLast.to}%. They load again when opened.`);
}
async function autoFreeTick() {
  if (autoBusy || !store || !win || win.isDestroyed()) return;
  if (!autoOn()) { autoState = 'off'; autoSpell = null; return; }
  const used = sysload.memPercent();
  if (!autofree.shouldRun({ on: true, usedPercent: used, limit: autoLimit(), now: Date.now(), lastRunAt: autoLastRun })) {
    if (used < autoLimit()) { autoState = 'watching'; if (autoSpell && Date.now() - autoLastRun >= autofree.COOLDOWN_MS) endAutoSpell(used); }
    return;
  }
  if ([...downloads.items.values()].some(r => r.state === 'progressing')) { autoState = 'waiting-download'; return; }
  const next = autofree.pickNext(autoCandidates(), Date.now());
  if (!next) { autoState = 'nothing'; endAutoSpell(used); return; }
  autoBusy = true;
  try {
    const s = store.session(next.id), label = s ? (s.label || 'Account') : 'Account';
    autoLastRun = Date.now(); autoState = 'freeing';
    if (!autoSpell) autoSpell = { from: used, labels: [] };
    const r = await freeSessions([next.id]);
    if (r.freed.length) autoSpell.labels.push(label);
  } catch (e) { autoState = 'watching'; log('auto-free-failed'); } finally { autoBusy = false; }
}
// Measured every 3 seconds, every second once memory use is at or above 90% (a heavy page can use the last few percent quickly).
(function autoFreeLoop() { autoFreeTick().catch(() => {}).finally(() => setTimeout(autoFreeLoop, autofree.pollDelay(sysload.memPercent())).unref?.()); })();
setInterval(() => { try { resourceTick(); } catch { /* an indicator must never break the app */ } }, 2000).unref?.();
setInterval(() => { try { activityTick(); } catch { /* never break the app for an indicator */ } }, 1000).unref?.();

// --- Notes popover. A list of notes for one account, in its own view ABOVE the page (like the side panel), to the right of the accounts
// panel. It opens when the pointer rests on an account row (or from the account's menu, then it stays until closed), stays while the
// pointer is over it or a note is being edited, and closes shortly after the pointer leaves.
const NOTES_W = 340;
let notesView = null, notesFor = null, notesPinned = false, notesOver = false, notesEditing = false, notesH = 220;
let notesShowT = null, notesHideT = null, notesReady = false, notesBounds = null;
const notesAnchors = new Map();   // sessionId -> row rectangle in the window (reported by the accounts panel)
function notesList(id) { return store.notesOf(id).filter(n => n.hidden !== true); }   // the hover window shows the notes that are not hidden
const hiddenCount = id => store.notesOf(id).filter(n => n.hidden === true).length;
function sendNotes() {
  if (!notesView || notesView.webContents.isDestroyed() || !notesFor) return;
  const s = store.session(notesFor); if (!s) return;
  if (!notesReady) return;   // first use: the page is still loading; it is sent when it has loaded (see createNotesView)
  notesView.webContents.send('notes:show', { id: s.id, label: s.label || 'Account', notes: notesList(s.id), hidden: hiddenCount(s.id), appearance: appearance() });
}
const SHADOW = 12;   // room around a floating box for its shadow: the view is this much bigger on every side, and see-through
// The pointer (or focus) is on an account's row, or its collapsed-column overlay (id), or has left (null).
function notesHover(id, rect) {
  if (!id) { clearTimeout(notesShowT); if (notesFor && !notesPinned) scheduleHideNotes(); return; }
  id = String(id);
  const r = rect && Number.isFinite(rect.top) && Number.isFinite(rect.bottom) ? { top: rect.top, bottom: rect.bottom } : null;
  if (r) notesAnchors.set(id, r);
  clearTimeout(notesHideT);
  if (notesFor === id) { layoutNotes(); return; }
  if (notesPinned) return;   // one that was opened from the menu stays until closed
  clearTimeout(notesShowT); notesShowT = setTimeout(() => showNotes(id, r), notesFor ? 120 : 300);
}
function layoutNotes() {
  if (!notesView || !win || win.isDestroyed() || !notesFor) return;
  const [w, h] = win.getContentSize(), a = notesAnchors.get(notesFor);
  // The whole view, shadow room included, stays inside the window: a view that hangs over the window's edge is clipped and can flicker (v52).
  const x = Math.max(sidebarOpen() ? sidebarW() : 0, mini && mini.right || 0) + 6, avail = Math.max(120, h - TOP_H - 2 * SHADOW - 2), box = Math.min(notesH - 2 * SHADOW, avail), width = Math.max(220, Math.min(NOTES_W, w - x - 8));
  const wanted = a ? a.top - 8 : TOP_H + 8, minY = TOP_H + SHADOW, maxY = h - 2 - SHADOW - box, y = Math.round(Math.max(minY, Math.min(wanted, Math.max(minY, maxY))));
  const nb = { x: Math.max(0, x - SHADOW), y: y - SHADOW, width: width + 2 * SHADOW, height: box + 2 * SHADOW };
  const o = notesBounds; if (o && o.x === nb.x && o.y === nb.y && o.width === nb.width && o.height === nb.height) return;   // nothing changed: do not touch the view
  notesBounds = nb; notesView.setBounds(nb);
}
function createNotesView() {
  notesView = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'notes-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  notesView.setBackgroundColor('#00000000');
  const wc = notesView.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', e => e.preventDefault());
  wc.on('blur', () => { if (notesFor && !notesOver && !notesEditing) scheduleHideNotes(120, true); });   // clicked elsewhere
  win.contentView.addChildView(notesView);
  notesView.setVisible(false);
  wc.once('did-finish-load', () => { notesReady = true; sendNotes(); });
  wc.loadFile(path.join(__dirname, 'ui', 'notes.html'));
}
function showNotes(id, anchor, { pin = false, focus = false } = {}) {
  const s = store.session(id);
  if (!s || s.status !== 'assigned' || modalOpen || !win || win.isDestroyed()) return;
  if (!notesView) createNotesView();
  clearTimeout(notesHideT); clearTimeout(notesShowT);
  const changed = notesFor !== id;
  notesFor = id; if (anchor) notesAnchors.set(id, anchor);
  if (pin) notesPinned = true; else if (changed) notesPinned = false;
  if (changed) { notesEditing = false; notesH = 220; }
  layoutNotes();
  win.contentView.addChildView(notesView);   // adding it again raises it above any page view created since
  notesView.setVisible(true);
  if (changed || pin) sendNotes();
  if (focus) { notesView.webContents.focus(); notesView.webContents.send('notes:focus-add'); }
}
function hideNotes() {
  clearTimeout(notesShowT); clearTimeout(notesHideT);
  const wasFocused = notesView && !notesView.webContents.isDestroyed() && notesView.webContents.isFocused();
  notesFor = null; notesPinned = false; notesOver = false; notesEditing = false;
  notesBounds = null; if (notesView && !notesView.webContents.isDestroyed()) notesView.setVisible(false);
  if (wasFocused && win && !win.isDestroyed()) win.webContents.focus();
}
function scheduleHideNotes(ms = 350, force = false) {
  clearTimeout(notesHideT);
  notesHideT = setTimeout(() => { if (!force && (notesPinned || notesOver || notesEditing)) return; if (notesOver || notesEditing) return; hideNotes(); }, ms);
}
// A note's link: only ever on the account's own website. Checked again here, at the moment it is opened.
function openNoteLink(sessionId, noteId) {
  const s = store.session(sessionId), n = s && (s.notes || []).find(x => x.id === noteId);
  if (!s || !n || !n.link) return false;
  const ws = store.workspace(s.workspaceId);
  if (!ws || !isHttp(n.link) || !scope.sameSite(ws.startUrl, n.link)) { notify('That note’s link is no longer on this website.'); return false; }
  actions.selectSession(sessionId);
  const v = views.get(sessionId); if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(n.link).catch(() => {});
  return true;
}
function notesTrusted(e) { return !!(notesView && e.sender === notesView.webContents); }
function wireNotesIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => {
    if (!notesTrusted(e) || !notesFor) return { ok: false, error: 'Untrusted sender' };
    try { const value = await fn(...a); push(); return { ok: true, value }; } catch (err) { return { ok: false, error: err.message }; }
  });
  h('notes:add', t => { store.addNote(notesFor, t); return notesList(notesFor); });
  h('notes:edit', (id, t) => { store.editNote(notesFor, String(id), t); return notesList(notesFor); });
  h('notes:remove', id => { const removed = store.removeNote(notesFor, String(id)); return { notes: notesList(notesFor), removed }; });
  h('notes:link', (id, link) => { store.setNoteLink(notesFor, String(id), link); return notesList(notesFor); });
  h('notes:restore', (note, i) => { store.restoreNote(notesFor, note, i); return notesList(notesFor); });
  h('notes:hide', (id, hide) => { store.setNoteHidden(notesFor, String(id), hide !== false); return { notes: notesList(notesFor), hidden: hiddenCount(notesFor) }; });
  h('notes:reorder', ids => { store.reorderNotes(notesFor, ids); return notesList(notesFor); });
  const on = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (notesTrusted(e)) fn(...a); });
  on('notes:over', b => { notesOver = !!b; if (b) clearTimeout(notesHideT); else scheduleHideNotes(); });
  on('notes:editing', b => { notesEditing = !!b; if (!b && !notesOver) scheduleHideNotes(); });
  on('notes:size', hh => { const n = Math.max(60 + 2 * SHADOW, Math.min(4000, Math.round(hh))); if (n !== notesH) { notesH = n; layoutNotes(); } });
  on('notes:close', () => hideNotes());
  on('notes:go', id => { if (openNoteLink(notesFor, String(id))) hideNotes(); });
  // The accounts panel reports when the pointer (or keyboard focus) is on an account row, and the row's place in the window.
  ipcMain.handle('notes:hover', (e, id, rect) => {
    if (!win || e.sender !== win.webContents) return { ok: false, error: 'Untrusted sender' };
    notesHover(id, rect); return { ok: true };
  });
}

// --- All notes: a tab of the accounts panel (beside the Accounts tab). While it is showing, the list of all the notes replaces the list of accounts;
// choosing a note selects its account and goes back to the Accounts tab. The page draws the list from the state sent to it (allNotes).
function allNotesData() {
  const ws = store.workspace(store.activeWorkspaceId); if (!ws) return [];
  return store.sessionsOf(ws.id).filter(s => s.status === 'assigned').sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
    .flatMap(s => (s.notes || []).map(n => ({ sessionId: s.id, label: s.label || 'Account', noteId: n.id, text: n.text, linked: !!n.link, hidden: n.hidden === true })));
}
function setSideTab(tab) {
  const want = tab === 'notes';
  if (want === allOpen) return;
  allOpen = want;
  if (allOpen) hideNotes();   // the hover notes box would sit over the list
  hideMini();
  layout(); push();   // layout: a collapsed panel opens out for the list, and goes back when the list is left
}
// A panel edge is being dragged (live: not saved yet) or was let go (commit: saved).
const WIDTH_LIMITS = { sidebarWidth: [SB_MINI, 460], panelWidth: [260, 760], devWidth: [360, 1000] };
function setWidth(key, wd, commit) {
  const lim = WIDTH_LIMITS[key], n = Math.round(Number(wd));
  if (!lim || !Number.isFinite(n) || !store) return;
  store.data.ui[key] = Math.max(lim[0], Math.min(lim[1], n));
  if (key === 'sidebarWidth' && n >= 180) store.data.ui.sidebarExpandW = Math.min(460, n);   // v61: remembered, so collapsing and expanding again returns to it
  layout();
  if (commit) { store.setSettings({ [key]: store.data.ui[key], ...(key === 'sidebarWidth' && store.data.ui.sidebarExpandW ? { sidebarExpandW: store.data.ui.sidebarExpandW } : {}) }); push(); }
}
function wireAllNotesIpc() {
  const mine = e => !!(win && !win.isDestroyed() && e.sender === win.webContents);
  ipcMain.handle('sidebar:tab', (e, tab) => { if (mine(e)) setSideTab(String(tab)); return { ok: true }; });
  ipcMain.handle('notes:unhide', (e, id, noteId) => {
    if (!mine(e) || !store.session(String(id))) return { ok: false, error: 'That account is gone.' };
    try { store.setNoteHidden(String(id), String(noteId), false); } catch (err) { return { ok: false, error: err.message }; }
    if (notesFor === String(id)) sendNotes();
    push(); return { ok: true };
  });
  ipcMain.handle('notes:pick', (e, id, noteId) => {
    if (!mine(e) || !store.session(String(id))) return { ok: false, error: 'That account is gone.' };
    actions.selectSession(String(id));
    if (noteId) openNoteLink(String(id), String(noteId));   // a note with a link goes to it; any other note just selects its account
    setSideTab('accounts'); return { ok: true };
  });
}

// --- Find in page (Ctrl+F). A small bar in its own view above the page, top right. The searching is Chromium's own find-in-page.
let findReady = false, findPending = null, findView = null, findFor = null, findWc = null, findOnFound = null, findText = '', findLast = { text: '', mc: false };
function layoutFind() {
  if (!findView || !win || win.isDestroyed() || !findFor) return;
  const [w] = win.getContentSize(), right = w - rightW() - 12, width = Math.min(380, Math.max(280, right - 260));
  findView.setBounds({ x: Math.max(0, right - width) - SHADOW, y: TOP_H + 8 - SHADOW, width: width + 2 * SHADOW, height: 46 + 2 * SHADOW });
}
function showFind() {
  const cur = currentSession(), v = cur && views.get(cur.id);
  if (!cur || !v || v.webContents.isDestroyed() || modalOpen || !win || win.isDestroyed()) return;
  if (!findView) {
    findView = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'find-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
    findView.setBackgroundColor('#00000000');
    findView.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    findView.webContents.on('will-navigate', e => e.preventDefault());
    win.contentView.addChildView(findView); findView.setVisible(false);
    findView.webContents.once('did-finish-load', () => { findReady = true; if (findPending) { const f = findPending; findPending = null; f(); } });
    findView.webContents.loadFile(path.join(__dirname, 'ui', 'find.html'));
  }
  if (findFor && findFor !== cur.id) stopFind();   // a different page: its own search
  findFor = cur.id; findWc = v.webContents;
  if (!findOnFound) {
    findOnFound = (_e, r) => { if (findView && !findView.webContents.isDestroyed()) findView.webContents.send('find:result', { active: r.activeMatchOrdinal || 0, matches: r.matches || 0 }); };
    findWc.on('found-in-page', findOnFound);
  }
  layoutFind(); win.contentView.addChildView(findView); findView.setVisible(true);
  const send = () => { findView.webContents.send('find:show', { text: findText, appearance: appearance() }); findView.webContents.focus(); };
  if (!findReady) findPending = send; else send();
}
function stopFind() {
  try { if (findWc && !findWc.isDestroyed()) { if (findOnFound) findWc.removeListener('found-in-page', findOnFound); findWc.stopFindInPage('clearSelection'); } } catch { /* page gone */ }
  findOnFound = null; findWc = null;
}
function hideFind() {
  const wasFocused = findView && !findView.webContents.isDestroyed() && findView.webContents.isFocused();
  stopFind(); findFor = null;
  if (findView && !findView.webContents.isDestroyed()) findView.setVisible(false);
  const cur = currentSession(), v = cur && views.get(cur.id);
  if (wasFocused && v && !v.webContents.isDestroyed()) v.webContents.focus();   // back to the page, like any browser
}
function wireFindIpc() {
  const trusted = e => !!(findView && e.sender === findView.webContents);
  ipcMain.on('find:query', (e, text, o) => {
    if (!trusted(e) || !findWc || findWc.isDestroyed()) return;
    findText = String(text || '').slice(0, 500);
    if (!findText) { findWc.stopFindInPage('clearSelection'); findView.webContents.send('find:result', { active: 0, matches: 0 }); return; }
    const mc = !!(o && o.matchCase), next = !!(o && o.next);
    if (!next && (findText === findLast.text && mc !== findLast.mc)) findWc.stopFindInPage('clearSelection');   // Chromium keeps the old search when only the case option changed
    findLast = { text: findText, mc };
    findWc.findInPage(findText, { forward: o && o.forward !== false, findNext: next, matchCase: mc });
  });
  ipcMain.on('find:close', e => { if (trusted(e)) hideFind(); });
  ipcMain.handle('find:open', e => { if (win && e.sender === win.webContents) showFind(); return { ok: true }; });
}

// --- Downloads popup (Chrome-style bubble under the toolbar)
function sendDownloads() {
  if (!downloads) return;
  const p = downloads.payload();
  for (const wc of [win && win.webContents, panel && panel.webContents]) if (wc && !wc.isDestroyed()) wc.send('downloads', p);
}
function createPanel() {
  panel = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const wc = panel.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', e => e.preventDefault());
  win.contentView.addChildView(panel);
  panel.setVisible(false);
  wc.loadFile(path.join(__dirname, 'ui', 'downloads.html'));
}
function showPanel(tab) {
  if (dev) closeDevDock();   // the side panel and the developer console share the same strip
  if (!panel) createPanel();
  if (['downloads', 'passwords', 'sessions', 'traffic', 'scripts'].includes(tab)) panelTab = tab;
  downloads.checkFiles(); panelOpen = true; layout(); push(); sendDownloads();
  if (!panel.webContents.isDestroyed()) panel.webContents.send('side-tab', panelTab);
}
let grabbing = false, grabTimer = null;
function setGrab(on) {
  clearTimeout(grabTimer);
  if (!win || win.isDestroyed()) { grabbing = false; return; }
  if (on) {
    if (process.platform !== 'win32' || win.isFocused() || grabbing) return;
    grabbing = true; win.setFocusable(false);
    grabTimer = setTimeout(() => setGrab(false), 6000);
  } else if (grabbing) { grabbing = false; win.setFocusable(true); }
}
function hidePanel() { if (!panelOpen) return; panelOpen = false; layout(); push(); }
function togglePanel(tab = 'downloads') { if (panelOpen && panelTab === tab) hidePanel(); else showPanel(tab); }
// v61: the toolbar button steps through three states: hidden -> collapsed (avatars) -> expanded -> hidden.
function sidebarMode() { return !sidebarOpen() ? 'hidden' : sidebarW() <= SB_MINI + 6 ? 'collapsed' : 'expanded'; }   // as drawn: the All notes list shows a collapsed panel expanded
function toggleSidebar() {
  const m = sidebarMode();
  hideMini();
  if (m === 'hidden') { store.setSettings({ sidebarWidth: SB_MINI }); store.setSidebar(true); }                 // -> collapsed
  else if (m === 'collapsed') { store.setSettings({ sidebarWidth: sidebarExpandW() }); }                        // -> expanded
  else { if (sidebarRealW() >= 180) store.setSettings({ sidebarExpandW: sidebarRealW() }); store.setSidebar(false); if (allOpen) allOpen = false; }   // -> hidden (the width is kept for next time)
  layout(); push();
}

// --- Three-dot menu (replaces the application menu) and the accounts right-click menu. Native menus draw above web views.
function openMainMenu(pos) {
  const cur = currentSession(), v = cur && views.get(cur.id);
  const hasPage = !!(v && isHttp(v.webContents.getURL()));
  Menu.buildFromTemplate(withMenuIcons(ctxmenu.buildMainMenu(
    { hasPage, capturing: !!liveSave, canSuggest: !!(vault && vault.available), hasView: !!v },
    { settings: () => win.webContents.send('open-settings'), suggestLogin: () => forceSuggest(), external: () => actions.external(), console: () => toggleConsole(), traffic: () => showPanel('traffic'), scripts: () => showPanel('scripts'), saveSite: () => { saveSite(); }, saveLive: () => { saveSite(1, true); }, saveFinish: () => { finishSave(); }, saveCancel: () => { cancelSave(); }, exit: () => app.quit() }
  ))).popup({ window: win, x: Math.round(pos?.x || 0), y: Math.round(pos?.y || 0) });
}
// v73: the page of the account on screen, and the files it loads, into a new folder in Downloads.
const panelSend = (ch, v) => { if (panel && !panel.webContents.isDestroyed()) panel.webContents.send(ch, v); };
async function saveSite(factor = 1, live = false) {
  const s = currentSession(), v = s && views.get(s.id), wc = v && v.webContents;
  if (!wc || wc.isDestroyed() || !isHttp(wc.getURL())) return;
  showPanel('downloads');
  const note = t => panelSend('side-note', t);
  if (savingSite) return note('A site is already being saved.');
  if (traffic.recordingSession() === s.id) return note('Stop the site recording first, then save.');
  if (live && traffic.state().on) return note('Another tab is being recorded. Stop that first.');   // v77: this capture records too
  const limits = CaptureLimits.get(store.data.ui, factor);
  savingSite = s.id; savedOver = null; panelSend('site-warn', null); note('Saving this site\'s files. The page will reload…');
  try {
    // v77: "while I use the page" also records the site traffic, from the first load, and exports it when finished
    const session = await siteSave.start(wc, limits, { live, beforeLoad: live ? minBuffers => traffic.start(wc, s.id, wc.getURL(), { minBuffers }) : null });
    const run = { session, sid: s.id, wc, limits, factor, live };
    if (!live) return await writeSave(run);
    liveSave = run;
    run.gone = () => cancelSave(); wc.once('destroyed', run.gone);
    panelSend('site-cap', true); note('Capturing. Use the page, then press Finish.');
  } catch (e) { savingSite = null; if (live) stopCaptureRecording(s.id); note('Could not save the site: ' + e.message); }
}
// Takes what has arrived and writes the folder.
async function writeSave({ session, sid, limits, factor, live }) {
  const note = t => panelSend('side-note', t);
  try {
    const got = await session.finish(live ? () => stopCaptureRecording(sid) : null), url = new URL(got.pageUrl);
    const out = downloads.addFolder('site ' + url.hostname, dir => siteSave.write(dir, got), { host: url.hostname, sessionId: sid, page: got.pageUrl });
    let exported = '';
    if (live) {   // v77: the export (text and ids blanked) is its own file in Downloads, apart from the saved folder, so it can be shared alone
      try { const rec = downloads.addText(traffic.state().hideSite ? 'site-traffic.md' : `site-traffic ${url.hostname}.md`, traffic.exportText()); const cut = traffic.state().over; exported = ` Traffic export: “${rec && rec.name ? rec.name : 'site-traffic.md'}”.` + (cut ? ` ${cut} repl${cut === 1 ? 'y was' : 'ies were'} cut off in it.` : ''); }
      catch (e) { exported = ' The traffic export failed: ' + e.message; }
    }
    note(`Saved ${out.files} file${out.files === 1 ? '' : 's'} to “${out.name}”.` + exported + (got.skipped ? ` ${got.skipped} could not be saved.` : ''));
    if (got.over || got.cut) {
      savedOver = { sid, live };
      const why = [got.over ? `${got.over} file${got.over === 1 ? ' was' : 's were'} over ${limits.mb.saveFileMB} MB and left out.` : '', got.cut ? `The save stopped at ${limits.mb.saveTotalMB} MB or ${siteSave.MAX_FILES} files, so some are missing.` : ''].filter(Boolean).join(' ');
      panelSend('site-warn', { text: why, again: factor === 1 });
    }
    return out;
  } catch (e) { note('Could not save the site: ' + e.message); }
  finally { savingSite = null; }
}
// v77: stops the recording a capture started (what was recorded stays on the Site traffic tab)
function stopCaptureRecording(sid) { try { if (traffic.recordingSession() === sid) traffic.stop(); } catch { /* the account went away */ } }
function endLive() {
  const run = liveSave; liveSave = null;
  if (run && !run.wc.isDestroyed()) run.wc.removeListener('destroyed', run.gone);
  panelSend('site-cap', false); return run;
}
async function finishSave() { const run = endLive(); if (run) { showPanel('downloads'); panelSend('side-note', 'Saving…'); return writeSave(run); } }
async function cancelSave() { const run = endLive(); if (!run) return; stopCaptureRecording(run.sid); await run.session.cancel().catch(() => {}); savingSite = null; panelSend('side-note', 'Capture cancelled. Nothing was saved.'); }
// The Highlight submenu of an account (v61): the colours to choose from (the standard ones, then the ones used lately), Other colour… for the full window, and
// Clear. A colour chosen here keeps the alarm's time and sound as they are, like the Highlight window does.
const swatchCache = new Map();
function swatchIcon(hex) {
  if (!swatchCache.has(hex)) { let img = null; try { img = nativeImage.createFromBuffer(require('./swatch').dot(hex), { scaleFactor: 2 }); } catch { /* no picture */ } swatchCache.set(hex, img); }
  return swatchCache.get(hex) || undefined;
}
function setHighlight(id, color) {
  const s = store.session(id); if (!s) return;
  const cur = s.alarm || {};
  const r = Alarm.make({ at: cur.at != null ? cur.at : undefined, color: color || undefined, sound: cur.sound === true, keep: cur.keep === true });
  if (!r.ok) { notify(r.error); return; }
  store.setAlarm(id, r.alarm); alarmRinging.delete(id);
  if (color) store.setSettings({ recentColors: Alarm.pushColor(store.data.ui.recentColors, color) });
  alarmTick(); push();
}
function highlightMenu(id, s, more) {
  const now = s.alarm && s.alarm.color ? s.alarm.color : null;
  const item = (label, hex) => ({ label, icon: swatchIcon(hex), type: 'checkbox', checked: now === hex, click: () => setHighlight(id, hex) });
  const recent = Alarm.cleanColors((store.data.ui && store.data.ui.recentColors) || []);
  return [
    { label: 'Clear highlight', enabled: !!now, click: () => setHighlight(id, null) },   // v62: first
    { type: 'separator' },
    ...Alarm.PALETTE.map(([name, hex]) => item(name, hex)),
    ...(recent.length ? [{ type: 'separator' }, ...recent.map(hex => item(hex.toUpperCase(), hex))] : []),
    { type: 'separator' },
    { label: 'Other colour…', click: more }
  ];
}
// v77: accounts picked with Ctrl / Shift in the side panel
let pickedAccounts = [];
const pickedWith = id => { const list = pickedAccounts.filter(x => { const s = store.session(x); return s && s.status === 'assigned'; }); return list.length > 1 && list.includes(id) ? list : null; };
function accountsMenu(ids) {
  const list = ids.map(x => store.session(x)), colour = hex => { for (const x of ids) setHighlight(x, hex); };
  const each = fn => async () => { for (const x of ids) { try { await fn(x); } catch (e) { notify(e.message); } } };
  const recent = Alarm.cleanColors((store.data.ui && store.data.ui.recentColors) || []);
  const item = (label, hex) => ({ label, icon: swatchIcon(hex), type: 'checkbox', checked: list.every(s => s.alarm && s.alarm.color === hex), click: () => colour(hex) });
  Menu.buildFromTemplate([
    { label: `${ids.length} accounts selected`, enabled: false },
    { type: 'separator' },
    { label: 'Highlight', submenu: [
      { label: 'Clear highlight', enabled: list.some(s => s.alarm && s.alarm.color), click: () => colour(null) },
      { type: 'separator' },
      ...Alarm.PALETTE.map(([name, hex]) => item(name, hex)),
      ...(recent.length ? [{ type: 'separator' }, ...recent.map(hex => item(hex.toUpperCase(), hex))] : []),
      { type: 'separator' },
      { label: 'Other colour…', click: () => win.webContents.send('ctx', { action: 'highlight', id: ids[0], ids }) }] },
    { type: 'separator' },
    { label: 'Open', enabled: ids.some(x => !views.has(x)), click: each(x => { if (!views.has(x)) actions.selectSession(x); }) },
    { label: 'Close', enabled: ids.some(x => views.has(x)), click: each(x => (views.has(x) ? actions.closeSession(x) : null)) },
    { label: 'Log out', click: each(x => actions.logoutSession(x)) },
    { type: 'separator' },
    { label: `Remove ${ids.length} accounts…`, click: () => win.webContents.send('ctx', { action: 'removemany', id: ids[0], ids }) }
  ]).popup({ window: win });
}
function accountMenu(id) {
  const s = store.session(id); if (!s) return;
  const many = pickedWith(id); if (many) return accountsMenu(many);
  // A single & in a menu label is the Windows keyboard-shortcut marker (it hides the & and underlines the next character, which showed as a double space), so a real & is written &&.
  const send = action => win.webContents.send('ctx', { action, id });
  if (s.status === 'assigned') {
    const siblings = store.sessionsOf(s.workspaceId).filter(x => x.status === 'assigned');
    const idx = siblings.findIndex(x => x.id === id);
    const state = loginState.get(id) || 'unknown';
    Menu.buildFromTemplate([
      { label: 'Rename…', click: () => send('rename') },
      ...(store.data.ui.showAlarmMenu === true ? [{ label: 'Alarm…', click: () => send('alarm') }] : []),
      ...(store.data.ui.showAlarmMenu === true && s.alarm && s.alarm.at != null ? [{ label: 'Clear alarm', click: () => { store.setAlarm(id, s.alarm.color ? { color: s.alarm.color } : null); alarmRinging.delete(id); alarmTick(); push(); } }] : []),
      { label: 'Highlight', submenu: highlightMenu(id, s, () => send('highlight')) },
      { label: 'Timed actions…', click: () => send('tasks') },
      { label: s.watch && s.watch.on ? 'State change (on)…' : 'State change…', click: () => send('watch') },
      ...(taskRunning.has(id) || taskWaiting.has(id) ? [{ label: 'Stop timed action', click: () => stopTask(id) }] : []),
      { type: 'separator' },
      { label: state === 'in' ? 'Log in again' : 'Log in', click: () => actions.loginSession(id).catch(e => notify(e.message)) },
      { label: 'Log out', click: () => actions.logoutSession(id).catch(e => notify(e.message)) },
      ...(views.has(id) ? [] : [{ type: 'separator' }, { label: 'Open', click: () => actions.selectSession(id) }]),
      { type: 'separator' },
      { label: 'Remove account…', click: () => send('remove') }
    ]).popup({ window: win });
  }
}

// --- Copied time (v53). While the app is in front, the clipboard text is checked for a time (only checked: it is never stored or logged). A new
// text with a time in it makes the card in the window offer to open Timed actions with that time. The same text is not offered twice in a row.
let clipLast = null;
// Move the account's timed action to one date and time, on the page in front (v56, v58). The steps and the run log stay. With a date it becomes "once" on that date;
// with only a time, a daily or chosen-days action keeps its days and changes its time, and a one-off moves to the next time that clock time comes round.
function setTaskWhen(id, w) {
  const s = store.session(String(id)); if (!s || s.status !== 'assigned' || !s.task) throw new Error('That account has no timed action.');
  w = w || {}; const old = s.task.schedule; let schedule;
  if (w.date) schedule = { kind: 'once', date: String(w.date), time: String(w.time || ''), enabled: true, lastKey: '' };
  else if (old && old.kind !== 'once') schedule = { ...old, time: String(w.time || ''), enabled: true, lastKey: '' };
  else { const [hh, mm] = String(w.time || '').split(':').map(Number), d = new Date(); d.setSeconds(0, 0); d.setHours(hh, mm); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    const p2 = n => String(n).padStart(2, '0'); schedule = { kind: 'once', date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, time: String(w.time || ''), enabled: true, lastKey: '' }; }
  const r = Tasks.check({ ...s.task, log: undefined, schedule, url: /^https?:\/\/\S{1,1990}$/i.test(String(w.url || '')) ? String(w.url) : s.task.url });
  if (!r.ok) throw new Error(r.error);
  const t = store.setTask(s.id, { ...r.task, log: s.task.log }); push(); return t;
}
let clipBusy = false;
async function clipTick() {
  if (clipBusy) return;
  if (!store || !win || win.isDestroyed() || !win.isFocused() || store.data.ui.clipTime === false) return;
  // In Electron 45 the main process's clipboard.readText() returns a Promise, so it is awaited (this is also fine where it is plain text).
  let t = ''; clipBusy = true; try { t = (await clipboard.readText()) || ''; } catch { return; } finally { clipBusy = false; }
  if (typeof t !== 'string' || t === clipLast) return; clipLast = t;
  if (!t || t.length > 500) return;
  const time = Tasks.timeIn(t), date = Tasks.dateIn(t); if (!time && !date) return;
  const cur = currentSession(); if (!cur || cur.status !== 'assigned' || modalOpen) return;
  // The offer is a toast, a small window above the page: the app's own page sits underneath the account's page and cannot show a card over it (v58).
  // A date: move the timed action to that date (with the copied time, or the action's own); a time alone: to that time. Either way it runs on the page in front.
  const hasTask = !!(cur.task && cur.task.steps && cur.task.steps.length), sch = cur.task && cur.task.schedule;
  const at = time || (sch && sch.time) || null;
  if (date && at) { const [hh, mm] = at.split(':').map(Number), [y, mo, d] = date.split('-').map(Number); if (new Date(y, mo - 1, d, hh, mm).getTime() <= Date.now() && !time) return; }   // a date already past, with no time of its own, is not offered
  const v = views.get(cur.id), u = v && !v.webContents.isDestroyed() ? v.webContents.getURL() : '', url = /^https?:\/\//i.test(u) ? u : null;
  const h12 = (() => { try { return !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch { return false; } })();
  const showTime = tm => { const [hh, mm] = tm.split(':').map(Number); return h12 ? `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}` : tm; };
  const when = date ? `${Tasks.fmtDate(date)}${at ? ', ' + showTime(at) : ''}` : showTime(time), what = date ? 'Date' : 'Time';
  const label = cur.label || 'this account';
  const can = hasTask && at;   // the account already has a timed action and there is a time to move it to
  const shown = showToast({ kind: 'clip', id: require('crypto').randomUUID(), ttl: 20000, sid: cur.id, date, time: at, url,
    title: `${what} found: ${when}`,
    body: can ? `Update the timed action for ${label} to run ${date ? 'then' : 'at ' + showTime(at)}${url ? ' on this page' : ''}?` : `Set a timed action for ${label}?`,
    buttons: can ? [{ id: 'update', label: 'Update timed action', primary: true }, { id: 'edit', label: 'Edit…' }] : [{ id: 'edit', label: 'Open Timed actions', primary: true }] });
  if (!shown) try { win.webContents.send('clip:edit', { id: cur.id, time: at || undefined, date: date || undefined }); } catch { /* the window is going */ }
}
Promise.resolve().then(() => clipboard.readText()).then(t => { if (typeof t === 'string' && clipLast === null) clipLast = t; }).catch(() => { if (clipLast === null) clipLast = ''; });   // what was already copied when the app started is not offered
setInterval(clipTick, 1200).unref?.();

// --- State change watch (v53). Every 2 s the page of each loaded account with a watch is asked whether its element is there. The first answer is the
// baseline, so something already on the page does not fire "appears". Then appears / disappears / changes fire the chosen actions, at most once a minute.
const watchMem = new Map();   // account id -> { present, sig, busy }
const WATCH_COOLDOWN = 60000;
async function watchFire(s, why) {
  const w = s.watch, id = s.id, who = s.label || 'Account';
  store.data.sessions.find(x => x.id === id).watch.lastFired = Date.now();
  if (!w.keep) store.data.sessions.find(x => x.id === id).watch.on = false;
  store._save();
  if (w.message) notify(`${who}: state change — ${why}.`);
  if (w.alarm || w.color) store.setAlarm(id, w.alarm ? { at: Date.now(), sound: true, ...(w.color ? { color: w.color, keep: true } : {}) } : { color: w.color });
  if (w.run) { try { await runTask(id, 'watch', taskGen); } catch (e) { notify(`${who}: the state change could not run the timed action (${e.message}).`); } }
  alarmTick(); push();
}
async function watchTick() {
  if (!store || !win || win.isDestroyed()) return;
  for (const s of store.data.sessions) {
    const w = s.watch; if (!w || !w.on || s.status !== 'assigned') continue;
    const v = views.get(s.id); if (!v || v.webContents.isDestroyed() || !isHttp(v.webContents.getURL())) { watchMem.delete(s.id); continue; }
    const m = watchMem.get(s.id) || {}; if (m.busy || taskRunning.has(s.id)) continue;
    m.busy = true; watchMem.set(s.id, m);
    try {
      const r = await pageOp(v.webContents, 'peek', { loc: w.loc }, 3000);
      if (!r || !r.ok) continue;
      const first = m.present === undefined, was = m.present, wasSig = m.sig;
      m.present = r.present; m.sig = r.sig;
      if (first) continue;
      const cool = Date.now() - (w.lastFired || 0) < WATCH_COOLDOWN; if (cool) continue;
      const name = Tasks.locName(w.loc);
      if (w.kind === 'appears' && !was && r.present) await watchFire(s, `“${name}” appeared`);
      else if (w.kind === 'disappears' && was && !r.present) await watchFire(s, `“${name}” disappeared`);
      else if (w.kind === 'changes' && was && r.present && r.sig !== wasSig) await watchFire(s, `“${name}” changed`);
    } catch { /* a watch must never break the app */ } finally { m.busy = false; }
  }
  for (const id of [...watchMem.keys()]) if (!store.session(id)) watchMem.delete(id);
}
setInterval(() => { watchTick().catch(() => {}); }, 2000).unref?.();

// --- Alarm & highlight of an account (see ui/alarm.js). Once a second: an alarm whose time has come starts to ring (the taskbar button flashes and the
// page plays the sound if it was asked to). It rings until the person touches the account row, or, when that account is showing, its page
// (alarm:page from sitepreload.js). Touches in the first moment are ignored so the movement that was already under way does not stop it at once.
// An alarm that came due while the app was closed rings as soon as the app starts. Nothing is kept once it has been switched off.
const alarmRinging = new Map();   // account id -> when it began to ring
const ALARM_GRACE = 1200;
function alarmTick() {
  if (!store || !win || win.isDestroyed()) return;
  const now = Date.now(); let changed = false;
  for (const id of [...alarmRinging.keys()]) if (!store.session(id)) { alarmRinging.delete(id); changed = true; }
  for (const s of store.data.sessions) {
    const ringing = Alarm.state(s.alarm, now) === 'ringing';
    if (ringing && !alarmRinging.has(s.id)) { alarmRinging.set(s.id, now); changed = true; }
    else if (!ringing && alarmRinging.has(s.id)) { alarmRinging.delete(s.id); changed = true; }
  }
  if (changed) { try { win.flashFrame(alarmRinging.size > 0); } catch {} push(); }
}
function ackAlarm(id) {
  const t = alarmRinging.get(id);
  if (t === undefined || Date.now() - t < ALARM_GRACE) return false;
  const a = store.session(id) && store.session(id).alarm;
  store.setAlarm(id, a && a.keep && a.color ? { color: a.color } : null); alarmRinging.delete(id);   // "keep the highlight": only the time is finished
  try { win.flashFrame(alarmRinging.size > 0); } catch {}
  push(); return true;
}
ipcMain.on('alarm:page', e => { const sid = e.sender && !e.sender.isDestroyed() ? sessionIdOfSender(e.sender) : null; if (sid) ackAlarm(sid); });
setInterval(() => { try { alarmTick(); } catch { /* an alarm must never break the app */ } }, 1000).unref?.();

// --- Open closed accounts (v37; "Load all" in v36): the button left of Back. Opens every account of the active website tab that is not loaded (the Closed
// ones, including those unloaded to free memory), LOAD_BATCH at a time with a short pause between batches, so twenty pages do not all start together.
// Already-open accounts are left alone, because reloading them could lose typed text. Pages load hidden; the account in view stays in view. Each one
// counts as just used for the memory freeing and freezing, so they are not undone straight away.
const LOAD_BATCH = 15;
let loadAllBusy = false;
async function loadAllAccounts(wsId) {
  if (loadAllBusy) throw new Error('Already opening the closed accounts of this website.');
  const ws = store.workspace(wsId); if (!ws) throw new Error('That website is gone.');
  const todo = store.sessionsOf(wsId).filter(s => s.status === 'assigned' && !views.has(s.id));
  if (!todo.length) { notify('Every account on this website is already open.'); return { loaded: 0, failed: [] }; }
  loadAllBusy = true; push();
  let n = 0;
  try {
    for (let i = 0; i < todo.length; i += LOAD_BATCH) {
      for (const s of todo.slice(i, i + LOAD_BATCH)) {
        if (!store.session(s.id) || views.has(s.id)) continue;
        ensureView(s, { taskPage: true }); loadedAt.set(s.id, Date.now()); n++;
      }
      layout(); push();
      if (i + LOAD_BATCH < todo.length) await new Promise(r => setTimeout(r, 1000));   // a short pause between batches of 15
    }
    await new Promise(r => setTimeout(r, 2500));
  } finally { loadAllBusy = false; push(); }
  const failed = todo.filter(s => errors.get(s.id)).map(s => s.label || 'Account');
  notify(`Opened ${n} account${n === 1 ? '' : 's'}.` + (failed.length ? ` ${failed.length} could not load: ${failed.join(', ')}.` : ''));
  return { loaded: n, failed };
}

// --- Timed actions (v38; rules in ui/tasks.js, the runner in taskrun.js, the page side at the end of sitepreload.js). Each account can have a list of steps (click,
// type, press a key, wait...) and a schedule. A run sends REAL input to the account's page (it works while the account is hidden and does not take the focus
// from the account you are using). Runs go one at a time. A step that cannot find its element stops the run with a message; it never clicks a remembered position.
const Tasks = require('./ui/tasks.js');
const taskrun = require('./taskrun');
const pageOp = taskrun.createPageOps(ipcMain);
const taskWake = new Set();      // account ids shown for a moment (one pixel in the window corner) so a page that has never been in view will take input
// A page that was created out of view (loaded in the background) does not take real input until it has been in view once (checked in Electron). So before a
// run in the background the page is shown for a third of a second with only its top-left pixel inside the window corner (its layout keeps its full size),
// then put back by layout(). Moving it fully off the window, or shrinking it to one pixel, does not work: the first is not "in view", the second leaves
// the page believing its window is one pixel wide.
async function wakeView(id, during) {
  const v = views.get(id); if (!v || v.webContents.isDestroyed() || !win || win.isDestroyed()) return;
  taskWake.add(id);
  try {
    const [w, h] = win.getContentSize(), b = v.getBounds();
    v.setBounds({ x: Math.max(0, w - 1), y: Math.max(0, h - 1), width: b.width, height: b.height }); v.setVisible(true);
    await new Promise(r => setTimeout(r, 350));
    if (during) await during();   // while the view is awake (a hidden view's screenshot would be an old picture)
  } finally { taskWake.delete(id); layout(); }
}
const taskRunning = new Map();   // account id -> { abort, step, total, how, since }
const taskWaiting = new Set();   // account ids queued behind another run
let taskGen = 0, recorder = null, taskAwake = null;
// Different accounts run at the same time (at most MAX_PARALLEL; the rest wait their turn). Runs that must be SHOWN (they change which account is on screen) take turns
// through the foreground lock, because only one account can be on screen.
const MAX_PARALLEL = 4;
const slots = { n: 0, q: [], acquire() { return new Promise(res => { const go = () => { slots.n++; res(() => { slots.n--; const nx = slots.q.shift(); if (nx) nx(); }); }; if (slots.n < MAX_PARALLEL) go(); else slots.q.push(go); }); } };
let fgTail = Promise.resolve();
const fgAcquire = () => { let rel; const mine = new Promise(r => { rel = r; }); const prev = fgTail; fgTail = prev.then(() => mine); return prev.then(() => rel); };
const tcfg = () => {
  const u = (store && store.data.ui) || {};
  return { show: u.taskShow === 'shown', notify: ['fail', 'always', 'never'].includes(u.taskNotify) ? u.taskNotify : 'fail', retries: [0, 1, 2].includes(u.taskRetry) ? u.taskRetry : 1, retrySafe: u.taskRetrySafe !== false, delaySec: Number.isInteger(u.taskDelay) && u.taskDelay >= 0 && u.taskDelay <= 600 ? u.taskDelay : 30, catchUp: Number.isInteger(u.taskCatchUp) ? u.taskCatchUp : 10,
    shots: u.taskShots !== false, autoOpen: u.taskAutoOpen !== false, paused: !!u.taskPause, keepAwake: !!u.taskKeepAwake };
};
// v78: the name of the page a timed action runs on: its title (remembered the first time it is seen), or else its address.
function taskPageName(s) {
  const url = s.task && s.task.url; if (!url) return '';
  const v = views.get(s.id), wc = v && !v.webContents.isDestroyed() ? v.webContents : null;
  if (wc && !wc.isLoading() && Tasks.samePage(wc.getURL(), url)) { const t = String(wc.getTitle() || '').replace(/\s+/g, ' ').trim().slice(0, 80); if (t && t !== s.task.title) s.task.title = t; }
  if (s.task.title) return s.task.title;
  try { const u = new URL(url); return (u.host + u.pathname.replace(/\/$/, '')).slice(0, 80); } catch { return ''; }
}
const taskStateOf = id => { const r = taskRunning.get(id); return r ? { step: r.step + 1, total: r.total, how: r.how, retry: r.retry || 0 } : (taskWaiting.has(id) ? { waiting: true } : null); };
const recordingState = () => (recorder ? { id: recorder.id, label: (store.session(recorder.id) || {}).label || 'Account', count: recorder.steps.length, skipped: recorder.skipped, pick: !!recorder.pick, recent: recorder.steps.slice(-5).map(x => Tasks.describe(x)) } : null);
async function waitLoaded(wc, aborted, ms) {
  const end = Date.now() + ms;
  while (!wc.isDestroyed() && wc.isLoading() && Date.now() < end) { if (aborted()) return; await new Promise(r => setTimeout(r, 300)); }
  if (!wc.isDestroyed() && !aborted()) await new Promise(r => setTimeout(r, 1500));   // a page built by scripts needs a moment after "loaded"
}
// Tell the person how a run went (a run they started is always reported; a scheduled one by the setting).
function taskTell(s, how, entry, cfg) {
  const who = s.label || 'Account', mine = how === 'manual' || how === 'test';
  if (cfg.notify === 'never' && !mine) return;
  if (!(mine || cfg.notify === 'always' || (!entry.ok && cfg.notify === 'fail'))) return;
  notify(`${who}: ` + (entry.ok ? (how === 'test' ? 'test finished (every step but the last was run).' : 'timed action finished.') : `timed action stopped. ${entry.message}`));
}
async function runTask(id, how, gen) {
  const s = store.session(id);
  if (!s || s.status !== 'assigned' || !s.task || !s.task.steps.length) return null;
  if (taskRunning.has(id)) return null;
  const cfg = tcfg(), task = s.task;
  const steps = how === 'test' ? task.steps.slice(0, -1) : task.steps;
  const run = { abort: false, step: 0, total: steps.length, how, since: Date.now() };
  taskRunning.set(id, run); taskWaiting.delete(id); push();
  const aborted = () => run.abort || gen !== taskGen || !store.session(id);
  let result, wc = null, back = null, fgRelease = null, loadedFirst = false;
  // v48: a picture of the page at the start and after every step, kept only if the run fails (the filmstrip of Settings > Timed actions > Screenshots).
  const frames = []; let attempt = 1;
  const grab = async () => {
    const img = await wc.capturePage(); if (!img || img.isEmpty()) return null;
    const sz = img.getSize(), small = sz.width > 800 ? img.resize({ width: 800 }) : img;
    return small.toJPEG(65);
  };
  const snap = async (label, ok) => {
    if (!cfg.shots || !wc || wc.isDestroyed() || frames.length >= 90) return;
    try {
      const cur = currentSession(); let jpeg = null;
      if (cur && cur.id === id) jpeg = await grab(); else await wakeView(id, async () => { jpeg = await grab(); });
      if (jpeg) frames.push({ label, ok, attempt, jpeg });
    } catch { /* no picture this time */ }
  };
  const needFg = async () => { if (!fgRelease) fgRelease = await fgAcquire(); };
  try {
    if (how === 'test' && task.steps.length < 2) throw new Error('A test needs at least two steps (it stops before the last one).');
    if (!views.has(id)) {
      if (how === 'schedule' && !cfg.autoOpen) throw new Error('The account was closed, and Settings say not to open it for a timed action.');
      ensureView(s); layout(); push();
    }
    loadedAt.set(id, Date.now());
    const v = views.get(id); if (!v || v.webContents.isDestroyed()) throw new Error('The account page could not be opened.');
    wc = v.webContents; thawSession(id);
    await waitLoaded(wc, aborted, 45000);
    if (aborted()) throw new Error('Stopped.');
    if (!isHttp(wc.getURL())) throw new Error('The account has no web page open.');
    // v47: before step 1, be on the page the action was set up on. Only a different page is loaded (the # part and a trailing slash do not count), once,
    // and only on the account's own website. If it cannot be loaded the run stops with that message.
    if (task.url && Tasks.sameSite(wc.getURL(), task.url) && !Tasks.samePage(wc.getURL(), task.url)) {
      try { await wc.loadURL(task.url); } catch (e) { if (!(e && /ERR_ABORTED/.test(String(e.message)))) throw new Error('The saved page could not be loaded, so nothing was run.'); }
      await new Promise(r => setTimeout(r, 500)); await waitLoaded(wc, aborted, 45000);
      if (aborted()) throw new Error('Stopped.');
      if (!isHttp(wc.getURL())) throw new Error('The saved page could not be loaded, so nothing was run.');
      await new Promise(r => setTimeout(r, 1500)); loadedFirst = true;
    }
    if (task.show === null ? cfg.show : task.show) { await needFg(); if (aborted()) throw new Error('Stopped.'); const cur = currentSession(); if (!cur || cur.id !== id) { back = cur ? cur.id : null; actions.selectSession(id); } }
    try { wc.setBackgroundThrottling(false); } catch { /* optional */ }
    { const cur = currentSession(); if (!(cur && cur.id === id) && !back) await wakeView(id); }
    await snap(loadedFirst ? 'Start (after loading the saved page)' : 'Start', true);
    const go = () => taskrun.runSteps({ wc, steps, pageOp, aborted, report: i => { run.step = i; push(); },
      shot: (i, ok) => snap(`Step ${i + 1}: ${Tasks.describe(steps[i])}${ok ? '' : ' (failed)'}`, ok) });
    result = await go();
    if (result.blocked && result.retrySafe && back === null) {   // it would not take input out of view: show it and try once more
      await needFg(); const cur = currentSession(); if (!cur || cur.id !== id) { back = cur ? cur.id : null; actions.selectSession(id); await new Promise(r => setTimeout(r, 800)); result = await go(); }
    }
    // Settings > Timed actions > "If a timed action fails": load the saved page address (or reload the page) and run the steps again from the start.
    // v47: when a run fails, look at what the page shows now and compare it with set-up. A usage limit is not cured by trying again, so it is not retried.
    let diag = null;
    if (!result.ok && !result.stopped) diag = await diagnoseNow(wc, task, result);
    let tries = 0;
    while (!result.ok && !result.stopped && !(diag && diag.limit) && tries < cfg.retries && !aborted() && !/took too long/.test(result.message || '') && (!cfg.retrySafe || Tasks.retrySafe(steps, result.done || 0))) {
      tries++; run.retry = tries; run.step = 0; attempt = tries + 1; push();
      await refreshForRetry(wc, task.url, aborted);
      if (aborted()) break;
      await snap('Start of attempt ' + attempt, true);
      result = await go();
    }
    if (tries) result = { ...result, message: result.ok ? `Worked after refreshing the page and trying again${tries > 1 ? ` (${tries} times)` : ''}.` : `${result.message || ''} Refreshed the page and tried again ${tries === 1 ? 'once' : tries + ' times'}.`.trim() };
    if (!result.ok && !result.stopped && !(diag && diag.limit && !tries)) { const d2 = await diagnoseNow(wc, task, result); if (d2) diag = d2; }
    if (diag && !result.ok && !result.stopped) result = { ...result, message: `${diag.limit ? `Limit reached: ${diag.limit} Not retried. ` : ''}${result.message || ''}${diag.text ? ' ' + diag.text : ''}`.trim() };
    if (loadedFirst) result = { ...result, message: result.ok ? 'Loaded the saved page first. ' + (result.message || '') : (result.message || '') + ' (Loaded the saved page first.)' };
    result.message = (result.message || '').trim();
  } catch (e) { result = { ok: false, done: 0, message: e.message }; }
  try { if (wc && !wc.isDestroyed()) wc.setBackgroundThrottling(true); } catch { /* optional */ }
  try { const cur = currentSession(); if (back && cur && cur.id === id && store.session(back)) actions.selectSession(back); } catch { /* optional */ }
  if (fgRelease) fgRelease();
  taskRunning.delete(id);
  const entry = { at: Date.now(), ok: !!result.ok, how, steps: result.done || 0, total: steps.length, message: result.message || '' };
  if (!result.ok && !result.stopped && frames.length) { entry.rid = keepShots(s, entry, frames); }
  if (store.session(id)) { store.recordRun(id, entry); logRun(s, how, entry); taskTell(s, how, entry, cfg); if (how === 'schedule') endOnce(id); }
  push();
  return entry;
}
// What the page shows now against what it showed at set-up: { text, limit } or null. Never throws.
async function diagnoseNow(wc, task, result) {
  try {
    if (!wc || wc.isDestroyed()) return null;
    const r = await pageOp(wc, 'survey', {}, 4000); if (!r || !r.ok) return null;
    const st = task.steps[result && result.done], target = result && result.cover && st && st.loc ? Tasks.locName(st.loc) : '';   // what the failing step was reaching for
    return Tasks.diagnose(task.base, Tasks.normalizeBase(r), target);
  } catch { return null; }
}
// Load the page the timed action was set up on (when it is still on the account's own website), or just reload what is showing, then wait for it.
async function refreshForRetry(wc, url, aborted) {
  try {
    if (url && Tasks.sameSite(wc.getURL(), url)) { try { await wc.loadURL(url); } catch (e) { if (!(e && /ERR_ABORTED/.test(String(e.message)))) throw e; } }
    else wc.reloadIgnoringCache();
  } catch { try { wc.reloadIgnoringCache(); } catch { /* the page is gone */ } }
  await new Promise(r => setTimeout(r, 500)); await waitLoaded(wc, aborted, 45000); await new Promise(r => setTimeout(r, 1500));
}
// Pictures of failed runs, newest last, in memory only (never saved): the last 10 failed runs. rid -> { label, at, frames[] }.
const runShots = new Map();
function keepShots(s, entry, frames) {
  const rid = require('crypto').randomUUID().replace(/-/g, '').slice(0, 16);
  runShots.set(rid, { label: s.label || 'Account', at: entry.at, message: entry.message, frames });
  while (runShots.size > 10) runShots.delete(runShots.keys().next().value);
  return rid;
}
// One page that holds a failed run's whole filmstrip (pictures inside it), for sending to someone or keeping.
function shotsHtml(r) {
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const d = new Date(r.at).toLocaleString();
  return `<!doctype html><meta charset="utf-8"><title>Timed action screenshots</title><style>body{font:14px system-ui,sans-serif;margin:20px;max-width:900px}figure{margin:0 0 22px}img{max-width:100%;border:1px solid #888}figcaption{margin:4px 0;font-weight:600}.bad figcaption{color:#b00020}</style>`
    + `<h1>${esc(r.label)}: timed action</h1><p>${esc(d)}</p><p>${esc(r.message || '')}</p>`
    + r.frames.map(f => `<figure class="${f.ok ? '' : 'bad'}"><figcaption>${esc(f.attempt > 1 ? `Try ${f.attempt}: ` : '')}${esc(f.label)}</figcaption><img alt="${esc(f.label)}" src="data:image/jpeg;base64,${f.jpeg.toString('base64')}"></figure>`).join('');
}
// What ran since the app started (kept in memory only, never saved): shown in Settings > Timed actions.
const runLog = [];
function logRun(s, how, entry) { runLog.unshift({ id: s.id, label: s.label || '', ...entry, how }); if (runLog.length > 200) runLog.length = 200; }
// A "Once" schedule is finished by its run (or by missing it): the time goes, the steps stay, and so does the account's log.
function endOnce(id) { const s = store.session(id); if (s && s.task && s.task.schedule && s.task.schedule.kind === 'once') store.setTask(id, { ...s.task, schedule: null }); }
const sleepAbortable = async (ms, stop) => { const end = Date.now() + ms; while (Date.now() < end) { if (stop()) return false; await new Promise(r => setTimeout(r, Math.min(500, Math.max(1, end - Date.now())))); } return !stop(); };
// delayMs: scheduled runs wait this long after their time (Settings > Timed actions > Start delay); runs you start yourself pass 0.
function enqueueTask(id, how, delayMs = 0) {
  if (taskRunning.has(id) || taskWaiting.has(id)) return false;
  taskWaiting.add(id); const gen = taskGen; push();
  const stale = () => gen !== taskGen || !taskWaiting.has(id);
  (async () => {
    let release = null;
    try {
      if (delayMs > 0 && !(await sleepAbortable(delayMs, stale))) return;
      if (stale()) return;
      release = await slots.acquire();
      if (!stale()) await runTask(id, how, gen);
    } catch (e) { log('task-run-failed'); } finally { if (release) release(); taskWaiting.delete(id); push(); }
  })();
  return true;
}
const stopTask = id => { const r = taskRunning.get(id); if (r) r.abort = true; taskWaiting.delete(id); push(); };
function stopAllTasks() { taskGen++; for (const r of taskRunning.values()) r.abort = true; taskWaiting.clear(); push(); }

// The once-in-five-seconds check: which schedules are due (see Tasks.due), and keeping the computer awake while schedules exist (a setting, off by default).
function taskTick() {
  if (!store || !win || win.isDestroyed()) return;
  const cfg = tcfg(), now = Date.now();
  const any = store.data.sessions.some(s => s.status === 'assigned' && s.task && s.task.schedule && s.task.schedule.enabled && s.task.steps.length);
  if (powerSaveBlocker) {
    if (cfg.keepAwake && any && taskAwake === null) { try { taskAwake = powerSaveBlocker.start('prevent-app-suspension'); } catch { /* optional */ } }
    else if ((!cfg.keepAwake || !any) && taskAwake !== null) { try { powerSaveBlocker.stop(taskAwake); } catch { /* optional */ } taskAwake = null; }
  }
  if (cfg.paused) return;
  for (const s of store.data.sessions) {
    if (s.status !== 'assigned' || !s.task || !s.task.schedule || (store.workspace(s.workspaceId) || {}).closed) continue;
    const d = Tasks.due(s.task.schedule, now, { graceMin: cfg.catchUp });
    if (d.fire) { store.setScheduleKey(s.id, d.key); if (s.task.steps.length) enqueueTask(s.id, 'schedule', cfg.delaySec * 1000); }
    else if (d.missed) {
      store.setScheduleKey(s.id, d.key);
      const entry = { at: now, ok: false, how: 'missed', steps: 0, total: s.task.steps.length, message: cfg.catchUp ? `It was ${Math.round(d.late / 60000)} min late (more than the ${cfg.catchUp} min allowed), so it was skipped.` : 'The app was not running at the time, so it was skipped.' };
      store.recordRun(s.id, entry); logRun(s, 'missed', entry); taskTell(s, 'missed', entry, cfg); endOnce(s.id); push();
    }
  }
}
setInterval(() => { try { taskTick(); } catch { /* a schedule must never break the app */ } }, 5000).unref?.();
setTimeout(() => { try { taskTick(); } catch { /* same */ } }, 15000).unref?.();

// Recording: you use the account as usual; the page reports your own clicks, typed text and special keys (never a password or card box). Pauses of two
// seconds or more become Wait steps. Stopping adds the recorded steps to the end of the account's list.
async function recStart(id, pick) {
  const s = store.session(id); if (!s || s.status !== 'assigned') throw new Error('That account is not available.');
  if (recorder) throw new Error('Already recording.');
  if (taskRunning.has(id)) throw new Error('A timed action is running on that account.');
  if (!views.has(id)) { ensureView(s); layout(); }
  actions.selectSession(id);
  const wc = views.get(id).webContents;
  const rec = recorder = { id, wcId: wc.id, steps: [], last: 0, skipped: 0, wc, pick: !!pick };
  rec.arm = () => { if (recorder === rec && !wc.isDestroyed()) { try { wc.send('task:op', 0, 'record', { on: true, pick: rec.pick }); } catch { /* the page is going */ } } };
  wc.on('did-finish-load', rec.arm); push();
  await waitLoaded(wc, () => false, 30000); rec.arm();
}
async function recStop(save) {
  const rec = recorder; if (!rec) return null;
  try { if (!rec.wc.isDestroyed()) { rec.wc.removeListener('did-finish-load', rec.arm); await pageOp(rec.wc, 'record', { on: false }); } } catch { /* the page is gone: keep what we have */ }
  recorder = null;
  const steps = rec.steps.slice(); while (steps.length && steps[steps.length - 1].type === 'wait') steps.pop();
  const s = store.session(rec.id);
  // Nothing is saved here: the recorded steps go back into the open "Timed actions" draft, and only Save there sets them.
  push();
  if (s && win && !win.isDestroyed()) win.webContents.send('ctx', { action: 'tasks', id: rec.id, steps: save ? steps : [] });
  return { count: steps.length, saved: false };
}
ipcMain.on('task:recstep', (e, m) => {
  if (!recorder || e.sender.id !== recorder.wcId || !e.senderFrame || e.senderFrame !== e.sender.mainFrame || !m || typeof m !== 'object') return;
  if (m.skipped) { recorder.skipped++; push(); return; }
  const r = Tasks.normalizeStep(m.step); if (!r.ok) return;
  const step = r.step, t = Number.isFinite(m.t) ? m.t : Date.now(), steps = recorder.steps, prev = steps[steps.length - 1];
  const gap = recorder.last ? t - recorder.last : 0; recorder.last = t;
  if (step.type === 'type' && prev && prev.type === 'type' && !prev.loc && gap < 8000) { prev.text = (prev.text + step.text).slice(0, Tasks.MAX_TEXT); push(); return; }
  if (step.type !== 'type' && gap >= 2500 && steps.length) steps.push({ type: 'wait', seconds: Math.min(30, Math.max(1, Math.round(gap / 1000))) });   // (typing takes time itself, so no wait before it)
  if (steps.length < Tasks.MAX_STEPS) steps.push(step);
  push();
});

// --- Back and Forward through the accounts you selected: one trail per website tab (see trail.js).
const trails = new Trails((wsId, id) => { const x = store && store.session(id); return !!x && x.workspaceId === wsId; });
const trailState = () => trails.state(store && store.activeWorkspaceId);
function trailStep(dir) {
  const id = trails.step(store.activeWorkspaceId, dir);
  if (!id) return false;
  actions.selectSession(id, { fromTrail: true });
  if (allOpen) setSideTab('accounts');   // you stepped to an account: show the accounts
  return true;
}

const errCount = new Map();   // account id -> errors logged by its page since it loaded (v59)
function snapshot() {
  const cur = currentSession();
  const v = cur && views.get(cur.id);
  let nav = { url: '', loading: false, canBack: false, canForward: false, googleAuth: false };
  if (v && !v.webContents.isDestroyed()) {
    const wc = v.webContents, h = wc.navigationHistory;
    const live = wc.getURL();
    nav = { url: isHttp(live) ? live : (cur.lastUrl || ''), loading: wc.isLoading(), canBack: h.canGoBack(), canForward: h.canGoForward(),
      googleAuth: cur.status === 'pending' && sg.isGoogleAuthPage(live), blankLoading: blankLoading.has(cur.id), title: (wc.getTitle() || '').slice(0, 120), home: store.workspace(cur.workspaceId)?.startUrl || '', locked: wsLocked(store.workspace(cur.workspaceId)) };
    { const nf = isHttp(nav.url) ? store.noteForPage(cur.id, nav.url) : null; nav.noteHere = nf ? (nf.hidden ? 'hidden' : 'shown') : (isHttp(nav.url) ? 'none' : ''); }
  }
  if (nav) nav.errors = cur ? (errCount.get(cur.id) || 0) : 0;
  return {
    devOpen: !!dev || !!(v && !v.webContents.isDestroyed() && v.webContents.isDevToolsOpened()), loadAll: loadAllBusy, notesAllOpen: allOpen, allNotes: allOpen ? allNotesData() : null, trail: trailState(),
    activeWorkspaceId: store.activeWorkspaceId,
    workspaces: store.workspaces.map(w => ({ ...w, icon: icons.get(w.id)?.data || null })),
    sessions: store.data.sessions.map(s => ({ ...s, notes: undefined, taskPage: taskPageName(s), alarmState: Alarm.state(s.alarm, Date.now()), taskRun: taskStateOf(s.id), activity: s.status === 'assigned' ? (pageLimit.has(s.id) ? 'limited' : activity.state(s.id)) : undefined, loading: loadingNow.has(s.id), noteCount: (s.notes || []).length, notePreview: ((s.notes || [])[0] || {}).text ? String(s.notes[0].text).replace(/\s+/g, ' ').slice(0, 120) : '', open: views.has(s.id), title: titles.get(s.id) || '', error: errors.get(s.id) || '', login: s.status === 'assigned' ? (loginState.get(s.id) || 'unknown') : '', looksSignedIn: s.status === 'pending' && authSeen.has(s.id) })),
    recording: recordingState(),
    traffic: traffic.state(),
    historyCount: store.data.history.length, googleAccounts: store.data.googleAccounts, providers: providers.list(), nav, recovered: store.recovered,
    downloadDir: downloadDir(), downloadDirDefault: defaultDownloadDir(), helloSupported: process.platform === 'win32', helloOn: helloOn(), sidebarOpen: sidebarOpen(), sidebarMode: sidebarMode(), sidebarWidth: sidebarW(), downloadsOpen: panelOpen && panelTab === 'downloads', sidePanel: panelOpen ? panelTab : null, platform: process.platform,
    theme: store.data.ui.theme || 'system', homeUrl: store.data.ui.homeUrl || '', appearance: appearance(), ui: store.data.ui, appVersion: app.getVersion()
  };
}

function push() {
  if (pushQueued) return;
  pushQueued = true;
  setImmediate(() => {
    pushQueued = false;
    if (!win || win.isDestroyed()) return;
    const ws = store.workspace(store.activeWorkspaceId), cur = currentSession();
    win.setTitle(ws ? `${ws.label}${cur ? ' — ' + (cur.label || 'Unassigned session') : ''} · Session Browser` : 'Session Browser');
    const snap = snapshot();
    win.webContents.send('state', snap);
    if (panel && !panel.webContents.isDestroyed()) panel.webContents.send('state', snap);
    if (dev && !dev.rail.webContents.isDestroyed()) dev.rail.webContents.send('state', snap);
    placeRec(); sendRec();
  });
}

function errorPage(desc, host) {
  const html = `<!doctype html><meta charset=utf-8><title>Can’t load page</title><body style="font:16px system-ui;margin:12vh auto;max-width:480px;color:#333">
  <h2>Can’t reach ${esc(host || 'this site')}</h2><p>${esc(desc)}</p><p>Check your connection, then press reload.</p>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

// A session already tied to a Google account keeps using it, so only unbound sessions are offered the chooser.
// A session already tied to a saved session of THIS provider keeps using it, so only unbound sessions are offered the chooser.
const wantsChooser = (st, prov) => {
  if (!prov) return false;
  const bound = st.googleId && store.googleAccount(st.googleId);
  return !(bound && (bound.provider || 'google') === prov.id) && chooserAccounts(prov.id).length > 0;
};
const chooserPayload = (sid, prov) => ({ sid, provider: prov.id, label: prov.label });
const popups = new Map();   // sessionId -> BrowserWindow waiting (hidden) behind the account chooser

// Popups (Google sign-in, "Sign in with Google", OAuth) open as a modal window tied to the app window, sharing the
// opener's session so window.opener / postMessage / cookies work. Other new windows still become a website tab.
function isPopupLike(details) {
  return details.disposition === 'new-window' || sg.isGoogleAuthPage(details.url) || /\/(o\/oauth2|oauth2?|authorize)(\/|$|\?)/i.test(details.url);
}
function popupDecision(sessionId, details) {
  const { url } = details;
  if (url !== 'about:blank' && !isHttp(url)) return { action: 'deny' };
  if (!isPopupLike(details) && url !== 'about:blank') {
    const st0 = store.session(sessionId), ws0 = st0 && store.workspace(st0.workspaceId);
    if (ws0 && scope.sameSite(ws0.startUrl, url)) sameSiteWindow(sessionId, url);   // a page of this same website: ask where it should open
    else actions.addWorkspace('', url).catch(() => {});
    return { action: 'deny' };
  }
  const st = store.session(sessionId);
  const prov = providers.forAuthUrl(url);
  const chooser = !!st && !!prov && wantsChooser(st, prov) && currentSession()?.id === sessionId;
  return { action: 'allow', overrideBrowserWindowOptions: { parent: win, modal: true, show: !chooser, width: 520, height: 740,
    autoHideMenuBar: true, title: 'Sign in', minimizable: false, icon: winIcon() } };
}
// A page wants to open a new window onto the SAME website. Where should it go? The saved choice (Settings > General), or a balloon:
//   Open here  = this account's page goes to it (keeps you signed in as this account)
//   New tab    = a new website tab, as for any other site
function sameSiteWindow(sessionId, url) {
  const choice = store.data.ui.sameSiteOpen || 'ask', newTab = () => actions.addWorkspace('', url).catch(() => {});
  const here = () => { const v = views.get(sessionId); if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(url).catch(() => {}); else newTab(); };
  if (choice === 'here') return here();
  if (choice === 'tab') return newTab();
  const cur = currentSession(), shown = cur && cur.id === sessionId && !modalOpen && showToast({ kind: 'sitelink', id: require('crypto').randomUUID(), sid: sessionId, link: url, ttl: 15000,
    title: 'This page wants to open a new window', body: (() => { try { const u = new URL(url); return (u.host.replace(/^www\./, '') + u.pathname).slice(0, 140); } catch { return ''; } })(),
    buttons: [{ id: 'here', label: 'Open here', primary: true }, { id: 'tab', label: 'New tab' }, { id: 'dismiss', label: 'Cancel' }] });
  if (!shown) newTab();   // nobody to ask (another account is showing, or another balloon is waiting): the usual new tab
}
function adoptPopup(sessionId, child, details0) {
  child.setMenuBarVisibility(false);
  const wc = child.webContents;
  wc.on('context-menu', (_e, params) => showContextMenu(wc, params));
  pmSenders.add(wc.id); wc.once('destroyed', () => pmSenders.delete(wc.id));
  wc.setWindowOpenHandler(({ url }) => (isHttp(url) ? { action: 'allow', overrideBrowserWindowOptions: { parent: child, modal: true, width: 520, height: 740 } } : { action: 'deny' }));
  wc.on('will-navigate', (e, u) => { if (u !== 'about:blank' && !isHttp(u)) e.preventDefault(); });
  const prov = providers.forAuthUrl(details0 && details0.url || '');
  const needsChooser = !child.isVisible() && !!prov && wantsChooser(store.session(sessionId) || {}, prov);
  if (needsChooser) {
    popups.set(sessionId, child);
    if (win && !win.isDestroyed()) win.webContents.send('google-chooser', chooserPayload(sessionId, prov));
  }
  child.on('closed', () => {
    if (popups.get(sessionId) === child) popups.delete(sessionId);
    if (store.session(sessionId)) scheduleGoogleSync(sessionId, 800);   // pick up a sign-in the popup just completed
  });
}
function popupFor(sessionId) { const w = popups.get(sessionId); return w && !w.isDestroyed() ? w : null; }

function ensureView(s, { taskPage = false } = {}) {
  if (views.has(s.id)) return views.get(s.id);
  const part = partitionOf(s);
  hardenSession(part);
  watchCookies(s);
  const view = new WebContentsView({ webPreferences: { partition: part, preload: path.join(__dirname, 'sitepreload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const wc = view.webContents;
  pmSenders.add(wc.id); wc.once('destroyed', () => { pmSenders.delete(wc.id); pendingUser.delete(wc.id); });
  wc.setWindowOpenHandler(details => popupDecision(s.id, details));
  wc.on('did-finish-load', () => restorePage(s.id, wc));
  if (!taskPage) wc.on('dom-ready', () => { scripts().run(wc).catch(() => {}); });   // v72: the user's switched-on site scripts
  wc.on('devtools-opened', () => push()); wc.on('devtools-closed', () => push());   // the toolbar icon shows whether the console is open
  // Errors the page has logged since it loaded (the corner number on the developer console icon). Chromium logs failed requests and uncaught exceptions as errors.
  wc.on('did-start-navigation', d => { if (d && d.isMainFrame && !d.isSameDocument && errCount.get(s.id)) { errCount.delete(s.id); push(); } });
  wc.on('console-message', (e, ...rest) => {
    const lv = e && e.level !== undefined ? e.level : rest[0];
    if (lv !== 'error' && lv !== 3) return;
    errCount.set(s.id, Math.min(999, (errCount.get(s.id) || 0) + 1)); if (currentSession()?.id === s.id) push();
  });
  wc.on('did-create-window', (child, details) => adoptPopup(s.id, child, details));
  // A session stays on its website. Sign-in / OAuth trips are allowed (temporarily); a link to some other site opens as its own tab.
  wc.on('will-navigate', (e, url) => {
    if (!isHttp(url)) { e.preventDefault(); return; }
    if (e.isSameDocument || e.isMainFrame === false) return;
    const ws = store.workspace(s.workspaceId);
    if (ws && wsLocked(ws) && scope.decide(ws.startUrl, url, wc.getURL()) === 'newtab') {
      e.preventDefault();
      notify(`${hostOf(url).replace(/^www\./, '')} opened in its own tab. This account stays on ${hostOf(ws.startUrl).replace(/^www\./, '')}.`);
      actions.addWorkspace('', url).catch(() => {});
    }
  });
  const checkGoogleAuth = url => {
    const st = store.session(s.id), prov = providers.forAuthUrl(url);
    if (st && prov) {
      // Like Chrome's account chooser: offer every saved session of this provider when a session that is not yet tied to
      // one reaches its sign-in page. A session already bound to its own saved session is left alone.
      if (!googlePrompted.has(s.id) && currentSession()?.id === s.id && wantsChooser(st, prov)) {
        googlePrompted.add(s.id);
        if (win && !win.isDestroyed()) win.webContents.send('google-chooser', chooserPayload(s.id, prov));
      }
    } else if (isHttp(url) && !providers.forAuthUrl(url)) {
      googlePrompted.delete(s.id);
    }
  };
  wc.on('did-navigate', (_e, url) => {
    const p = persistedUrl(url), w = store.workspace(s.workspaceId);
    if (p) {
      // Only the site's own pages are remembered. Sign-in trips, popups' redirects and other sites are temporary and
      // never become this session's address, so its domain cannot drift.
      // A tab with no account yet follows you to another site (a redirect, or a link): its default becomes that site.
      if (w && !wsLocked(w) && /^https?:/i.test(w.startUrl || '') && !scope.sameSite(w.startUrl, url) && !scope.isTransient(url)) { try { setDefaultAddress(w, new URL(url).origin + '/'); } catch {} }
      if (w && scope.isLoginPage(w.startUrl, url) && w.loginUrl !== p) store.updateWorkspace(w.id, { loginUrl: p });   // where Log in takes you
      if (!scope.isAuthFlow(url)) store.touchHistory(s.id, p, '');   // every page you open is in the history, account or not
      if (w && scope.persistable(w.startUrl, url)) {
        store.updateSession(s.id, { lastUrl: p, lastUsedAt: Date.now() });
        // A blank tab takes its site from the first real page (never from a sign-in page).
        if (w.startUrl === 'about:blank') {
          w.startUrl = p;
          if (w.label === 'New Tab') w.label = hostOf(p).replace(/^www\./, '') || 'New Tab';
          store.setActive(store.activeWorkspaceId);   // persist
        }
      }
      errors.delete(s.id);
    }
    checkGoogleAuth(url);
    push();
  });
  wc.on('did-redirect-navigation', (_e, url, _isInPlace, isMainFrame) => {
    if (isMainFrame) checkGoogleAuth(url);
  });
  wc.on('did-navigate-in-page', push);
  wc.on('page-favicon-updated', (_e, favs) => { loadIcon(s.workspaceId, partitionOf(s), favs); });
  wc.on('page-title-updated', (_e, t) => {
    activity.noteTitle(s.id, isViewed(s.id));
    titles.set(s.id, t);
    const w = store.workspace(s.workspaceId);
    if (w && w.label === 'New Tab' && t && t.trim() && !scope.isTransient(wc.getURL())) w.label = t.trim().slice(0, 40);
    upgradePlaceholderName(s.id);
    { const u = persistedUrl(wc.getURL()); if (u && !scope.isAuthFlow(wc.getURL())) store.touchHistory(s.id, u, t); }
    push();
  });
  wc.on('did-start-loading', push);
  wc.on('did-stop-loading', () => { activity.noteLoaded(s.id); push(); establishBaseline(s.id); setTimeout(() => maybeAutoAssign(s.id), 1000); });
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return;
    errors.set(s.id, desc); log('load-failed', s.id);
    wc.loadURL(errorPage(desc, hostOf(url))).catch(() => {});
    push();
  });
  wc.on('render-process-gone', () => { errors.set(s.id, 'The page crashed. Press reload.'); log('renderer-gone', s.id); push(); });
  wc.on('context-menu', (_e, params) => showContextMenu(wc, params));
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12') { e.preventDefault(); toggleConsole(); return; }
    if (!(input.control || input.meta)) return;
    const k = input.key.toLowerCase();
    if (input.shift && k === 'i') { e.preventDefault(); toggleConsole(); return; }
    if (input.shift && k === 'l') { e.preventDefault(); forceSuggest(); return; }
    if (k === 'l') { e.preventDefault(); win.webContents.focus(); win.webContents.send('focus-address'); }
    else if (k === 't') { e.preventDefault(); win.webContents.focus(); win.webContents.send('new-website'); }
    else if (k === 'r') { e.preventDefault(); actions.reload(); }
    else if (k === 'f') { e.preventDefault(); showFind(); }
    else if (k === 'j') { e.preventDefault(); togglePanel(); }
    else if (k === 'k') { e.preventDefault(); win.webContents.focus(); win.webContents.send('open-search'); }
  });
  win.contentView.addChildView(view);
  view.setVisible(false);
  views.set(s.id, view);
  const ws = store.workspace(s.workspaceId);
  blankLoading.add(s.id);
  const clearBlank = () => { if (blankLoading.delete(s.id)) { layout(); push(); } };
  wc.once('did-navigate', clearBlank); wc.once('did-fail-load', clearBlank); wc.once('did-stop-loading', clearBlank);
  setTimeout(clearBlank, 20000);   // never hide a page for long
  // v51: "Open closed accounts" opens an account that has a timed action on the page that action was saved on (only on the website the account is on).
  let first = scope.resumeUrl(ws.startUrl, s.lastUrl);
  if (taskPage && s.task && s.task.url && isHttp(first) && Tasks.sameSite(first, s.task.url)) first = s.task.url;
  // v61: an account that opens (it was closed) starts on its first note that has a link, when that link is still on this website; otherwise where it left off.
  else if (s.status === 'assigned') { const n = (s.notes || []).find(x => x.link && x.hidden !== true && isHttp(x.link) && scope.sameSite(ws.startUrl, x.link)); if (n) first = n.link; }
  wc.loadURL(first).catch(clearBlank);
  return view;
}

// Tab icon: fetched once with no cookies, kept as a small data: URL in memory (the UI page may not load remote images).
async function loadIcon(wsId, part, favs) {
  const url = (favs || []).find(u => /^(https?:|data:image\/)/i.test(u));
  if (!url || icons.get(wsId)?.url === url) return;
  try {
    let data = null;
    if (url.startsWith('data:')) data = url.length < 60000 ? url : null;
    else {
      const r = await session.fromPartition(part).fetch(url, { credentials: 'omit' });
      const type = (r.headers.get('content-type') || '').split(';')[0].trim();
      const buf = Buffer.from(await r.arrayBuffer());
      if (r.ok && /^image\//.test(type) && buf.length && buf.length < 64 * 1024) data = `data:${type};base64,${buf.toString('base64')}`;
    }
    if (data && store.workspace(wsId)) { icons.set(wsId, { url, data }); push(); }
  } catch { /* a missing icon just shows the letter tile */ }
}

async function wipe(s) {
  const ses = session.fromPartition(partitionOf(s));
  await ses.clearStorageData();   // cookies, localStorage, IndexedDB, service workers, cache storage
  await ses.clearCache();
  await ses.clearAuthCache();
}

// --- Freeze idle accounts (Settings > Resources). A frozen page keeps everything it has (its scripts and timers simply stop), uses no processor time,
// and its memory is no longer touched, which lets Windows move it to the page file when it needs the room. Optionally the page is first told to run a
// garbage collection (HeapProfiler.collectGarbage), which gives back memory the page no longer needs and loses nothing. It thaws the moment the account
// is selected. Done through the debugging protocol of the page (Page.setWebLifecycleState). Never for the page in view, a page that is loading, playing
// sound or working, or one with a sign-in popup.
// TESTED IN ELECTRON (xvfb): HeapProfiler.collectGarbage is safe and returned a 350 MB page to 106 MB. Memory.forciblyPurgeJavaScriptMemory is NOT used: it
// simulates an out-of-memory intervention and the page stops running for good. Page.setWebLifecycleState is accepted but a page that is still
// shown (visible) is not frozen, so after asking, the page is pinged: if it answers, the freeze did not take effect, and the page is left running
// (and Resources says so) instead of claiming a freeze that did not happen.
const frozen = new Map();   // sessionId -> { at, before (bytes the page's process used when frozen), purged, ineffective }
function pageMem(wc) {
  try { const pid = wc.getOSProcessId(), m = app.getAppMetrics().find(x => x.pid === pid); return m ? ((m.memory && (m.memory.privateBytes || m.memory.workingSetSize)) || 0) * 1024 : 0; } catch { return 0; }
}
const pingWaits = new Map();
ipcMain.on('freeze:pong', (e, token) => { const w = pingWaits.get(token); if (w && w.id === e.sender.id) { pingWaits.delete(token); w.resolve(true); } });
function pageAnswers(wc, ms = 600) {   // true when the page's script answers a ping, so it is running
  return new Promise(resolve => {
    const token = require('crypto').randomUUID();
    const done = v => { clearTimeout(t); pingWaits.delete(token); resolve(v); };
    const t = setTimeout(() => done(false), ms);
    pingWaits.set(token, { id: wc.id, resolve: done });
    try { wc.send('freeze:ping', token); } catch { done(false); }
  });
}
async function freezeSession(id, purge) {
  const v = views.get(id); if (!v || v.webContents.isDestroyed() || frozen.has(id) || savingSite === id || traffic.recordingSession() === id) return false;
  const wc = v.webContents, dbg = wc.debugger, before = pageMem(wc);
  try {
    if (!dbg.isAttached()) dbg.attach('1.3');
    if (purge) { try { await dbg.sendCommand('HeapProfiler.collectGarbage'); } catch { /* optional */ } }
    try { await dbg.sendCommand('Page.enable'); } catch { /* optional */ }
    await dbg.sendCommand('Page.setWebLifecycleState', { state: 'frozen' });
    if (await pageAnswers(wc)) {   // still running: the freeze did not take effect
      try { await dbg.sendCommand('Page.setWebLifecycleState', { state: 'active' }); } catch {}
      try { if (dbg.isAttached()) dbg.detach(); } catch {}
      frozen.set(id, { at: Date.now(), before, purged: !!purge, ineffective: true });   // not asked again until the account is next viewed
      push(); return false;
    }
    frozen.set(id, { at: Date.now(), before, purged: !!purge, ineffective: false });
    push(); return true;
  } catch { try { if (dbg.isAttached()) dbg.detach(); } catch {} log('freeze-failed'); return false; }
}
function thawSession(id) {
  const f = frozen.get(id); if (!f) return;
  frozen.delete(id);
  const v = views.get(id); if (!v || v.webContents.isDestroyed() || f.ineffective) return;
  const dbg = v.webContents.debugger;
  Promise.resolve().then(async () => { try { if (dbg.isAttached()) await dbg.sendCommand('Page.setWebLifecycleState', { state: 'active' }); } catch { /* the page is already running */ } try { if (dbg.isAttached()) dbg.detach(); } catch {} });
}
let freezeBusy = false;
async function freezeTick() {
  const ui = store && store.data.ui; if (freezeBusy || !ui || !ui.freezeOn || !win || win.isDestroyed()) return;
  freezeBusy = true;
  try { for (const a of autofree.freezable(autoCandidates(), Date.now(), ui.freezeMinutes).slice(0, 3)) await freezeSession(a.id, ui.freezePurge !== false); } finally { freezeBusy = false; }
}
setInterval(() => { freezeTick().catch(() => {}); }, 15000).unref?.();

// --- Keep where you were (off by default; Settings > Resources). When an account's page is unloaded to free memory, its scroll position and the text typed
// into ordinary text boxes are kept in memory only, and put back after the page loads again. Only into a box that is still empty once the page has
// settled, never into a password or card-like box or a rich editor, and never after you have clicked, typed or scrolled in the page.
const savedPage = new Map();   // sessionId -> { url, scroll, fields }; never written to disk
const captureWaits = new Map();
ipcMain.on('state:captured', (e, token, data) => { const w = captureWaits.get(token); if (w && w.id === e.sender.id) { captureWaits.delete(token); w.resolve(data); } });
function capturePage(wc) {
  return new Promise(resolve => {
    const token = require('crypto').randomUUID();
    const done = v => { clearTimeout(t); captureWaits.delete(token); resolve(v); };
    const t = setTimeout(() => done(null), 800);
    captureWaits.set(token, { id: wc.id, resolve: done });
    try { wc.send('state:capture', token); } catch { done(null); }
  });
}
const docKey = u => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return ''; } };
async function keepWhereYouWere(id) {
  if (!store.data.ui.restoreOn) return;
  const v = views.get(id); if (!v || v.webContents.isDestroyed()) return;
  const wc = v.webContents; if (!isHttp(wc.getURL()) || frozen.has(id)) return;   // a frozen page cannot answer; it is left as it is
  const d = await capturePage(wc);
  if (d && (d.scroll > 0 || (d.fields && d.fields.length))) savedPage.set(id, { url: docKey(wc.getURL()), scroll: d.scroll | 0, fields: Array.isArray(d.fields) ? d.fields.slice(0, 40) : [] });
}
function restorePage(id, wc) {
  const sp = savedPage.get(id); if (!sp || wc.isDestroyed()) return;
  const url = wc.getURL(); if (!isHttp(url)) return;
  savedPage.delete(id);
  if (docKey(url) === sp.url) try { wc.send('state:restore', { scroll: sp.scroll, fields: sp.fields }); } catch { /* page gone */ }
}

function destroyView(id) {
  frozen.delete(id);
  blankLoading.delete(id);
  for (const k of [...suggested.keys()]) if (k.startsWith((views.get(id)?.webContents.id ?? -1) + '|')) suggested.delete(k);
  { const c = candidates.get(id); if (c) { clearTimeout(c.timer); clearTimeout(c.expire); candidates.delete(id); } }
  const v = views.get(id); if (!v) return;
  views.delete(id); titles.delete(id); errors.delete(id); baselines.delete(id); authSeen.delete(id); googlePrompted.delete(id); clearTimeout(assignRetry.get(id)?.timer); assignRetry.delete(id); pageAuth.delete(id); pageAuthFirst.delete(id); pageBusy.delete(id); pageLimit.delete(id); loadingNow.delete(id); activity.forget(id);
  try { win.contentView.removeChildView(v); } catch {}
  if (!v.webContents.isDestroyed()) v.webContents.close();
}

async function deleteSessionData(s) {
  await wipe(s);
  destroyView(s.id);
  const ses = session.fromPartition(partitionOf(s));
  await ses.flushStorageData();
  fs.rm(path.join(app.getPath('userData'), 'Partitions', s.partition), { recursive: true, force: true }, () => {});
}

const actions = {
  async addWorkspace(label, url, { fresh = false } = {}) {
    const raw = String(url || '').trim();
    const u = raw ? normalizeUrl(raw, { strict: true }) : 'about:blank';
    if (!u) throw new Error('Enter a website address such as mail.google.com');
    const defaultLabel = u === 'about:blank' ? 'New Tab' : hostOf(u).replace(/^www\./, '');
    const back = !fresh && u !== 'about:blank' && store.findClosed(u);   // "+" / Ctrl+T (fresh) always makes a new tab on the home page   // this site was closed with accounts: bring them back
    if (back) { store.reopenWorkspace(back.id); ensurePending(back.id); actions.selectWorkspace(back.id); notify(`${back.label} is back with its saved accounts.`); return back.id; }
    const ws = store.addWorkspace(label || defaultLabel, u);
    store.setActive(ws.id);
    await actions.newSession(ws.id);
    return ws.id;
  },
  async closeWorkspace(id) {
    const had = store.sessionsOf(id).filter(s => s.status === 'assigned').length;
    trails.drop(id);
    for (const s of store.closeWorkspace(id)) await deleteSessionData(s);
    for (const s of store.sessionsOf(id)) destroyView(s.id);   // accounts are kept, but their pages are closed
    if (had) notify('Website closed. Its accounts are saved and return when you add the site again.');
    const next = currentSession(); if (next) ensureView(next);
    layout(); push();
  },
  selectWorkspace(id) {
    if (!store.workspace(id)) return;
    store.setActive(id);
    const ws = store.workspace(id);
    let s = store.session(ws.lastSessionId) || store.sessionsOf(id)[0];
    if (s) { store.select(id, s.id); ensureView(s); }
    layout(); push();
  },
  async newSession(wsId) {
    const s = store.addSession(wsId);
    store.setActive(wsId); store.select(wsId, s.id);
    ensureView(s); layout(); push(); log('session-created', s.id);
    return s.id;
  },
  // The sidebar's single "Unassigned session" entry: show the website's waiting session (a signed-out page).
  // It is only created if there is none, so clicking it again never piles up extra sessions.
  async openUnassigned(wsId) {
    if (!store.workspace(wsId)) throw new Error('Website not found');
    const p = store.sessionsOf(wsId).find(x => x.status === 'pending') || store.addSession(wsId);
    actions.selectSession(p.id);
    return p.id;
  },
  selectSession(id, { fromTrail = false } = {}) {
    const s = store.session(id); if (!s) return;
    if (!fromTrail) trails.record(s.workspaceId, s.id);
    thawSession(id);
    store.setActive(s.workspaceId); store.select(s.workspaceId, id);
    store.updateSession(id, { lastUsedAt: Date.now() });
    viewedAt.set(id, Date.now()); saveViewed(id);
    const v = ensureView(s); layout(); push();
    if (!modalOpen) v.webContents.focus();
  },
  // v76: the avatar of an account: show it, on the tab's own starting address.
  homeSession(id) {
    const s = store.session(id); if (!s) return;
    actions.selectSession(id);
    const ws = store.workspace(s.workspaceId), v = views.get(id);
    if (ws && v && isHttp(ws.startUrl)) v.webContents.loadURL(ws.startUrl).catch(() => {});
  },
  assignSession(id, label, source = 'manual') {
    const s = store.session(id);
    if (!s || s.status !== 'pending') throw new Error('Only a pending session can be named');
    store.assign(id, label);
    store.updateSession(id, { nameSource: source, assignedAt: Date.now() });
    authSeen.delete(id); ensurePending(s.workspaceId); push(); log('session-assigned', id);
  },
  renameSession(id, label) {
    const s = store.session(id), l = String(label || '').trim().slice(0, 40);
    if (!s || s.status !== 'assigned') throw new Error('Only a named account can be renamed');
    if (!l) throw new Error('Enter a name for this account');
    store.updateSession(id, { label: l, nameSource: 'manual' }); push();
  },
  moveSession(id, dir) {
    if (store.moveSession(id, dir)) push();
  },
  moveSessionTo(id, toIndex) { if (store.moveSessionTo(id, toIndex)) push(); },
  // Log out: end the site's login for this account (its cookies and storage), keep the account listed as signed out.
  async logoutSession(id, { close = false } = {}) {
    const s = store.session(id); if (!s || s.status !== 'assigned') return;
    const wasCurrent = currentSession()?.id === id;
    noAuto.add(id);
    await clearSiteLogin(s);
    suppressForSession(id);
    loginState.set(id, 'out'); store.updateSession(id, { lastUrl: null, everSignedIn: true, loggedOut: true });
    if (close) {
      destroyView(id);
      if (wasCurrent) store.select(s.workspaceId, store.sessionsOf(s.workspaceId).find(x => x.id !== id && views.has(x.id))?.id || null);
      layout();
    } else { const v = views.get(id), ws = store.workspace(s.workspaceId); if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(ws.startUrl).catch(() => {}); }
    push(); notify(`Logged out of ${s.label}${close ? ' and closed it' : ''}.`); log('session-logout', id);
  },
  // Log in: restore the saved session if this account has one, otherwise open the site's own page to sign in.
  async loginSession(id) {
    const s = store.session(id); if (!s || s.status !== 'assigned') return;
    actions.selectSession(id); suppressForSession(id); noAuto.delete(id);   // logging in on purpose: auto sign-in may help again
    const g = s.googleId && store.googleAccount(s.googleId);
    if (g && g.signedIn) {
      try { await actions.useGoogle(id, g.id, { quiet: true }); }
      catch (e) {
        if (e.code !== 'EXPIRED') throw e;
        // The saved session has lapsed: sign in again in a window of its own, then carry on with this account automatically.
        relogin.set(g.id, id); openGoogleWindow(g);
        notify(`Sign in to ${providers.get(g.provider || 'google').label} in the window that opened. ${s.label} continues automatically.`);
        return;
      }
      afterRestore(id, g); return;
    }
    goToLogin(id);
  },
  moveWorkspace(id, toIndex) { if (store.moveWorkspace(id, toIndex)) push(); },
  async removeSession(id) {
    const s = store.session(id); if (!s) return;
    const wasCurrent = currentSession()?.id === id;
    savedPage.delete(id);
    await deleteSessionData(s);
    store.removeSession(id);
    const fresh = s.status === 'pending' ? ensurePending(s.workspaceId) : null;   // discarding it starts a fresh one
    if (wasCurrent && fresh) store.select(s.workspaceId, fresh.id);
    if (wasCurrent) { const n = currentSession(); if (n) ensureView(n); }
    layout(); push(); log('session-removed', id);
  },
  // Close = unload the page and free its memory. The account and its login are kept; click it to reopen.
  // A pending (unassigned) session has nothing worth keeping, so closing it discards it.
  async closeSession(id) {
    const s = store.session(id); if (!s) return;
    if (s.status === 'pending') return actions.removeSession(id);
    const wasCurrent = currentSession()?.id === id;
    try { await session.fromPartition(partitionOf(s)).cookies.flushStore(); } catch {}
    destroyView(id);
    if (wasCurrent) store.select(s.workspaceId, store.sessionsOf(s.workspaceId).find(x => x.id !== id && views.has(x.id))?.id || null);
    layout(); push(); log('session-closed', id);
    notify(`Closed ${s.label}. It stays signed in. Click it to reopen.`);
  },
  async clearSession(id) {
    const s = store.session(id); if (!s) return;
    await wipe(s);
    const ws = store.workspace(s.workspaceId);
    store.updateSession(id, { lastUrl: null });
    errors.delete(id); titles.delete(id);
    views.get(id)?.webContents.loadURL(ws.startUrl).catch(() => {});
    push(); log('session-cleared', id);
  },
  go(input) {
    const cur = currentSession(); if (!cur) return;
    const u = normalizeUrl(input, { searchUrl: searchTemplate() }); if (!u) throw new Error('That address is not supported. Use http or https.');
    const ws = store.workspace(cur.workspaceId);
    if (!wsLocked(ws)) {
      const back = store.findClosed(u);
      if (back && back.id !== ws.id) {   // a site that was closed with accounts: reopen it instead of starting over
        actions.closeWorkspace(ws.id).then(() => actions.addWorkspace('', u)).catch(() => {});
        return;
      }
    }
    if (!wsLocked(ws)) {   // no account yet: the address is free, and a different site becomes the tab's default
      if (!scope.sameSite(ws.startUrl, u) && !scope.isTransient(u) && persistedUrl(u)) setDefaultAddress(ws, u);
    } else if (scope.decideTyped(ws.startUrl, u) === 'newtab') {
      // Another site: give it its own tab. This account never changes domain.
      notify(`${hostOf(u).replace(/^www\./, '')} opened in its own tab. This account stays on ${hostOf(ws.startUrl).replace(/^www\./, '')}.`);
      actions.addWorkspace('', u).catch(() => {});
      return;
    }
    views.get(cur.id)?.webContents.loadURL(u).catch(() => {});
  },
  back() { const v = views.get(currentSession()?.id); if (v?.webContents.navigationHistory.canGoBack()) v.webContents.navigationHistory.goBack(); },
  forward() { const v = views.get(currentSession()?.id); if (v?.webContents.navigationHistory.canGoForward()) v.webContents.navigationHistory.goForward(); },
  reload() {
    const cur = currentSession(); const v = cur && views.get(cur.id); if (!v) return;
    errors.delete(cur.id);
    if (isHttp(v.webContents.getURL())) v.webContents.reload();
    else { const w = store.workspace(cur.workspaceId); v.webContents.loadURL(scope.resumeUrl(w.startUrl, cur.lastUrl)).catch(() => {}); }
  },
  external() {
    const cur = currentSession(); const v = cur && views.get(cur.id);
    const u = v && v.webContents.getURL();
    if (u && isHttp(u)) shell.openExternal(u);
  }
};

// Notices appear in the top-right box (it draws above the page). If a page is not showing, or the box is busy, they use the sidebar toast.
function notify(msg) {
  if (!win || win.isDestroyed()) return;
  const cur = currentSession(), visible = !!cur && views.has(cur.id) && !modalOpen;
  if (visible && showToast({ kind: 'info', id: require('crypto').randomUUID(), ttl: 6000, title: '', body: String(msg).slice(0, 300), buttons: [] })) return;
  win.webContents.send('notice', msg);
}
const siteHost = s => hostOf(store.workspace(s.workspaceId)?.startUrl || '');

// --- Automatic sign-in detection. Signals: login-like cookie NAMES (and a hash of the value, in memory,
// to notice a refreshed session id), plus navigation away from login-looking pages. Page content is never read.
async function establishBaseline(id) {
  const s = store.session(id);
  if (!s || s.status !== 'pending' || baselines.has(id)) return;
  baselines.set(id, null);
  const map = new Map(), host = siteHost(s), nowSec = Date.now() / 1000;
  let alreadyIn = false;
  for (const c of await session.fromPartition(partitionOf(s)).cookies.get({}))
    if (sg.isAuthLike(c) && sg.siteMatches(c.domain, host)) {
      map.set(c.name + '|' + c.domain, sg.hashValue(c.value));
      if (!c.expirationDate || c.expirationDate > nowSec) alreadyIn = true;
    }
  baselines.set(id, map);
  // A waiting session that was kept from an earlier run and already holds a live login (the person signed in, then closed the
  // app) is signed in NOW. A brand-new session starts empty, so there a login is only recognised when a cookie changes.
  if (alreadyIn && s.createdAt < APP_START) { authSeen.add(id); setTimeout(() => maybeAutoAssign(id), 1500); }
}
function watchCookies(s) {
  const part = partitionOf(s);
  if (sessionByPartition.has(part)) return;
  sessionByPartition.set(part, s.id);
  session.fromPartition(part).cookies.on('changed', (_e, c, _cause, removed) => {
    const id = sessionByPartition.get(part), cur = store.session(id);
    if (cur) scheduleLoginRefresh(id);
    if (removed || !cur) return;
    const cand = candidates.get(id);
    if (cand && !suppressGoogle.has(part) && sg.GOOGLE_AUTH_NAMES.test(c.name) && sg.domainMatches(c.domain, googleSuffixes)
        && scope.sameSite(cand.origin, 'https://accounts.google.com')) {
      clearTimeout(cand.timer); cand.timer = setTimeout(() => confirmLogin(id), 1500);   // Google just signed this session in
    }
    if (sg.GOOGLE_AUTH_NAMES.test(c.name) && sg.domainMatches(c.domain, googleSuffixes) && !suppressGoogle.has(part)) scheduleGoogleSync(id);
    if (cur.status !== 'pending') return;
    const base = baselines.get(id);
    if (!sg.isAuthLike(c) || !sg.siteMatches(c.domain, siteHost(cur))) return;
    if (!(base instanceof Map)) { setTimeout(() => maybeAutoAssign(id), 2500); return; }   // baseline not ready yet: the rescan will compare
    const key = c.name + '|' + c.domain, h = sg.hashValue(c.value);
    if (base.get(key) === h) return;
    base.set(key, h); authSeen.add(id);
    setTimeout(() => maybeAutoAssign(id), 1500);
  });
}
// Re-reads the cookies and compares them with the baseline. Catches a login whose cookie change was missed (it arrived before the
// baseline was ready, or the 'changed' event was coalesced), so detection never depends on one event being seen.
async function rescanPending(id) {
  const s = store.session(id), base = baselines.get(id);
  if (!s || s.status !== 'pending' || !(base instanceof Map)) return;
  const host = siteHost(s);
  for (const c of await session.fromPartition(partitionOf(s)).cookies.get({})) {
    if (!sg.isAuthLike(c) || !sg.siteMatches(c.domain, host) || (c.expirationDate && c.expirationDate < Date.now() / 1000)) continue;
    const key = c.name + '|' + c.domain, h = sg.hashValue(c.value);
    if (base.get(key) !== h) { base.set(key, h); authSeen.add(id); }
  }
}
const assignRetry = new Map();   // sessionId -> { timer, tries }
// Names a waiting session once a sign-in has been seen. If the page is still loading or is still on a sign-in-looking address
// (most sites set the cookie, THEN redirect), it tries again every 2.5 s for about 40 s instead of giving up after one look.
async function maybeAutoAssign(id) {
  const s = store.session(id);
  if (!s || s.status !== 'pending') { assignRetry.delete(id); return; }
  try { await rescanPending(id); } catch { /* try again below */ }
  if (!authSeen.has(id)) return;
  const v = views.get(id);
  if (!v || v.webContents.isDestroyed()) return;
  const wc = v.webContents;
  if (wc.isLoading() || !isHttp(wc.getURL()) || sg.isLoginLike(wc.getURL())) {
    const r = assignRetry.get(id) || { timer: null, tries: 0 };
    if (r.tries >= 16) { assignRetry.delete(id); return; }
    clearTimeout(r.timer); r.tries++; r.timer = setTimeout(() => maybeAutoAssign(id), 2500); r.timer.unref?.();
    assignRetry.set(id, r); return;
  }
  clearTimeout(assignRetry.get(id)?.timer); assignRetry.delete(id);
  const g = s.googleId && store.googleAccount(s.googleId);
  const email = (g && g.email) || sg.extractEmail(titles.get(id));
  const n = store.sessionsOf(s.workspaceId).filter(x => x.status === 'assigned').length + 1;
  const label = email || `Account ${n}`;
  actions.assignSession(id, label, g && g.email ? 'google' : email ? 'email' : 'placeholder');
  notify(email ? `Signed in as ${email}. Saved as an account.` : `Sign-in detected. Saved as “${label}”. Rename it any time.`);
}
function upgradePlaceholderName(id) {
  const s = store.session(id);
  if (!s || s.nameSource !== 'placeholder' || Date.now() - (s.assignedAt || 0) > 5 * 60 * 1000) return;
  const email = sg.extractEmail(titles.get(id)); if (!email) return;
  store.updateSession(id, { label: email.slice(0, 40), nameSource: 'email' });
  notify(`Account named ${email}.`); push();
}

// --- Google accounts. Every Google sign-in seen in any session is remembered here automatically, named by its email,
// so it can be picked again on later sign-in screens. Only Google/YouTube cookies are copied, never other site data.
const googleSes = g => { const part = 'persist:' + g.partition; hardenSession(part); return session.fromPartition(part); };
const googleName = () => `Google account ${store.data.googleAccounts.length + 1}`;
const suffixesOf = g => ((g && g.provider) || 'google') === 'google' ? googleSuffixes : providers.get(g.provider).suffixes;
async function replaceGoogleCookies(from, g) {
  const to = googleSes(g);
  await to.clearStorageData({ storages: ['cookies'] });
  await sg.copyCookies(from, to, suffixesOf(g));
  await to.cookies.flushStore();
}
async function removeGoogle(id) {
  const g = store.googleAccount(id); if (!g) return;
  googleWins.get(id)?.destroy(); googleWins.delete(id);
  await googleSes(g).clearStorageData();
  store.removeGoogle(id); push();
  fs.rm(path.join(app.getPath('userData'), 'Partitions', g.partition), { recursive: true, force: true }, () => {});
}
function scheduleGoogleSync(id, delay = 2500) {
  clearTimeout(googleTimers.get(id));
  googleTimers.set(id, setTimeout(() => { googleTimers.delete(id); syncGoogle(id).catch(() => {}); }, delay));
}
// A Google sign-in cookie appeared in this session: find out which account, remember it, and name the session after it.
async function syncGoogle(id, attempt = 0) {
  const s = store.session(id);
  if (!s || googleBusy.has(id)) return null;
  googleBusy.add(id);
  let retry = false;
  try {
    const ses = session.fromPartition(partitionOf(s));
    if (!(await sg.hasGoogleLogin(ses, googleSuffixes))) return null;
    const email = (await sg.fetchGoogleAccount(ses, googleInfoUrl))?.email || null;
    let g = email ? store.findGoogleByEmail(email) : null;
    if (!g && s.googleId) { const l = store.googleAccount(s.googleId); if (l && (!email || !l.email)) g = l; }
    if (!g && !email && attempt < 3) { retry = true; return null; }   // Google may not answer straight away
    if (!g) g = store.addGoogle(googleName(), email);
    await replaceGoogleCookies(ses, g);
    store.updateGoogle(g.id, { signedIn: true, ...(email ? { email, label: email } : {}) });
    store.updateSession(id, { googleId: g.id });
    nameFromGoogle(id, email);
    push(); log('google-saved', g.id);
    return g.id;
  } finally {
    googleBusy.delete(id);
    if (retry) setTimeout(() => syncGoogle(id, attempt + 1).catch(() => {}), 4000);
  }
}
function nameFromGoogle(id, email) {
  const s = store.session(id); if (!s || !email) return;
  const l = email.slice(0, 40);
  if (s.status === 'pending') { actions.assignSession(id, email, 'google'); notify(`Signed in as ${email}. Saved as an account.`); }
  else if ((s.nameSource === 'placeholder' || s.nameSource === 'google') && s.label !== l) {
    store.updateSession(id, { label: l, nameSource: 'google' }); notify(`Account named ${email}.`); push();
  }
}
function openGoogleWindow(g) {
  if (googleWins.has(g.id)) { googleWins.get(g.id).focus(); return; }
  const ses = googleSes(g), P = providers.get(g.provider || 'google'), isG = P.id === 'google', sfx = suffixesOf(g);
  const hasLogin = async () => providers.hasAuth(P, await ses.cookies.get({}), sfx);
  const w = new BrowserWindow({ parent: win, width: 520, height: 740, title: `Sign in to ${P.label}`, icon: winIcon(),
    webPreferences: { partition: 'persist:' + g.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  googleWins.set(g.id, w); w.setMenuBarVisibility(false);
  w.webContents.setWindowOpenHandler(({ url }) => (isHttp(url) ? { action: 'allow' } : { action: 'deny' }));
  w.webContents.on('will-navigate', (e, u) => { if (!isHttp(u)) e.preventDefault(); });
  let timer;
  const onCookie = (_e, c, _cause, removed) => {
    if (removed || !P.auth.test(c.name) || !sg.domainMatches(c.domain, sfx)) return;
    clearTimeout(timer); timer = setTimeout(() => { if (!w.isDestroyed()) w.close(); }, 3000);
  };
  ses.cookies.on('changed', onCookie);
  w.on('closed', async () => {
    ses.cookies.removeListener('changed', onCookie); googleWins.delete(g.id);
    try {
      const cur = store.googleAccount(g.id); if (!cur) return;
      if (!(await hasLogin())) {
        relogin.delete(g.id);
        if (!cur.signedIn && !cur.email && !cur.named) { await removeGoogle(g.id); notify(`${P.label} sign-in was not completed.`); }
        else { store.updateGoogle(g.id, { signedIn: false }); push(); notify(`${cur.label} is not signed in yet.`); }
        return;
      }
      const email = isG ? ((await sg.fetchGoogleAccount(ses, googleInfoUrl))?.email || null) : null;
      const dup = email && store.findGoogleByEmail(email, g.id);
      if (dup) {   // already known: refresh that entry instead of keeping two
        await replaceGoogleCookies(ses, dup); store.updateGoogle(dup.id, { signedIn: true });
        await removeGoogle(g.id); notify(`${email} refreshed.`); continueRelogin(g.id, dup.id); return;
      }
      store.updateGoogle(g.id, { signedIn: true, ...(email ? { email, label: email } : {}) });
      await ses.cookies.flushStore(); push();
      notify(`${P.label} session ${email || cur.label} saved.`); continueRelogin(g.id);
    } catch { /* window already closed; nothing more to do */ }
  });
  w.webContents.on('did-finish-load', () => {
    w.webContents.executeJavaScript(`(() => {
      const attach = () => {
        document.querySelectorAll('input[type="password"]').forEach(inp => {
          if (inp.dataset.sbEye) return;
          inp.dataset.sbEye = '1';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = 'Show';
          btn.style.cssText = 'position:absolute;right:10px;top:50%;transform:translateY(-50%);z-index:9999;background:transparent;border:0;color:#1a73e8;font:600 12px system-ui;cursor:pointer;padding:4px 6px;';
          const parent = inp.parentElement;
          if (parent && getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
          btn.onclick = e => {
            e.preventDefault(); e.stopPropagation();
            const show = inp.type === 'password';
            inp.type = show ? 'text' : 'password';
            btn.textContent = show ? 'Hide' : 'Show';
          };
          (parent || inp).appendChild(btn);
        });
      };
      attach();
      new MutationObserver(attach).observe(document.body, { childList: true, subtree: true });
    })()`).catch(() => {});
  });
  w.loadURL(P.loginUrl).catch(() => {});
}

// --- Log in / Log out helpers
const relogin = new Map();   // saved session id -> tab (session) id waiting for it to be signed in again
const suppressForSession = id => { const v = views.get(id); if (v) for (const k of [...suggested.keys()]) if (k.startsWith(v.webContents.id + '|')) suggested.delete(k); };
// Log out clears THIS SITE's login (cookies and storage of the site's own domains) and leaves everything else alone, so a
// Google/Apple/... login kept in the tab survives and "Log in" can finish with one click. On a site that belongs to a provider
// (mail.google.com, github.com) the site's cookies ARE the provider login, so all of them go.
async function clearSiteLogin(s) {
  const ses = session.fromPartition(partitionOf(s)), ws = store.workspace(s.workspaceId);
  const kinds = ['localstorage', 'indexdb', 'serviceworkers', 'cachestorage'];
  if (providers.forHost(hostOf(ws.startUrl))) { await ses.clearStorageData(); await ses.clearCache().catch(() => {}); await ses.clearAuthCache().catch(() => {}); return; }
  const key = scope.siteKey(ws.startUrl), origins = new Set();
  try { origins.add(new URL(ws.startUrl).origin); } catch {}
  for (const c of await ses.cookies.get({})) {
    const d = String(c.domain || '').replace(/^\./, '');
    if (!d || scope.siteKey('https://' + d) !== key) continue;
    origins.add('https://' + d);
    await ses.cookies.remove((c.secure ? 'https' : 'http') + '://' + d + (c.path || '/'), c.name).catch(() => {});
  }
  for (const origin of origins) await ses.clearStorageData({ origin, storages: kinds }).catch(() => {});
  await ses.clearAuthCache().catch(() => {});
}
// Take the tab to the site's own sign-in page (remembered from the last time it was seen), where saved logins are offered.
function goToLogin(id) {
  const s = store.session(id), v = views.get(id), ws = s && store.workspace(s.workspaceId);
  if (!v || v.webContents.isDestroyed() || !ws) return;
  v.webContents.loadURL(ws.loginUrl || ws.startUrl).catch(() => {});
  notify(`Sign in to ${hostOf(ws.startUrl).replace(/^www\./, '')} on the page. Saved logins are offered at the top right.`);
}
// A saved provider session was restored into the tab. On a provider's own site that is the whole login. Anywhere else the
// site still needs its own sign-in, so go to it and say what to press.
function afterRestore(id, g) {
  const s = store.session(id), ws = s && store.workspace(s.workspaceId); if (!ws) return;
  if (providers.forHost(hostOf(ws.startUrl))) return;
  const v = views.get(id); if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(ws.loginUrl || ws.startUrl).catch(() => {});
  notify(`${providers.get(g.provider || 'google').label} is ready. Press Continue with ${providers.get(g.provider || 'google').label} on ${hostOf(ws.startUrl).replace(/^www\./, '')}.`);
}
function continueRelogin(gid, useGid = gid) {
  const sid = relogin.get(gid); relogin.delete(gid);
  if (!sid || !store.session(sid)) return;
  actions.useGoogle(sid, useGid, { quiet: true }).then(() => afterRestore(sid, store.googleAccount(useGid))).catch(e => notify(e.message));
}
Object.assign(actions, {
  addGoogle(providerId = 'google') {
    const P = providers.get(String(providerId)); if (!P) throw new Error('Unknown sign-in provider');
    const n = store.data.googleAccounts.filter(x => (x.provider || 'google') === P.id).length + 1;
    const g = store.addGoogle(P.id === 'google' ? 'New Google account' : `${P.label} session ${n}`, null, P.id);
    if (P.id !== 'google') store.updateGoogle(g.id, { named: true });   // keep it even if the sign-in window is closed early
    push(); openGoogleWindow(g); return g.id;
  },
  renameIdentity(id, label) { const l = String(label || '').trim().slice(0, 80); if (!l) throw new Error('Enter a name'); store.updateGoogle(id, { label: l, named: true }); push(); },
  signInGoogle(id) { const g = store.googleAccount(id); if (g) openGoogleWindow(g); },
  async useGoogle(sessionId, gid, opts = {}) {
    const s = store.session(sessionId), g = store.googleAccount(gid);
    if (!s || !g) throw new Error('Not found');
    // Same Google account already has a session on this website (open OR closed): switch to it / reopen it.
    const dup = store.sessionsOf(s.workspaceId).find(x => x.id !== s.id && x.status === 'assigned' && x.googleId === g.id);
    if (s.status === 'assigned' && s.googleId !== g.id) {
      if (dup) { actions.selectSession(dup.id); notify(`${g.label} is already open here. Switched to it.`); return; }
      // A session holds one Google login, so another account gets a session of its own.
      return actions.useGoogle(await actions.openUnassigned(s.workspaceId), gid, opts);
    }
    if (s.status === 'pending' && dup) {
      actions.selectSession(dup.id); await actions.removeSession(s.id);   // switch first so no throwaway page loads
      notify(`${g.label} is already open here. Switched to it.`); return;
    }
    const part = partitionOf(s), ses = session.fromPartition(part);
    suppressGoogle.add(part);   // our own copy must not be mistaken for a new sign-in
    let n;
    try { n = await sg.copyCookies(googleSes(g), ses, suffixesOf(g)); }
    finally { setTimeout(() => suppressGoogle.delete(part), 4000); }
    if (!n) { store.updateGoogle(g.id, { signedIn: false }); push(); const e = new Error(`That ${providers.get(g.provider || 'google').label} login has expired. Press Sign in on it under Saved sessions to refresh it.`); e.code = 'EXPIRED'; throw e; }
    // Verify the session really is that account before assigning it. A mismatch means the saved login is stale.
    const who = (g.provider || 'google') === 'google' ? ((await sg.fetchGoogleAccount(ses, googleInfoUrl))?.email || null) : null;   // only Google offers an account lookup
    if (who && g.email && who !== g.email) {
      for (const c of await ses.cookies.get({})) if (sg.domainMatches(c.domain, suffixesOf(g))) await ses.cookies.remove((c.secure ? 'https' : 'http') + '://' + String(c.domain).replace(/^\./, '') + (c.path || '/'), c.name).catch(() => {});   // only the provider's cookies, never the site's own login
      throw new Error(`Google returned ${who} instead of ${g.email}. Press Sign in on that account to refresh it.`);
    }
    store.updateSession(sessionId, { googleId: g.id });
    // The account was chosen on purpose, so the identity is known: name the session now instead of guessing from cookies.
    if (s.status === 'pending') actions.assignSession(sessionId, g.email || g.label, g.email ? 'google' : 'placeholder');
    // Leave Google's sign-in page (it would just sit on "Sign in or create an account"): continue to the website.
    const v = views.get(sessionId), ws = store.workspace(s.workspaceId), waiting = popupFor(sessionId);
    if (waiting) {   // a sign-in popup is waiting for this answer: let it continue now that the login is in place, so the site's own login completes
      waiting.webContents.reload(); waiting.show(); waiting.focus();
    } else if (v && !v.webContents.isDestroyed()) {
      const cur = v.webContents.getURL(), onGoogle = isHttp(cur) && providers.forAuthUrl(cur)?.id === (g.provider || 'google');
      const siteIsGoogle = sg.domainMatches(hostOf(ws.startUrl), suffixesOf(g));
      if (onGoogle && siteIsGoogle) v.webContents.loadURL(ws.startUrl).catch(() => {});
      else if (isHttp(cur)) v.webContents.reload();
      else v.webContents.loadURL(scope.resumeUrl(ws.startUrl, s.lastUrl)).catch(() => {});
    }
    if (!opts.quiet) notify(`Signed in as ${g.label}.`);
  },
  // Several accounts at once from "Choose an account": the first goes into this session if it is the waiting one,
  // every other gets a session of its own. Accounts already open on this website are skipped.
  async useGoogleMany(sessionId, gids) {
    const s = store.session(sessionId); if (!s) throw new Error('Not found');
    const taken = new Map(store.sessionsOf(s.workspaceId).filter(x => x.status === 'assigned' && x.googleId).map(x => [x.googleId, x.id]));
    const ids = [...new Set(gids || [])].filter(id => store.googleAccount(id));
    const todo = ids.filter(id => !taken.has(id));
    const already = ids.filter(id => taken.has(id));   // open or Closed: just switch to / reopen it
    if (already.length && !todo.length) { actions.selectSession(taken.get(already[0])); if (s.status === 'pending') await actions.removeSession(s.id).catch(() => {}); notify(`${store.googleAccount(already[0]).label} is already on this website. Switched to it.`); popupFor(sessionId)?.close(); return []; }
    if (!todo.length) return [];
    const made = []; let failed = 0;
    for (const gid of todo) {
      const target = (s.status === 'pending' && !made.length) ? s.id : await actions.openUnassigned(s.workspaceId);
      try { await actions.useGoogle(target, gid); made.push(target); } catch (e) { failed++; notify(e.message); }
    }
    if (made.length) actions.selectSession(made[0]);
    if (!made.includes(sessionId)) popupFor(sessionId)?.close();
    if (failed) notify(`${failed} account${failed > 1 ? 's' : ''} could not be signed in. Press Refresh on it under Saved sessions.`);
    return made;
  },
  removeGoogle
});


// --- Password manager. Logins are encrypted by the OS (see vault.js). A login is only ever typed into the page it was
// saved for (exact origin), when the user picks it from the key button. Passwords are never sent to the app's UI page.
let warnedNoVault = false;
function currentPage() {
  const cur = currentSession(), v = cur && views.get(cur.id);
  if (!v || v.webContents.isDestroyed()) return null;
  return { wc: v.webContents, origin: eligibleOrigin(v.webContents.getURL()) };
}
// Two-step sign-ins (Google, Microsoft, ...) ask for the username on one page and the password on the next. The username
// seen on the first step is remembered briefly, in memory, so the password page can be saved with it automatically.
ipcMain.on('pm:username', (e, p) => {
  try {
    if (!vault || !pmSenders.has(e.sender.id) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
    const username = p && typeof p.username === 'string' ? p.username.trim().slice(0, 320) : '';
    if (username) pendingUser.set(e.sender.id, { host: hostOf(e.senderFrame.url || e.sender.getURL()), username, at: Date.now() });
  } catch { /* ignore */ }
});
ipcMain.on('pm:captured', (e, p) => {
  try {
    if (!vault || !pmSenders.has(e.sender.id) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
    const origin = eligibleOrigin(e.senderFrame.url || e.sender.getURL());
    if (!origin || !p || typeof p.password !== 'string' || !p.password || p.password.length > 1024) return;
    let username = String(p.username || '').trim().slice(0, 320);
    if (!username) {   // not on this page: use the one given on the previous sign-in step
      const prev = pendingUser.get(e.sender.id);
      if (prev && Date.now() - prev.at < 15 * 60 * 1000 && prev.host === hostOf(e.senderFrame.url || e.sender.getURL())) username = prev.username;
    }
    pendingUser.delete(e.sender.id);
    // Even when the password will not be saved (a "Never" site, or no secure storage), the submitted login is still a sign-in signal
    // for detection, so the candidate is kept. confirmLogin() decides whether anything is offered for saving.
    if (!vault.isNever(origin) && !vault.available && !warnedNoVault) { warnedNoVault = true; notify('Passwords cannot be saved: secure storage is not available on this computer.'); }
    const sid = sessionIdOfSender(e.sender); if (!sid) return;
    // Do NOT offer yet: the password may be wrong. It is offered only once the sign-in is confirmed (confirmLogin).
    const old = candidates.get(sid); if (old) { clearTimeout(old.timer); clearTimeout(old.expire); }
    const c = { origin, username, password: p.password, timer: null, expire: null };
    c.expire = setTimeout(() => { if (candidates.get(sid) === c) candidates.delete(sid); }, 10 * 60 * 1000); c.expire.unref?.();
    candidates.set(sid, c);
  } catch { /* never let a page's report crash the app */ }
});
function sessionIdOfSender(wc) {   // the session a page (or its sign-in popup) belongs to
  for (const [id, v] of views) if (!v.webContents.isDestroyed() && v.webContents.session === wc.session) return id;
  return null;
}
// The page says it is busy (a reply streaming in, a Stop button showing): counted as Working. Cleared when the page loads something new.
const pageBusy = new Set(), pageLimit = new Set(), loadingNow = new Set();
ipcMain.on('page:busy', (e, busy, limited) => {
  try {
    if (!pmSenders.has(e.sender.id) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
    const sid = sessionIdOfSender(e.sender); if (!sid) return;
    if (busy) pageBusy.add(sid); else pageBusy.delete(sid);
    if (!!limited !== pageLimit.has(sid)) { if (limited) pageLimit.add(sid); else pageLimit.delete(sid); push(); }   // "out of messages / credits" shown by the page
  } catch { /* ignore */ }
});
// A login page that stops asking for a password (and is not another sign-in step) means the sign-in worked.
ipcMain.on('pm:page', (e, p) => {
  try {
    if (!vault || !pmSenders.has(e.sender.id) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
    const sid = sessionIdOfSender(e.sender);
    if (p) lastPage.set(e.sender.id, { hasPassword: !!p.hasPassword, hasUser: !!p.hasUser });
    // Two-step sign-in: the person chose a login on the username step, so its password goes in on the next step of the same site.
    const cont = continuing.get(e.sender.id);
    if (cont && p && p.hasPassword && !helloLocked() && Date.now() - cont.at < 2 * 60 * 1000) {
      continuing.delete(e.sender.id);
      const sec = vault && vault.secret(cont.id);
      if (sec && eligibleOrigin(e.sender.getURL()) === sec.origin) { e.sender.send('pm:fill', { username: '', password: sec.password }); return; }
    }
    if (sid && p && (p.hasPassword || p.hasUser)) maybeSuggest(e.sender, sid, p);
    if (sid && p) {
      const s0 = store.session(sid), w0 = s0 && store.workspace(s0.workspaceId), u0 = e.sender.getURL();
      if (w0 && scope.sameSite(w0.startUrl, u0)) {
        if (typeof p.storageAuth === 'boolean' && s0.status === 'pending' && !scope.isTransient(u0)) {
          // A waiting session whose page keeps a token in its storage: signed in already (restored session), or just signed in (the token appeared).
          const first = pageAuthFirst.get(sid); if (first === undefined) pageAuthFirst.set(sid, p.storageAuth);
          if (p.storageAuth && (first === false || (first === undefined && s0.createdAt < APP_START))) { authSeen.add(sid); setTimeout(() => maybeAutoAssign(sid), 1500); }
        }
        if (typeof p.storageAuth === 'boolean' && s0.status === 'assigned' && !scope.isTransient(u0) && pageAuth.get(sid) !== p.storageAuth) {
          pageAuth.set(sid, p.storageAuth);
          if (p.storageAuth && s0.authBy !== 'page') store.updateSession(sid, { authBy: 'page' });   // remembered, so the panel is right at the next start
          scheduleLoginRefresh(sid, 200);
        }
        if (p.hasPassword && scope.isTransient(u0)) { if (!formOut.has(sid)) { formOut.add(sid); scheduleLoginRefresh(sid, 200); } }
        else if (p.hasPassword === false && !scope.isTransient(u0) && formOut.delete(sid)) scheduleLoginRefresh(sid, 200);
      }
    }
    const c = sid && candidates.get(sid); if (!c) return;
    clearTimeout(c.timer);
    const url = e.sender.getURL();
    if (p && p.hasPassword === false && isHttp(url) && !scope.isTransient(url)) c.timer = setTimeout(() => confirmLogin(sid), 1500);
  } catch { /* ignore */ }
});
const warnedNoUser = new Set();
async function confirmLogin(sid) {
  const c = candidates.get(sid); if (!c) return;
  candidates.delete(sid); clearTimeout(c.timer); clearTimeout(c.expire);
  formOut.delete(sid); store.updateSession(sid, { everSignedIn: true, loggedOut: false, ...(store.session(sid)?.authBy ? {} : { authBy: 'form' }) }); loginState.set(sid, 'in'); push();   // a confirmed sign-in
  // A waiting session that just completed a sign-in form is an account, even on a site whose login cookies we cannot recognise
  // (a static site, or one that keeps its login in localStorage).
  { const w = store.session(sid);
    if (w && w.status === 'pending') {
      const em = sg.extractEmail(c.username) || sg.extractEmail(titles.get(sid)) || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(c.username || '').trim()) ? String(c.username).trim().toLowerCase() : null);
      const label = em || String(c.username || '').trim().slice(0, 40) || `Account ${store.sessionsOf(w.workspaceId).filter(x => x.status === 'assigned').length + 1}`;
      actions.assignSession(sid, label, em ? 'email' : 'placeholder');
      notify(`Sign-in detected. Saved as “${label}”. Rename it any time.`);
    } }
  try {
    const s = store.session(sid); if (!s || !vault.available || vault.isNever(c.origin)) return;
    let username = c.username;
    if (scope.sameSite(c.origin, 'https://accounts.google.com')) {   // Google's password page never shows who: ask Google
      const email = (await sg.fetchGoogleAccount(session.fromPartition(partitionOf(s)), googleInfoUrl))?.email;
      if (email) username = email;
    }
    username = String(username || '').trim();
    if (!username) {   // never save a login we cannot tell apart from another account's
      if (!warnedNoUser.has(c.origin)) { warnedNoUser.add(c.origin); notify(`Signed in, but the username for ${hostOf(c.origin)} could not be read, so the password was not saved.`); }
      return;
    }
    const state = vault.compare(c.origin, username, c.password);
    if (state === 'same') return;
    const id = require('crypto').randomUUID();
    if (offers.size > 4) offers.delete(offers.keys().next().value);
    offers.set(id, { origin: c.origin, username, password: c.password });
    showToast({ kind: 'offer', id, ttl: 120000, title: state === 'changed' ? 'Update saved password?' : 'Save password?',
      body: `${username} on ${hostOf(c.origin).replace(/^www\./, '')}`,
      buttons: [{ id: 'save', label: state === 'changed' ? 'Update' : 'Save', primary: true }, { id: 'dismiss', label: 'Not now' }, { id: 'never', label: 'Never' }] });
  } catch { /* ignore */ }
}

// --- Is each account signed in? Judged from login cookies (names only), refreshed when cookies change.
const loginTimers = new Map();
const formOut = new Set();   // sessions whose open page is showing the site's own sign-in form
async function refreshLogin(id) {
  const s = store.session(id);
  if (!s || s.status !== 'assigned') { loginState.delete(id); return; }
  try {
    const cookies = await session.fromPartition(partitionOf(s)).cookies.get({});
    const prov = providers.forHost(siteHost(s));
    const inn = prov ? providers.hasAuth(prov, cookies, prov.id === 'google' ? googleSuffixes : prov.suffixes) : sg.hasLoginCookies(cookies, siteHost(s), googleSuffixes);
    // 'Signed out' only on evidence: a login was seen before and is now gone, the user logged out, or the page showed a sign-in
    // form. Having no recognised login cookie is NOT evidence (many sites use cookies we cannot recognise), so it stays 'unknown'.
    // Sites that keep the login outside cookies: the page's own storage (checked while the page is loaded, remembered for the next
    // start) or a sign-in the person completed in a form here. Neither can be seen in cookies, so they are trusted until the page
    // shows a sign-in form, the person logs out, or the page's storage no longer holds a token.
    const pg = pageAuth.get(id);
    let viaPage = false;
    if (!inn && !s.loggedOut && !formOut.has(id)) {
      if (pg === true) viaPage = true;
      else if (pg === undefined && (s.authBy === 'page' || s.authBy === 'form')) viaPage = true;
      else if (pg === false && s.authBy === 'form') viaPage = true;
    }
    if ((inn || viaPage) && (!s.everSignedIn || s.loggedOut)) store.updateSession(id, { everSignedIn: true, loggedOut: false });
    const next = (inn || viaPage) ? 'in' : (s.everSignedIn || s.loggedOut || formOut.has(id)) ? 'out' : 'unknown';
    const prevState = loginState.get(id);
    if (prevState === 'in' && next === 'out') noAuto.add(id);          // the site ended the login (its own Log out, or expiry)
    if (next === 'in') noAuto.delete(id);
    if (prevState !== next) { loginState.set(id, next); push(); }
  } catch { /* leave as is */ }
}
function scheduleLoginRefresh(id, delay = 800) {
  clearTimeout(loginTimers.get(id));
  loginTimers.set(id, setTimeout(() => { loginTimers.delete(id); refreshLogin(id); }, delay));
}
function refreshAllLogins() { for (const s of store.data.sessions) if (s.status === 'assigned' && !(store.workspace(s.workspaceId) || {}).closed) scheduleLoginRefresh(s.id, 200); }

// --- Windows Hello gate. When on, the saved logins can be listed, filled, auto-used or changed only after Windows has verified the user,
// and the vault locks again after the chosen time. Saving a new login never needs it (that only adds). It is a gate inside this app:
// the file itself stays protected by Windows account encryption (see SECURITY.md for what each protects against).
let unlockedUntil = 0, helloBusy = null;
const helloOn = () => !!store.data.ui.requireHello && process.platform === 'win32';
const helloLocked = () => helloOn() && Date.now() >= unlockedUntil;
async function requireUnlock(reason = 'Unlock your saved passwords') {
  if (!helloLocked()) return true;
  if (!helloBusy) helloBusy = hello.verify(reason).finally(() => { helloBusy = null; });
  const r = await helloBusy;
  if (r.ok) { unlockedUntil = Date.now() + (store.data.ui.helloMinutes || 5) * 60000; push(); return true; }
  notify(hello.describe(r.status)); return false;
}
async function fillLogin(id) {
  if (!(await requireUnlock())) return;
  const sec = vault.secret(id), page = currentPage();
  if (!sec || !page) return;
  if (page.origin !== sec.origin) { notify('That login is saved for a different website.'); return; }   // re-checked at fill time
  page.wc.send('pm:fill', { username: sec.username, password: sec.password });
  log('password-filled');
}
// --- Right-click menu for pages (and text fields in the app itself). What it shows depends on what was clicked: see contextmenu.js.
// Synonyms and definitions come from the dictionary chosen in Settings (see ui/lookup.js): Datamuse, Free Dictionary API, Wiktionary, or the built-in
// offline one. Asked for only when a single word is selected or flagged as misspelled, and only that word is sent (no page address, no account);
// the offline one sends nothing. Turn word lookup off in Settings. Synonyms are fetched before the menu opens (answers remembered per source, and a
// slow answer is skipped so the menu never waits long). A definition is fetched only when "Define" is clicked, and shown in a small popup.
const synCache = new Map();
let offlineSyn, offlineDef;   // loaded on first use: undefined = not tried, null = missing
function offlineSynonyms() {
  if (offlineSyn === undefined) { try { offlineSyn = require('synonyms/dictionary.js'); } catch { offlineSyn = null; } }
  return offlineSyn;
}
function offlineDefinitionsMap() {   // src/data/definitions.json.gz, built by tools/build-dictionary.js from WordNet
  if (offlineDef === undefined) { try { offlineDef = JSON.parse(require('zlib').gunzipSync(fs.readFileSync(path.join(__dirname, 'data', 'definitions.json.gz')))); } catch { offlineDef = null; } }
  return offlineDef;
}
const dictSource = () => { const id = store && store.data.ui.dictionarySource; return Lookup.valid(id) ? id : Lookup.DEFAULT_ID; };
async function fetchJson(url, ms) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try { const r = await net.fetch(url, { signal: ctl.signal }); return r.ok ? await r.json() : null; } finally { clearTimeout(timer); }   // a word the source does not know is a 404: null
}
async function lookupSynonyms(word, source = dictSource()) {
  const k = source + '|' + word.toLowerCase();
  if (synCache.has(k)) return synCache.get(k);
  let list = [];
  if (source === 'offline') list = Lookup.fromOffline(offlineSynonyms(), word);
  else {
    const url = Lookup.requestUrl(source, word); if (!url) return [];
    try { const data = await fetchJson(url, source === 'wiktionary' ? 1500 : 800); list = data ? Lookup.parse(source, data, word) : []; } catch { return []; }
  }
  if (synCache.size > 300) synCache.delete(synCache.keys().next().value);
  synCache.set(k, list); return list;
}
// -> { word, defs } or null when the source has nothing. Throws when the source cannot be reached.
async function lookupDefinition(word, source = dictSource()) {
  if (source === 'offline') return Lookup.offlineDefinitions(offlineDefinitionsMap(), word);
  const data = await fetchJson(Lookup.definitionUrl(source, word), 5000);
  const defs = data ? Lookup.parseDefinitions(source, data, word) : [];
  return defs.length ? { word: String(word).toLowerCase(), defs } : null;
}
let defineSeq = 0;
async function defineWord(word) {
  const source = dictSource(), name = Lookup.byId(source).name, mine = ++defineSeq;
  if (source !== 'offline') notify(`Looking up “${word}” in ${name}…`);
  let r; try { r = await lookupDefinition(word, source); } catch { if (mine === defineSeq) notify(`Could not reach ${name}. Check the connection, or choose the built-in offline dictionary in Settings, General.`); return; }
  if (mine !== defineSeq) return;                                  // a newer Define was clicked meanwhile
  if (!r) { notify(`No definition for “${word}” in ${name}.`); return; }
  const text = Lookup.formatDefinitions(r.defs);
  const shown = !r.word || r.word === String(word).toLowerCase() ? word : `${word} (${r.word})`;
  if (!showToast({ kind: 'define', id: require('crypto').randomUUID(), ttl: 90000, title: shown, body: text + `\n\n— ${name}`, pre: true, copy: `${shown}\n${text}`,
    buttons: [{ id: 'copy', label: 'Copy' }, { id: 'dismiss', label: 'Close' }] })) notify(`${shown}: ${r.defs[0].text}`);
}
// Is this word spelled correctly? Asks the page's own spell checker (Chromium's, which includes the words the user added). true / false, or
// null when it cannot be told (no answer in time), in which case Define is still offered.
const spellWaits = new Map();
// Spelling suggestions on hover (sitepreload.js): the page asks whether the setting is on, and can ask for a word to be added to the dictionary.
// Only a page of an account (main frame) is answered; the word is cleaned the same way as the right-click menu's.
const hoverSpellOk = e => pmSenders.has(e.sender.id) && !!e.senderFrame && e.senderFrame === e.sender.mainFrame;
ipcMain.handle('spell:hover-on', e => hoverSpellOk(e) && !!store && store.data.ui.hoverSpell !== false);
ipcMain.on('spell:add', (e, w) => {
  if (!hoverSpellOk(e) || typeof w !== 'string') return;
  try { addWord(w.slice(0, 60)); notify(`“${w.slice(0, 40)}” added to the dictionary for every account. See it in Settings, General.`); } catch (err) { notify(err.message); }
});
// Double-click a misspelled word to correct it with the first suggestion (sitepreload.js asks whether this is on), and the log of corrections (v48).
ipcMain.handle('spell:dbl-on', e => hoverSpellOk(e) && !!store && store.data.ui.dblSpell !== false);
function logSpell(wc, from, to, how) {
  try {
    let account = ''; try { const sid = sessionIdOfSender(wc); const ss = sid && store.session(sid); account = ss ? (ss.label || '') : ''; } catch { /* unknown account */ }
    return store.logSpell({ at: Date.now(), from: String(from || ''), to: String(to || ''), how, account });
  } catch { return null; }
}
ipcMain.on('spell:fixed', (e, from, to, how) => {
  if (!hoverSpellOk(e) || typeof from !== 'string' || typeof to !== 'string' || !['hover', 'double-click'].includes(how)) return;
  const x = logSpell(e.sender, from, to, how);
  if (x && how === 'double-click') notify(`Corrected “${x.from}” to “${x.to}”. Press Ctrl+Z to undo.`);
});
const csvCell = v => { let t = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
function spellCsv(list) {
  const pad = n => String(n).padStart(2, '0'), HOW = { menu: 'Right-click menu', hover: 'Hover list', 'double-click': 'Double-click' };
  return '\ufeffDate,Time,Misspelt,Changed to,How,Account\r\n' + list.map(e => { const d = new Date(e.at); return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, e.from, e.to, HOW[e.how] || e.how, e.account].map(csvCell).join(','); }).join('\r\n') + '\r\n';
}
ipcMain.on('spell:reply', (e, token, bad) => { const w = spellWaits.get(token); if (w && w.id === e.sender.id) { spellWaits.delete(token); w.resolve(typeof bad === 'boolean' ? !bad : null); } });
function wordSpelledRight(wc, word) {
  return new Promise(resolve => {
    const token = require('crypto').randomUUID();
    const done = v => { clearTimeout(t); spellWaits.delete(token); resolve(v); };
    const t = setTimeout(() => done(null), 800);
    spellWaits.set(token, { id: wc.id, resolve: done });
    try { wc.send('spell:ask', token, word); } catch { done(null); }
  });
}
function showContextMenu(wc, params, opts = {}) {
  const raw = String(params.misspelledWord || params.selectionText || '').trim();
  const wordy = opts.page !== false && /^[A-Za-z][A-Za-z'’-]{1,29}$/.test(raw);
  if (!wordy) return showContextMenuNow(wc, params, opts);
  const wantSyn = !!store && store.data.ui.synonymLookup !== false;      // turning synonyms off must not take Define away
  // Define only for a word that is spelled correctly: a flagged word gets Spelling (and Synonyms), never Define.
  const right = params.misspelledWord ? Promise.resolve(false) : wordSpelledRight(wc, raw);
  Promise.all([wantSyn ? lookupSynonyms(raw).catch(() => []) : Promise.resolve([]), right]).then(([synonyms, ok]) => {
    // Define is hidden only when the page's spell checker says the word is wrong. If it cannot say (no answer), Define stays: a typo then just reports no definition.
    const p = { ...params, ...(ok !== false ? { defineWord: raw } : {}) };
    showContextMenuNow(wc, synonyms.length ? { ...p, synonyms, synonymWord: raw } : p, opts);
  });
}
// "Use a saved login…" is in the right-click menu of a text box only where it can do something: this exact https site has a saved login.
// (It checks that one exists, never what it is, so it is safe while saved logins are locked.) Elsewhere, Ctrl+Shift+L or the main menu still say "no saved login".
function hasSavedLoginHere(wc) {
  try { const origin = vault && vault.available ? eligibleOrigin(wc.getURL()) : null; return !!origin && vault.data.entries.some(e => e.origin === origin); } catch { return false; }
}
// The menu's pictures: each item names its icon (menuicons.js); here the name becomes the PNG of the set that matches the system theme
// (assets/menu-icons/light for a light menu, dark for a dark one). An icon that cannot be loaded is simply left off.
const menuIconCache = new Map();
function menuIcon(name) {
  const set = nativeTheme.shouldUseDarkColors ? 'dark' : 'light', k = set + '/' + name;
  if (!menuIconCache.has(k)) { let img = null; try { const i = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'menu-icons', set, name + '.png')); if (!i.isEmpty()) img = i; } catch { /* no icon */ } menuIconCache.set(k, img); }
  return menuIconCache.get(k);
}
function withMenuIcons(items) {
  return items.map(it => {
    const o = { ...it };
    if (typeof o.icon === 'string') { const i = menuIcon(o.icon); if (i) o.icon = i; else delete o.icon; }
    if (Array.isArray(o.submenu)) o.submenu = withMenuIcons(o.submenu);
    return o;
  });
}
function showContextMenuNow(wc, params, { page = true } = {}) {
  if (wc.isDestroyed()) return;
  const h = wc.navigationHistory;
  const a = {
    canGoBack: page && h.canGoBack(), canGoForward: page && h.canGoForward(),
    back: () => h.goBack(), forward: () => h.goForward(), reload: () => wc.reload(), print: () => wc.print(),
    copyText: t => clipboard.writeText(String(t || '')), copyImage: (x, y) => wc.copyImageAt(x, y), saveUrl: u => wc.downloadURL(u),
    openTab: u => actions.addWorkspace('', u).catch(() => {}),
    openExternal: u => { if (isHttp(u)) shell.openExternal(u); },   // http(s) only: a page cannot hand the system any other kind of address
    suggestLogins: page && hasSavedLoginHere(wc) ? () => suggestLogins(wc, sessionIdOfSender(wc), { manual: true }) : null,
    search: q => actions.addWorkspace('', Engines.searchUrl(searchTemplate(), q)).catch(() => {}),
    define: w => defineWord(String(w).slice(0, 40)),
    replaceMisspelling: w => { const from = params.misspelledWord; wc.replaceMisspelling(w); if (from) logSpell(wc, from, w, 'menu'); },
    insertText: t => wc.insertText(String(t || '')),
    addToDictionary: w => { try { addWord(w); notify(`“${String(w).slice(0, 40)}” added to the dictionary for every account. See it in Settings, General.`); } catch (e) { notify(e.message); } },
    edit: cmd => { const f = { undo: 'undo', redo: 'redo', cut: 'cut', copy: 'copy', paste: 'paste', pasteAsPlainText: 'pasteAndMatchStyle', selectAll: 'selectAll' }[cmd]; if (f) wc[f](); }
  };
  const tpl = withMenuIcons(ctxmenu.buildTemplate(params, a));
  if (tpl.length) Menu.buildFromTemplate(tpl).popup({ window: BrowserWindow.fromWebContents(wc) || win });
}

// --- Small popup box at the bottom left (offers to save a password, suggestions to use a saved login). It is a small window of its own that
// never takes focus, so it does not interrupt the page, and it can be dismissed. It shows only text and fixed buttons.
let toastWin = null, toastCur = null, toastTimer = null, toastParent = null;
function placeToast() {
  if (!toastWin || toastWin.isDestroyed() || !win || win.isDestroyed()) return;
  const cb = win.getContentBounds(), [, th] = toastWin.getSize();
  toastWin.setPosition(Math.round(cb.x + 16), Math.round(cb.y + cb.height - th - 16));   // bottom left
}
function closeToast() {
  clearTimeout(toastTimer); toastCur = null;
  if (toastParent) { toastParent.removeListener('move', placeToast); toastParent.removeListener('resize', placeToast); toastParent = null; }
  if (toastWin && !toastWin.isDestroyed()) toastWin.destroy();
  toastWin = null;
}
function showToast(t) {
  if (!win || win.isDestroyed()) return false;
  if (toastCur && toastCur.kind === 'offer' && t.kind !== 'offer') return false;   // a save offer is never replaced
  if (toastCur && t.kind === 'info') return false;                                 // a plain notice never replaces another box
  closeToast();
  toastCur = { ...t };
  toastWin = new BrowserWindow({ parent: win, width: 340, height: 120, frame: false, resizable: false, movable: false, minimizable: false,
    maximizable: false, fullscreenable: false, skipTaskbar: true, focusable: false, show: false, alwaysOnTop: true, hasShadow: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#171d26' : '#f5f7fa',
    webPreferences: { preload: path.join(__dirname, 'toast-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const tw = toastWin, wc = tw.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' })); wc.on('will-navigate', e => e.preventDefault());
  toastParent = win; win.on('move', placeToast); win.on('resize', placeToast);
  wc.once('did-finish-load', () => {
    if (tw.isDestroyed()) return;
    wc.send('toast', { id: t.id, title: t.title, body: t.body, pre: !!t.pre, buttons: t.buttons, appearance: appearance() });
    placeToast(); tw.showInactive();
  });
  tw.loadFile(path.join(__dirname, 'ui', 'toast.html')).catch(() => {});
  toastTimer = setTimeout(() => { if (toastCur && toastCur.kind === 'offer') offers.delete(toastCur.id); closeToast(); }, t.ttl || 30000);
  return true;
}
function answerOffer(id, action) {
  const o = offers.get(id); offers.delete(id);
  if (!o) return;
  if (action === 'never') { vault.addNever(o.origin); notify('Passwords will not be offered for this site.'); }
  else if (action === 'save') { try { const r = vault.save(o.origin, o.username, o.password); notify(r.updated ? 'Password updated.' : 'Password saved.'); } catch (e) { notify(e.message); } }
}
ipcMain.on('toast:act', (e, p) => {
  try {
    if (!toastWin || toastWin.isDestroyed() || e.sender !== toastWin.webContents || !toastCur || !p || p.id !== toastCur.id) return;
    const cur = toastCur, action = String(p.action || '');
    closeToast();
    if (cur.kind === 'sitelink') {
      if (action === 'here') { const v = views.get(cur.sid); if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(cur.link).catch(() => {}); }
      else if (action === 'tab') actions.addWorkspace('', cur.link).catch(() => {});
    }
    else if (cur.kind === 'download') {
      if (action === 'openwhen') { const on = downloads.setOpenWhenDone(cur.dlId, true); notify(on ? 'It will open when the download finishes.' : 'That download has already finished. Use its Open button.'); }
      else if (action === 'open') downloads.open(cur.dlId).then(how => { if (how === 'revealed') notify('Programs are shown in their folder, not run.'); }).catch(e => notify(e.message));
      else if (action === 'show') downloads.show(cur.dlId);
      else if (action === 'extract') extractAndOpen(cur.dlId);
      else if (action === 'extractdel') extractAndOpen(cur.dlId, { deleteAfter: true });
      else if (action === 'rename') renameInPanel(cur.dlId);
      else if (action === 'trashzip') trashZipNow(cur.dlId);
    }
    else if (cur.kind === 'clip') {
      if (action === 'update') { try { setTaskWhen(cur.sid, { date: cur.date, time: cur.time, url: cur.url }); notify('Timed action updated.'); } catch (e2) { notify(e2.message); } }
      else if (action === 'edit') { try { win.webContents.send('clip:edit', { id: cur.sid, time: cur.time || undefined, date: cur.date || undefined }); win.show(); } catch { /* the window is going */ } }
    }
    else if (cur.kind === 'define') { if (action === 'copy') { clipboard.writeText(String(cur.copy || '')); notify('Definition copied.'); } }
    else if (cur.kind === 'offer') answerOffer(cur.id, action);
    else if (cur.kind === 'suggest' && action === 'unlock') { requireUnlock('Unlock your saved passwords').then(ok => { if (ok && cur.retry) cur.retry(); }); }
    else if (cur.kind === 'suggest' && (action.startsWith('fill:') || action.startsWith('auto:'))) requireUnlock().then(ok => {
      if (!ok) return;
      const auto = action.startsWith('auto:'), wc = webContents.fromId(cur.wcId), sec = vault.secret(action.slice(5));
      if (wc && !wc.isDestroyed() && sec && eligibleOrigin(wc.getURL()) === sec.origin) {
        if (auto) { try { vault.setAutofill(sec.origin, true); notify(`Auto sign-in is on for ${hostOf(sec.origin).replace(/^www\./, '')}. Turn it off in the Passwords panel.`); } catch (e) { notify(e.message); } }
        wc.send('pm:fill', { username: sec.username, password: sec.password, submit: auto });
        const pg = lastPage.get(wc.id);
        if (pg && !pg.hasPassword) continuing.set(wc.id, { id: sec.id, at: Date.now() });   // username step only: remember it for the password step
      } else notify('That login is saved for a different website.');
    });
  } catch { /* ignore */ }
});
ipcMain.on('toast:size', (e, h) => {
  if (toastWin && !toastWin.isDestroyed() && e.sender === toastWin.webContents && Number.isFinite(h)) { toastWin.setContentSize(340, Math.max(70, Math.min(toastCur && toastCur.kind === 'define' ? 440 : 260, Math.round(h)))); placeToast(); }
});
// Offer a saved login when a sign-in form appears (never fills by itself: the user presses a button).
const noAuto = new Set();      // accounts that were just logged out (by the app or by the site): auto sign-in must not log them straight back in
const autoTried = new Map();   // key -> time auto sign-in last ran for that page type
const suggested = new Map();   // key -> time last suggested (a repeat within a minute is suppressed, so it can come back after a log out)
// The saved logins for the page in front, on request (Ctrl+Shift+L, the menu, or right-click in a text box). Unlike the automatic offer it ignores
// the "just offered" pause and works on any https page, whether or not a sign-in form was recognised.
const lastPage = new Map();    // webContents id -> what the page last reported (does it show a password box)
const continuing = new Map();  // webContents id -> a login whose username was just filled; its password is filled on the next step of the same site
const focusAt = new Map();     // key -> time a box was last offered because a field was focused
function forceSuggest() {
  const cur = currentSession(), v = cur && views.get(cur.id);
  if (!v || v.webContents.isDestroyed()) return;
  suggestLogins(v.webContents, cur.id, { manual: true });
}
function suggestLogins(sender, sid, { manual = false } = {}) {
  if (!sid || currentSession()?.id !== sid) return;
  if (!vault || !vault.available) { if (manual) notify('Saved passwords are not available on this computer.'); return; }
  if (!manual && candidates.has(sid)) return;   // a login was just submitted: the save offer comes first
  const url = sender.getURL(), origin = eligibleOrigin(url), host = origin ? hostOf(origin).replace(/^www\./, '') : '';
  if (!origin) { if (manual) notify('Saved logins are offered on https sites only.'); return; }
  const key = `${sender.id}|${origin}|focus`;
  if (!manual) { if (Date.now() - (focusAt.get(key) || 0) < 8000) return; focusAt.set(key, Date.now()); }
  if (helloLocked()) {
    showToast({ kind: 'suggest', id: require('crypto').randomUUID(), wcId: sender.id, ttl: 45000, title: 'Saved logins are locked', body: host,
      buttons: [{ id: 'unlock', label: 'Unlock with Windows Hello', primary: true }, { id: 'dismiss', label: 'No thanks' }], retry: () => suggestLogins(sender, sid, { manual: true }) });
    return;
  }
  const logins = vault.list(origin);
  if (!logins.length) {
    if (!manual) return;
    const elsewhere = [...new Set(vault.all().filter(l => scope.sameSite(l.origin, origin)).map(l => hostOf(l.origin).replace(/^www\./, '')))];
    notify(elsewhere.length ? `No saved login for ${host}. Logins are saved for ${elsewhere.slice(0, 3).join(', ')}, and are only offered on the exact address they were saved for.` : `No saved login for ${host}.`);
    return;
  }
  const mine = String(store.session(sid)?.label || '').toLowerCase();
  logins.sort((a, b) => (b.username.toLowerCase() === mine) - (a.username.toLowerCase() === mine));
  showToast({ kind: 'suggest', id: require('crypto').randomUUID(), wcId: sender.id, ttl: 45000, title: 'Use a saved login?', body: host + (logins.length > 5 ? `  ·  ${logins.length - 5} more in Saved passwords` : ''),
    buttons: [...logins.slice(0, 5).map((l, i) => ({ id: 'fill:' + l.id, label: l.username || 'Saved login', primary: i === 0 })), { id: 'dismiss', label: 'No thanks' }] });
}
ipcMain.on('pm:focus', e => {   // a username or password box was focused: offer the saved usernames (emails) for this site
  try {
    if (!vault || !pmSenders.has(e.sender.id) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
    suggestLogins(e.sender, sessionIdOfSender(e.sender), { manual: false });
  } catch { /* ignore */ }
});
// Developer console: Chromium's own tools for the page in front (F12 or Ctrl+Shift+I), in a window of its own. Run JavaScript on the page from its Console tab.
function toggleConsole() {
  if (dev) { closeDevDock(); return; }
  const cur = currentSession(), v = cur && views.get(cur.id);
  if (!v || v.webContents.isDestroyed()) { notify('Open a page first.'); return; }
  const wc = v.webContents;
  if (wc.isDevToolsOpened()) { wc.closeDevTools(); return; }
  if ((store.data.ui.devDock || 'dock') === 'dock') openDevDock(); else wc.openDevTools({ mode: 'detach', activate: true });
}
// --- Developer console docked beside the page (v55). Chromium's DevTools is rendered into `host`; `rail` is the app's own icon column.
// One console at a time, for the account in front: it follows you when you switch account, and closes when that account has no page.
function devAttach(sid) {
  const v = views.get(sid); if (!v || v.webContents.isDestroyed() || !dev) return false;
  try { if (dev.wc && !dev.wc.isDestroyed() && dev.wc.isDevToolsOpened()) dev.wc.closeDevTools(); } catch { /* the old page is gone */ }
  if (dev.host) { try { win.contentView.removeChildView(dev.host); } catch { /* already out */ } try { dev.host.webContents.close(); } catch { /* already closed */ } }
  dev.host = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });   // a fresh frame for each page's DevTools
  // DevTools asks for a window of its own (the device toolbar's picture frame) when it opens. Nothing needs it, so the request is refused and no window is ever made (v60).
  dev.host.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.contentView.addChildView(dev.host); win.contentView.addChildView(dev.rail);   // the icon column stays on top, so a hovered button can extend over the console
  dev.sid = sid; dev.wc = v.webContents; dev.ok = false; dev.last = ''; dev.seen = false;
  if (dev.wc.isDevToolsOpened()) dev.wc.closeDevTools();   // a detached one for this page: it moves into the dock
  dev.wc.setDevToolsWebContents(dev.host.webContents); dev.wc.openDevTools();
  if (!dev.rail.webContents.isDestroyed()) dev.rail.webContents.send('dev-state', { ok: false });
  layout();
  return true;
}
function openDevDock() {
  const cur = currentSession(); if (!cur || !views.get(cur.id)) { notify('Open a page first.'); return; }
  if (panelOpen) hidePanel();
  const rail = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  rail.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); rail.webContents.on('will-navigate', e => e.preventDefault());
  rail.setBackgroundColor('#00000000'); win.contentView.addChildView(rail);
  rail.webContents.loadFile(path.join(__dirname, 'ui', 'devrail.html'));
  dev = { rail, host: null, hover: 0, sid: null, wc: null, ok: false, last: '', timer: setInterval(devTick, 250) };   // v61: 250 ms (was 500), and the checks are cheap now (devdock.fast)
  if (!devAttach(cur.id)) { closeDevDock(); return; }
  layout(); push();
}
function closeDevDock() {
  if (!dev) return; const d = dev; dev = null; clearInterval(d.timer);
  try { if (d.wc && !d.wc.isDestroyed() && d.wc.isDevToolsOpened()) d.wc.closeDevTools(); } catch { /* the page is gone */ }
  for (const v of [d.rail, d.host].filter(Boolean)) { try { win.contentView.removeChildView(v); } catch { /* already out */ } try { v.webContents.close(); } catch { /* already closed */ } }
  if (win && !win.isDestroyed()) { layout(); push(); }
}
let devBusy = false;
async function devTick() {   // one check at a time: a slow DevTools page never piles checks up
  if (devBusy) return; devBusy = true;
  try { await devTick1(); } finally { devBusy = false; }
}
async function devTick1() {
  if (!dev || !win || win.isDestroyed()) return;
  const cur = currentSession();
  if (!cur || !views.get(cur.id) || views.get(cur.id).webContents.isDestroyed()) { closeDevDock(); return; }
  if (cur.id !== dev.sid) { devAttach(cur.id); return; }
  if (!dev.wc || dev.wc.isDestroyed()) { closeDevDock(); return; }
  if (dev.wc.isDevToolsOpened()) dev.seen = true; else if (dev.seen) { closeDevDock(); return; }   // closed from inside DevTools (it takes a moment to open at first)
  const d = dev; let r = null;
  try { r = await d.host.webContents.executeJavaScript(devdock.fast()); if (!r) r = await d.host.webContents.executeJavaScript(devdock.probe()); } catch { r = null; }
  if (dev !== d) return;
  if (r && r.ok) { try { await d.host.webContents.executeJavaScript(devdock.side()); } catch { /* the Elements tabs keep Chromium's own row */ } }
  const s = JSON.stringify(r || { ok: false });
  if (s !== d.last) { d.last = s; d.ok = !!(r && r.ok); if (!d.rail.webContents.isDestroyed()) d.rail.webContents.send('dev-state', r && r.ok ? { ok: true, present: (r.present || []).map(devdock.railIdOf).filter(Boolean), current: devdock.railIdOf(r.current) } : { ok: false }); }
}
function devUndock() {   // out of the dock into a window of its own
  if (!dev) return; const wc = dev.wc; closeDevDock();   // the page's own DevTools was closed with it, so it opens again detached
  setTimeout(() => { try { if (wc && !wc.isDestroyed() && !wc.isDevToolsOpened()) wc.openDevTools({ mode: 'detach', activate: true }); } catch { /* the page went away */ } }, 400);   // DevTools needs a moment to finish closing
}
function maybeSuggest(sender, sid, p) {
  if (!vault || !vault.available || currentSession()?.id !== sid || candidates.has(sid)) return;
  const url = sender.getURL(), origin = eligibleOrigin(url);
  if (!origin || (!p.hasPassword && !(p.hasUser && (scope.isAuthFlow(url) || scope.isTransient(url))))) return;
  const logins = vault.list(origin); if (!logins.length) return;
  const mine = String(store.session(sid)?.label || '').toLowerCase();   // an account's own login is offered first
  logins.sort((a, b) => (b.username.toLowerCase() === mine) - (a.username.toLowerCase() === mine));
  const key = `${sender.id}|${origin}|${p.hasPassword ? 'p' : 'u'}`;
  // One login clearly applies (it is the only one, or it is this account's own): auto sign-in may use it.
  const pick = logins.find(l => l.username.toLowerCase() === mine) || (logins.length === 1 ? logins[0] : null);
  // Auto sign-in: only if the user opted in for this exact site, one login clearly applies, and it has not just been tried (a wrong
  // password is never retried within 90 seconds).
  if (pick && !helloLocked() && !noAuto.has(sid) && vault.isAutofill(origin) && Date.now() - (autoTried.get(key) || 0) > 90 * 1000) {
    const sec = vault.secret(pick.id);
    if (sec && eligibleOrigin(url) === sec.origin) {
      autoTried.set(key, Date.now());
      sender.send('pm:fill', { username: sec.username, password: sec.password, submit: true });
      notify(`Signing in to ${hostOf(origin).replace(/^www\./, '')} as ${sec.username}…`); return;
    }
  }
  if (Date.now() - (suggested.get(key) || 0) < 60 * 1000) return; suggested.set(key, Date.now());
  if (helloLocked()) {   // locked: no names are shown until Windows verifies the user
    showToast({ kind: 'suggest', id: require('crypto').randomUUID(), wcId: sender.id, ttl: 45000, title: 'Saved logins are locked', body: hostOf(origin).replace(/^www\./, ''),
      buttons: [{ id: 'unlock', label: 'Unlock with Windows Hello', primary: true }, { id: 'dismiss', label: 'No thanks' }], retry: () => { suggested.delete(key); maybeSuggest(sender, sid, p); } });
    return;
  }
  showToast({ kind: 'suggest', id: require('crypto').randomUUID(), wcId: sender.id, ttl: 45000, title: 'Use a saved login?',
    body: hostOf(origin).replace(/^www\./, ''),
    buttons: [...logins.slice(0, 3).map((l, i) => ({ id: 'fill:' + l.id, label: l.username || 'Saved login', primary: i === 0 })),
      ...(pick && !vault.isAutofill(origin) ? [{ id: 'auto:' + pick.id, label: 'Always sign in here' }] : []), { id: 'dismiss', label: 'No thanks' }] });
}

function handle(ch, fn, { fromPanel = false } = {}) {
  ipcMain.handle(ch, async (e, ...args) => {
    const trusted = win && (e.sender === win.webContents || (fromPanel && ((panel && e.sender === panel.webContents) || (dev && e.sender === dev.rail.webContents) || (mini && mini.view && !mini.view.webContents.isDestroyed() && e.sender === mini.view.webContents) || (rec && rec.view && !rec.view.webContents.isDestroyed() && e.sender === rec.view.webContents))));
    if (!trusted) return { ok: false, error: 'Untrusted sender' };
    try { return { ok: true, value: await fn(...args) }; } catch (err) { return { ok: false, error: err.message }; }
  });
}

function wireIpc() {
  wireNotesIpc(); wireFindIpc(); wireAllNotesIpc();
  const dl = { fromPanel: true };
  handle('state:get', () => snapshot(), { fromPanel: true });
  handle('ws:add', (label, url, opts) => actions.addWorkspace(label, url, { fresh: !!(opts && opts.fresh === true) }));
  handle('ws:close', id => actions.closeWorkspace(id));
  handle('ws:select', id => actions.selectWorkspace(id));
  handle('sess:new', wsId => actions.openUnassigned(wsId));
  handle('sess:select', id => actions.selectSession(id));
  handle('sess:home', id => actions.homeSession(String(id)));
  handle('trail:step', dir => ({ moved: trailStep(Number(dir) < 0 ? -1 : 1) }));
  handle('sess:assign', (id, label) => actions.assignSession(id, label));
  handle('sess:remove', id => actions.removeSession(id));
  handle('sess:close', id => actions.closeSession(id));
  handle('sess:rename', (id, l) => actions.renameSession(id, l));
  handle('ws:move', (id, i) => actions.moveWorkspace(id, i));
  // Open a remembered page in its own account (reopening the account if it was closed). Only the site's own pages.
  // Opens a page from the history: in its own account when that account still exists on the same site, otherwise in a new tab.
  handle('sess:openPage', (id, url) => {
    url = String(url);
    const s = id && store.session(id), ws = s && store.workspace(s.workspaceId);
    if (s && s.status === 'assigned' && ws && scope.sameSite(ws.startUrl, url)) {
      actions.selectSession(id);
      const v = views.get(id); if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(url).catch(() => {});
      return;
    }
    return actions.addWorkspace('', url);
  });
  handle('history:list', () => store.data.history.slice(0, 1000));
  handle('history:clear', () => { store.clearHistory(); push(); });
  handle('sess:moveTo', (id, i) => actions.moveSessionTo(id, i));
  handle('sess:logout', (id, close) => actions.logoutSession(id, { close: !!close }));
  handle('sess:login', id => actions.loginSession(id));
  handle('sess:useGoogle', (id, gid) => actions.useGoogle(id, gid));
  handle('google:add', p => actions.addGoogle(p), { fromPanel: true });
  handle('google:rename', (id, l) => actions.renameIdentity(id, l), { fromPanel: true });
  handle('google:signin', gid => actions.signInGoogle(gid), { fromPanel: true });
  handle('google:remove', gid => actions.removeGoogle(gid), { fromPanel: true });
  handle('nav:go', u => actions.go(u));
  // Save the page you are on as a note named by the person, linked to the page. If a note for this page exists the button hides / unhides it instead.
  const pageNow = () => { const cur = currentSession(); const v = cur && views.get(cur.id); const u = v && !v.webContents.isDestroyed() ? v.webContents.getURL() : ''; return { cur, url: isHttp(u) ? u : (cur && cur.lastUrl) || '' }; };
  handle('note:savepage', name => {
    const { cur, url } = pageNow(); if (!cur || !isHttp(url)) throw new Error('Open a web page first.');
    if (store.noteForPage(cur.id, url)) throw new Error('This page already has a note.');
    const n = store.addNote(cur.id, String(name || '').trim() || url);
    try { store.setNoteLink(cur.id, n.id, url); } catch (e) { store.removeNote(cur.id, n.id); throw e; }
    push(); return { saved: true };
  });
  handle('note:togglepage', () => {
    const { cur, url } = pageNow(); const n = cur && store.noteForPage(cur.id, url); if (!n) throw new Error('This page has no note.');
    store.setNoteHidden(cur.id, n.id, n.hidden !== true); push(); return { hidden: n.hidden !== true };
  });
  // v63: delete this page's note (from the button that slides out beside the page-note button). The last one deleted is kept in memory for Undo.
  let lastPageNote = null;
  handle('note:deletepage', () => {
    const { cur, url } = pageNow(); const n = cur && store.noteForPage(cur.id, url); if (!n) throw new Error('This page has no note.');
    const r = store.removeNote(cur.id, n.id); lastPageNote = { sid: cur.id, note: r.note, index: r.index }; push(); return { deleted: true };
  });
  handle('note:undeletepage', () => {
    const d = lastPageNote; if (!d) throw new Error('Nothing to undo.'); lastPageNote = null;
    const n = store.restoreNote(d.sid, d.note, d.index); if (d.note.hidden === true) store.setNoteHidden(d.sid, n.id, true); push(); return { restored: true };
  });
  handle('nav:back', () => actions.back());
  handle('nav:forward', () => actions.forward());
  handle('nav:reload', () => actions.reload());
  handle('nav:external', () => actions.external());
  // Native web views draw above the UI, so hide them while a dialog is open.
  handle('ui:modal', open => { modalOpen = !!open; if (modalOpen) hideMini(); layout(); });
  // Downloads. The popup may call these too, but it can only name a download by id, never by path.
  const gate = async () => { if (!(await requireUnlock())) throw new Error('Locked. Unlock with Windows Hello first.'); };
  handle('pm:list', () => helloLocked() ? { available: vault.available, locked: true, hello: true, entries: [] }
    : { available: vault.available, locked: false, hello: helloOn(), entries: vault.all().map(e => ({ ...e, auto: vault.isAutofill(e.origin) })) }, dl);
  handle('pm:unlock', async () => ({ unlocked: await requireUnlock('Unlock your saved passwords') }), dl);
  handle('pm:lock', () => { unlockedUntil = 0; push(); }, dl);
  handle('pm:autofill', async (origin, on) => { await gate(); vault.setAutofill(String(origin), !!on); }, dl);
  handle('pm:remove', async id => { await gate(); vault.remove(String(id)); }, dl);
  handle('pm:clear', async () => { await gate(); vault.clear(); }, dl);
  // Turn the requirement on (Windows must verify you now, so a PC where it does not work can never lock you out) or off (verify first).
  handle('hello:set', async on => {
    if (process.platform !== 'win32') throw new Error(hello.describe('Unsupported'));
    const r = await hello.verify(on ? 'Turn on Windows Hello for saved passwords' : 'Turn off Windows Hello for saved passwords');
    if (!r.ok) throw new Error(hello.describe(r.status));
    store.setHello(!!on); unlockedUntil = on ? Date.now() + (store.data.ui.helloMinutes || 5) * 60000 : 0; push();
  });
  handle('side:tab', tab => { if (tab) showPanel(String(tab)); return panelTab; }, dl);
  handle('side:toggle', tab => togglePanel(String(tab)));
  handle('pm:fill', id => fillLogin(String(id)), dl);
  // v69: record the current tab's data requests (only when asked), look at them, and export a redacted copy.
  const trStart = async fresh => {
    const s = currentSession(), v = s && views.get(s.id), url = v && !v.webContents.isDestroyed() ? v.webContents.getURL() : '';
    if (!url || !isHttp(url)) throw new Error('Open a website in this tab first.');
    if (savingSite === s.id) throw new Error('The site\'s files are being saved. Record when that is done.');
    await traffic.start(v.webContents, s.id, url, { fresh });
    if (fresh) v.webContents.reloadIgnoringCache();   // v70: listening first, so the first requests of the load are caught
    return traffic.state();
  };
  handle('tr:start', () => trStart(false), dl);
  handle('tr:reload', () => trStart(true), dl);
  handle('tr:stop', () => { traffic.stop(); return traffic.state(); }, dl);
  handle('tr:clear', () => { traffic.clear(); return traffic.state(); }, dl);
  handle('tr:list', q => traffic.list(String(q || '').slice(0, 200)), dl);
  handle('tr:detail', n => traffic.detail(Number(n)), dl);
  handle('tr:export', () => traffic.exportText(), dl);
  handle('tr:raise', () => traffic.raise(), dl);
  handle('tr:hideSite', on => { store.setSettings({ hideSite: !!on }); return traffic.state(); }, dl);
  // v74: "Save again with higher limits", for this one save.
  handle('site:again', () => {
    const s = currentSession();
    if (!savedOver || !s || s.id !== savedOver.sid) throw new Error('Go back to the tab you saved, then try again.');
    saveSite(CaptureLimits.RAISE, savedOver.live);
  }, dl);
  handle('site:finish', () => { finishSave(); }, dl);
  handle('site:cancel', () => cancelSave(), dl);
  handle('site:state', () => !!liveSave, dl);
  handle('tr:timeline', () => traffic.timelineText(), dl);
  // v72: site scripts. The panel is the only thing that can add, change or switch one on.
  const ssPage = () => { const s = currentSession(), v = s && views.get(s.id); return v && !v.webContents.isDestroyed() ? v.webContents : null; };
  handle('ss:list', () => { const wc = ssPage(); return { site: wc ? require('./sitescripts').originOf(wc.getURL()) : '', scripts: scripts().list() }; }, dl);
  handle('ss:save', d => scripts().put(d || {}), dl);
  handle('ss:enable', async (id, on) => {
    const s = scripts().enable(String(id), !!on), wc = ssPage();
    const ran = on && wc ? (await scripts().run(wc)).find(x => x.id === s.id) : null;
    return { ...s, result: ran ? ran.result : '' };
  }, dl);
  handle('ss:delete', id => { scripts().remove(String(id)); }, dl);
  handle('tr:copy', text => { clipboard.writeText(String(text || '').slice(0, 2e6)); }, dl);
  handle('tr:save', text => {
    const t = String(text || ''); if (!t.trim()) throw new Error('There is nothing to save.'); if (t.length > 2e6) throw new Error('That is too large to save.');
    let host = 'site'; try { host = new URL(traffic.state().page).hostname.replace(/^www\./, ''); } catch {}
    return downloads.addText(traffic.state().hideSite ? 'traffic.md' : `traffic ${host}.md`, t);
  }, dl);
  handle('pm:suggest', () => { forceSuggest(); });
  handle('dev:console', () => { toggleConsole(); });
  handle('dev:panel', async id => {   // an icon of the console column: a panel, or Inspect / Device / Settings
    if (!dev || !dev.host) return; const key = String(id);
    const js = devdock.BUTTONS[key] ? devdock.buttonScript(devdock.BUTTONS[key]) : devdock.tabIdOf(key) ? devdock.tabScript(devdock.tabIdOf(key)) : null; if (!js) throw new Error('Unknown panel.');
    dev.host.webContents.focus(); await dev.host.webContents.executeJavaScript(js); devTick();
  }, dl);
  handle('mini:show', (info, rect) => { showMini(info, rect); });
  handle('mini:size', (w, h) => { placeMini(w, h); }, dl);
  handle('mini:hide', () => { hideMini(); notesHover(null); }, dl);
  handle('mini:act', p => {
    p = p || {}; const id = String(p.id || '');
    if (p.act === 'wheel') {   // v63: the card hides, the list scrolls, and the row now under the pointer shows its card
      const dy = Number(p.dy); hideMini(); if (!Number.isFinite(dy) || !win || win.isDestroyed()) return;
      const b = win.getContentBounds(), c = screen.getCursorScreenPoint();
      win.webContents.send('rail-wheel', { dy: Math.max(-400, Math.min(400, dy)), x: 30, y: c.y - b.y }); return;
    }
    hideMini();
    if (p.act === 'select' && id) return actions.selectSession(id);
    if (p.act === 'home' && id) return actions.homeSession(id);   // v76: the avatar
    if (p.act === 'pick' && id) return void win.webContents.send('acct-pick', id);   // v77: Ctrl + click in the collapsed column
    if (p.act === 'new' && p.wsId) return actions.openUnassigned(String(p.wsId));
    if (p.act === 'ctx' && id) return accountMenu(id);
    // v61: the header card of the collapsed panel: its buttons, with their names
    if (p.act === 'head') {
      if (id === 'accounts' || id === 'notes') return setSideTab(id);
      if (id === 'loadall' && p.wsId) return loadAllAccounts(String(p.wsId)).catch(e => notify(e.message));
      if (id === 'back' || id === 'forward') return void trailStep(id === 'back' ? -1 : 1);
    }
  }, dl);
  handle('layout:devhover', w => { if (!dev) return; const n = Math.max(0, Math.min(260, Math.round(Number(w) || 0))); if (n !== dev.hover) { dev.hover = n; layout(); } }, dl);
  handle('dev:undock', () => devUndock(), dl);
  handle('dev:close', () => closeDevDock(), dl);
  handle('layout:dev', (wd, commit) => { setWidth('devWidth', wd, !!commit); }, dl);
  handle('side:hide', () => hidePanel(), dl);
  handle('menu:open', pos => openMainMenu(pos));
  handle('ctx:account', id => accountMenu(id));
  handle('sess:picked', ids => { pickedAccounts = (Array.isArray(ids) ? ids : []).slice(0, 200).map(String); });
  // Right-click a website tab (v54): change the address the tab starts on.
  handle('ctx:site', id => { const w = store.workspace(id); if (!w) return; Menu.buildFromTemplate([
    { label: 'Change start address…', click: () => win.webContents.send('ctx', { action: 'starturl', id }) },
    { label: 'Close website', click: () => actions.closeWorkspace(id).catch(e => notify(e.message)) }]).popup({ window: win }); });
  // A tab with accounts may only move to the same website (the accounts' sign-ins belong to it); a tab with none may go anywhere.
  handle('ws:starturl', (id, url) => {
    const w = store.workspace(id); if (!w || w.closed) throw new Error('That website tab no longer exists.');
    const u = normalizeUrl(String(url || '').trim(), { strict: true }); if (!u) throw new Error('Enter a web address (http or https).');
    if (wsLocked(w) && !scope.sameSite(w.startUrl, u)) throw new Error(`This tab has accounts on ${hostOf(w.startUrl).replace(/^www\./, '')}. Use an address on that website, or open the other site in its own tab.`);
    setDefaultAddress(w, u); return { saved: true };
  });
  handle('alarm:set', (id, input) => {
    const s = store.session(String(id)); if (!s || s.status !== 'assigned') throw new Error('That account is gone.');
    const r = Alarm.make(input); if (!r.ok) throw new Error(r.error);
    const prevColor = s.alarm && s.alarm.color;
    store.setAlarm(s.id, r.alarm); alarmRinging.delete(s.id);
    if (r.alarm && r.alarm.at) store.setSettings({ recentAlarms: Alarm.pushRecent(store.data.ui.recentAlarms, { clock: Alarm.hm(r.alarm.at), color: r.alarm.color, sound: r.alarm.sound }) });
    if (r.alarm && r.alarm.color && r.alarm.color !== prevColor) store.setSettings({ recentColors: Alarm.pushColor(store.data.ui.recentColors, r.alarm.color) });
    alarmTick(); push(); return r.alarm;
  });
  handle('alarm:clear', id => { const s = store.session(String(id)); if (!s) return null; store.setAlarm(s.id, null); alarmRinging.delete(s.id); alarmTick(); push(); return null; });
  handle('alarm:ack', id => ackAlarm(String(id)));
  handle('tab:loadall', wsId => loadAllAccounts(String(wsId)));
  // Timed actions (see the engine above). The page itself can never reach these: only the app's own window.
  handle('task:set', (id, task) => {
    const s = store.session(String(id)); if (!s || s.status !== 'assigned') throw new Error('That account is not available.');
    const r = Tasks.check({ ...(task || {}), log: undefined }); if (!r.ok) throw new Error(r.error);
    const t = store.setTask(s.id, { ...r.task, log: s.task ? s.task.log : [] }); push(); return t;
  });
  // Move the account's timed action to one date and time, on the page in front (v56). The steps and the run log stay; the schedule becomes "once".
  handle('task:when', (id, w) => setTaskWhen(id, w));
  handle('watch:set', (id, w) => { const s = store.session(String(id)); if (!s || s.status !== 'assigned') throw new Error('That account is not available.'); const t = store.setWatch(s.id, w); watchMem.delete(s.id); push(); return t; });
  handle('watch:clear', id => { const s = store.session(String(id)); if (!s) return null; store.setWatch(s.id, null); watchMem.delete(s.id); push(); return null; });
  handle('watch:get', id => { const s = store.session(String(id)); return s && s.watch ? { ...s.watch } : null; });
  handle('task:clear', id => { const s = store.session(String(id)); if (!s) return null; if (taskRunning.has(s.id)) stopTask(s.id); store.setTask(s.id, null); push(); return null; });
  handle('task:run', (id, how) => {
    const s = store.session(String(id)); if (!s || s.status !== 'assigned' || !s.task || !s.task.steps.length) throw new Error('Add at least one step first.');
    if (recorder) throw new Error('Stop recording first.');
    if (!['manual', 'test'].includes(how)) throw new Error('Unknown kind of run.');
    if (how === 'test' && s.task.steps.length < 2) throw new Error('A test needs at least two steps (it stops before the last one).');
    if (!enqueueTask(s.id, how)) throw new Error('It is already running or waiting to run.');
    return { queued: true };
  });
  handle('task:stop', id => { stopTask(String(id)); return null; });
  handle('task:stopall', () => { stopAllTasks(); return null; });
  handle('task:recstart', (id, pick) => recStart(String(id), pick === true).then(() => null));
  handle('task:survey', async id => { const v = views.get(String(id)); if (!v || v.webContents.isDestroyed() || !isHttp(v.webContents.getURL())) return null; const r = await pageOp(v.webContents, 'survey', {}, 4000); return r && r.ok ? Tasks.normalizeBase(r) : null; });
  // The clock icon on an account (v50): select the account and go to the page its timed action was set up on, if it has one and the account is on that website.
  handle('task:openpage', async id => {
    id = String(id); const s = store.session(id); if (!s) return null;
    actions.selectSession(id);
    const url = s.task && s.task.url; if (!url) return 'nopage';
    let v = null; for (let i = 0; i < 25 && !(v && !v.webContents.isDestroyed()); i++) { v = views.get(id); if (!v) await new Promise(r => setTimeout(r, 200)); }
    if (!v || v.webContents.isDestroyed()) return 'selected';
    const cur = v.webContents.getURL();
    if (isHttp(cur) && Tasks.samePage(cur, url)) return 'there';
    if (isHttp(cur) && !Tasks.sameSite(cur, url)) return 'othersite';
    try { await v.webContents.loadURL(url); } catch { /* an interrupted load is fine */ }
    return 'loaded';
  });
  handle('task:pageurl', id => { const v = views.get(String(id)); const u = v && !v.webContents.isDestroyed() ? v.webContents.getURL() : ''; return isHttp(u) ? u : null; });
  handle('task:log', () => runLog.slice());
  handle('spell:log', () => store.spellLogList());
  handle('spell:logclear', () => { store.clearSpellLog(); return null; });
  handle('spell:logexport', async () => {
    const list = store.spellLogList(); if (!list.length) throw new Error('There are no corrections to export yet.');
    const out = await dialog.showSaveDialog(win, { title: 'Export spelling corrections', defaultPath: path.join(app.getPath('documents'), 'spelling-corrections.csv'), filters: [{ name: 'CSV (opens in Excel)', extensions: ['csv'] }] });
    if (out.canceled || !out.filePath) return null;
    fs.writeFileSync(out.filePath, spellCsv(list)); return { path: out.filePath, count: list.length };
  });
  handle('task:shotlist', () => [...runShots.keys()]);
  handle('task:shots', rid => { const r = runShots.get(String(rid)); return r ? { label: r.label, at: r.at, message: r.message, frames: r.frames.map(f => ({ label: f.label, ok: f.ok, attempt: f.attempt, url: 'data:image/jpeg;base64,' + f.jpeg.toString('base64') })) } : null; });
  handle('task:shotsave', async rid => {
    const r = runShots.get(String(rid)); if (!r) throw new Error('Those screenshots are no longer kept (they are cleared when the app closes).');
    const out = await dialog.showSaveDialog(win, { title: 'Save the screenshots', defaultPath: path.join(app.getPath('documents'), 'timed-action-screenshots.html'), filters: [{ name: 'Web page', extensions: ['html'] }] });
    if (out.canceled || !out.filePath) return null;
    fs.writeFileSync(out.filePath, shotsHtml(r)); return out.filePath;
  });
  handle('task:logclear', () => { runLog.length = 0; return null; });
  handle('task:recadd', st => { if (!recorder) throw new Error('Not recording.'); const r = Tasks.normalizeStep(st); if (!r.ok || !['type', 'key'].includes(r.step.type)) throw new Error('That step is not allowed here.'); if (recorder.steps.length < Tasks.MAX_STEPS) recorder.steps.push(r.step); push(); return null; }, dl);
  handle('task:recstop', save => recStop(save !== false), dl);
  handle('rec:size', h => { if (!rec || !Number.isFinite(h)) return; rec.h = Math.max(80, Math.min(560, Math.ceil(h))); placeRec(); }, dl);
  // Dragging: the box follows the pointer by where the pointer is on the screen (main asks the system, so it does not depend on the page's own coordinates, which move with the box).
  handle('rec:drag', phase => {
    if (!rec || !recorder) return;
    if (phase === 'start') { const b = rec.view.getBounds(); rec.drag = { c: screen.getCursorScreenPoint(), x: b.x, y: b.y }; return; }
    if (!rec.drag) return;
    const c = screen.getCursorScreenPoint(); rec.x = rec.drag.x + (c.x - rec.drag.c.x); rec.y = rec.drag.y + (c.y - rec.drag.c.y); placeRec();
    const nb = rec.view.getBounds(); rec.x = nb.x; rec.y = nb.y;
    if (phase === 'end') { rec.drag = null; store.setSettings({ recX: rec.x, recY: rec.y }); }
  }, dl);
  handle('rec:move', (dx, dy, commit) => {   // the box was dragged by (dx, dy) screen pixels
    if (!rec || !recorder) return; dx = Number(dx) || 0; dy = Number(dy) || 0;
    const b = rec.view.getBounds(); rec.x = b.x + Math.round(dx); rec.y = b.y + Math.round(dy); placeRec();
    const nb = rec.view.getBounds(); rec.x = nb.x; rec.y = nb.y;   // as placed (kept inside the window)
    if (commit) store.setSettings({ recX: rec.x, recY: rec.y });
  }, dl);

  handle('sidebar:toggle', () => toggleSidebar());
  handle('res:detail', () => resourceDetail());
  handle('diag:signin', id => signinDiagnostics(String(id)));
  handle('res:free', ids => freeSessions((Array.isArray(ids) ? ids : []).map(String).slice(0, 200)));
  handle('layout:sidebar', (wd, commit) => { setWidth('sidebarWidth', Number(wd) < 140 ? SB_MINI : Math.max(180, Number(wd)), !!commit); });   // narrower than 140 collapses to the avatar column
  handle('layout:panel', (wd, commit) => { setWidth('panelWidth', wd, !!commit); }, dl);
  handle('dict:list', () => wordsOf('customWords').slice());
  handle('dict:add', w => { addWord(w); return wordsOf('customWords').slice(); });
  handle('dict:remove', w => { removeWord(w); return wordsOf('customWords').slice(); });
  handle('spell:languages', () => ({ available: session.defaultSession.availableSpellCheckerLanguages.slice().sort(), current: store.data.ui.spellLanguage || DEFAULT_SPELL }));
  handle('settings:save', patch => {
    if (patch.homeUrl) {
      const norm = normalizeUrl(patch.homeUrl, { strict: true });
      if (!norm) throw new Error('Enter a valid home page URL (or leave blank)');
      patch.homeUrl = norm;
    }
    if (patch.searchCustom !== undefined) { const c = Engines.checkTemplate(patch.searchCustom); if (!c.ok) throw new Error(c.error); patch.searchCustom = c.url; }
    if (patch.searchEngine === 'custom' && !Engines.checkTemplate(patch.searchCustom !== undefined ? patch.searchCustom : store.data.ui.searchCustom).ok)
      throw new Error('Enter your search address first. It must contain %s where the search words go.');
    if (patch.downloadDir !== undefined) { setDownloadDir(patch.downloadDir || null); delete patch.downloadDir; }
    if (patch.spellLanguage !== undefined && !session.defaultSession.availableSpellCheckerLanguages.includes(patch.spellLanguage)) throw new Error('That spelling language is not available.');
    store.setSettings(patch);
    if (patch.spellLanguage !== undefined) applySpellEverywhere();
    applyTitleBarTheme();
    push();
  });
  handle('sess:useGoogleMany', (id, gids) => actions.useGoogleMany(id, gids));
  // "Use another account": reveal the real Google sign-in (as a modal window if it was a popup, else in the page).
  handle('google:another', id => { const w = popupFor(id); if (w) { w.show(); w.focus(); } });
  handle('google:cancel', id => { popupFor(id)?.close(); });
  handle('dl:toggle', () => togglePanel());
  handle('dl:hide', () => hidePanel(), dl);
  handle('dl:list', () => { downloads.checkFiles(); return downloads.payload(); }, dl);
  handle('dl:pause', id => downloads.pause(id), dl);
  handle('dl:resume', id => downloads.resume(id), dl);
  handle('dl:cancel', id => downloads.cancel(id), dl);
  handle('dl:remove', id => downloads.remove(id), dl);
  handle('dl:delete', async id => { const name = await downloads.deleteFile(String(id)); notify(`Moved ${name} to ${binName}.`); }, dl);
  // Drag a finished download out of the panel and drop it on a page's upload area, like dragging a file out of Explorer.
  handle('dl:drag', id => {
    const r = downloads.items.get(String(id));
    if (!r || r.state !== 'completed' || r.extracting || !fs.existsSync(r.path)) throw new Error('That file is not available to drag.');
    // v71: a folder is dragged as a folder, after the same link and size checks as in the explorer
    if (r.isDir) return void startFileDrag(Explorer.dragPaths(Explorer.openRoot(r.path), ['']));
    let icon = nativeImage.createFromPath(APP_ICON); if (!icon.isEmpty()) icon = icon.resize({ width: 32, height: 32 });
    try { panel.webContents.startDrag({ file: r.path, icon }); } finally { setGrab(false); }
  }, dl);
  // While the pointer is on a draggable download and this app is NOT the active window (say a folder is open over it), the window is made
  // non-activating (Windows), so pressing on the download does not bring the app in front of that folder. Undone as soon as the pointer
  // leaves, the drag ends, or a few seconds pass.
  handle('dl:grab', on => { setGrab(!!on); }, dl);
  handle('dl:clear', () => downloads.clear(), dl);
  handle('dl:open', id => downloads.open(id), dl);
  handle('dl:show', id => downloads.show(id), dl);
  handle('dl:folder', () => downloads.folder(), dl);
  // Right-click menu for a row of the Downloads panel (the panel names the row by id only).
  handle('dl:copylink', id => { const r = downloads.linkOf(String(id)); clipboard.writeText(r.url); return { partial: r.partial }; }, dl);
  handle('dl:rename', (id, name) => downloads.renameDetailed(String(id), String(name)), dl);
  handle('dl:swapnames', (id, name) => downloads.swapNames(String(id), String(name)), dl);
  handle('dl:revertnames', id => downloads.revertNames(String(id)), dl);
  handle('dl:extract', (id, o) => extractAndOpen(String(id), { deleteAfter: !!(o && o.deleteAfter) }), dl);
  handle('dl:trashzip', id => trashZipNow(String(id)), dl);
  handle('dl:zipfolder', async id => {   // v64: zip a folder row again, next to the folder
    const r = downloads.items.get(String(id)); if (!r) return null;
    notify(`Zipping ${r.name}…`);
    try { const out = await downloads.zipFolder(String(id)); notify(`Zipped ${out.files} file${out.files === 1 ? '' : 's'} into ${out.name}. The folder is unchanged.`); return out; }
    catch (e) { notify(`Could not zip ${r.name}: ${e.message}`); return null; }
  }, dl);
  // v66: the folder explorer in the Downloads panel. It is bound to the one folder opened from a Downloads row; the panel names things only by a
  // path inside it, and src/explorer.js re-checks every one against the real folder (links followed) before reading or handing anything over.
  let exRoot = null;
  const exReal = rel => { if (!exRoot) throw new Error('No folder is open in the explorer.'); return Explorer.resolveIn(exRoot.real, rel); };
  handle('ex:open', id => {
    const r = downloads.items.get(String(id));
    const dir = r && (r.isDir ? r.path : r.extractedDir && fs.existsSync(r.extractedDir) ? r.extractedDir : null);   // v77: also a zip's extracted folder
    if (!r || r.state !== 'completed' || !dir) throw new Error('Only a finished folder can be explored.');
    const name = r.isDir ? r.name : path.basename(dir);
    exRoot = { id: r.id, real: Explorer.openRoot(dir), name };
    return { name, ...Explorer.list(exRoot.real, '') };
  }, dl);
  handle('ex:close', () => { exRoot = null; }, dl);
  handle('ex:list', (rel, off) => { if (!exRoot) throw new Error('No folder is open in the explorer.'); return Explorer.list(exRoot.real, String(rel || ''), Number(off) || 0); }, dl);
  handle('ex:view', rel => { exReal(rel); return Explorer.view(exRoot.real, String(rel)); }, dl);
  const exLaunch = async f => {   // like a download row: programs and scripts are shown in their folder, never run from here
    if (RISKY.test(f)) { shell.showItemInFolder(f); return 'revealed'; }
    const err = await shell.openPath(f); if (err) throw new Error(err); return 'opened';
  };
  handle('ex:launch', rel => exLaunch(exReal(rel)), dl);
  // v67: an HTML file opens as a page in a NEW website tab (its own, empty session). It is served read-only from the explored folder on the loopback address (src/localsite.js).
  const exOpenHtml = async rel => {
    const f = exReal(rel); if (!/\.html?$/i.test(f)) throw new Error('That is not an HTML file.');
    // v75: the original.html of a saved site is served as that site's own page
    const dir = path.dirname(f), saved = path.basename(f) === 'original.html' && fs.existsSync(path.join(dir, 'site.json'));
    const url = saved ? await localSite.siteUrl(dir) : await localSite.urlFor(exRoot.real, String(rel));
    await actions.addWorkspace(path.basename(f).slice(0, 40), url, { fresh: true });
  };
  handle('ex:openhtml', rel => exOpenHtml(String(rel)), dl);
  handle('ex:rename', (rel, name) => { exReal(rel); return Explorer.rename(exRoot.real, String(rel), name); }, dl);
  handle('ex:show', rel => { shell.showItemInFolder(exReal(rel)); }, dl);
  const startFileDrag = paths => {
    let icon = nativeImage.createFromPath(APP_ICON); if (!icon.isEmpty()) icon = icon.resize({ width: 32, height: 32 });
    try { panel.webContents.startDrag(paths.length > 1 ? { files: paths, file: paths[0], icon } : { file: paths[0], icon }); } finally { setGrab(false); }
  };
  handle('ex:drag', rels => {   // files and (v71) folders; several at once when several are selected
    if (!exRoot) throw new Error('No folder is open in the explorer.');
    startFileDrag(Explorer.dragPaths(exRoot.real, (Array.isArray(rels) ? rels : [rels]).map(String)));
  }, dl);
  // v72: zip a folder of the explorer, next to it. Nothing is overwritten.
  const exZip = async rel => {
    const dir = exReal(rel); if (!rel || !fs.statSync(dir).isDirectory()) throw new Error('That is not a folder.');
    // v75: the zip takes the folder's place. The folder goes to the bin only when everything in it is in the zip.
    const links = Explorer.links(dir), out = await zipDir(dir, path.dirname(dir)), name = path.basename(out.path);
    if (links) return { name, kept: `it holds ${links} link${links === 1 ? '' : 's'} that a zip leaves out` };
    try { await shell.trashItem(dir); } catch (e) { return { name, kept: 'it could not be moved to the bin' }; }
    return { name, kept: '' };
  };
  // v75: Delete in the explorer. Always asks first; items go to the bin. A link is deleted itself, never what it points to.
  const exDelete = async rels => {
    const list = [...new Set((Array.isArray(rels) ? rels : []).map(String))].slice(0, 1000).map(rel => {
      const parts = rel.split('/'), name = parts.pop();
      if (!name || name === '.' || name === '..' || name.includes('\\')) throw new Error('That cannot be deleted.');
      const full = path.join(exReal(parts.join('/')), name); fs.lstatSync(full); return { name, full };
    });
    if (!list.length) return { deleted: 0 };
    const what = list.length === 1 ? `“${list[0].name}”` : `${list.length} items`;
    const ask = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Delete', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true, message: `Delete ${what}?`, detail: 'It goes to the Recycle Bin / Trash, where you can get it back.' });
    if (ask.response !== 0) return { deleted: 0 };
    let deleted = 0; const failed = [];
    for (const x of list) { try { await shell.trashItem(x.full); deleted++; } catch { failed.push(x.name); } }
    return { deleted, failed };
  };
  const exNote = r => !r.deleted && !(r.failed && r.failed.length) ? '' : r.failed.length ? `Could not delete: ${r.failed.slice(0, 3).join(', ')}.` : `Moved ${r.deleted} item${r.deleted === 1 ? '' : 's'} to the bin.`;
  const zipNote = r => r.kept ? `Made ${r.name}. The folder was kept, because ${r.kept}.` : `Replaced the folder with ${r.name}. The folder is in the bin.`;
  handle('ex:zip', async rel => zipNote(await exZip(String(rel))), dl);
  handle('ex:delete', async rels => exNote(await exDelete(rels)), dl);
  handle('ex:files', rel => { exReal(rel); return Explorer.filesUnder(exRoot.real, String(rel)); }, dl);
  handle('ex:copy', (what, rel, text) => {
    if (what === 'text') { clipboard.writeText(String(text || '').slice(0, 2e6)); return {}; }
    const f = exReal(rel);
    if (what === 'path') { clipboard.writeText(f); return {}; }
    if (what === 'all') { clipboard.writeText(Explorer.textContent(exRoot.real, String(rel))); return {}; }   // v68: the whole file
    throw new Error('Unknown copy request.');
  }, dl);
  handle('ex:menu', (rel, selected) => {
    const many = Array.isArray(selected) && selected.length > 1 && selected.includes(rel) ? selected.map(String) : [String(rel)];
    const f = exReal(rel), isFile = fs.statSync(f).isFile();
    const src = downloads.items.get(exRoot.id);
    Menu.buildFromTemplate([
      ...(isFile ? [{ label: 'Open in the system app', click: () => exLaunch(f).catch(() => {}) },
        { label: 'View here (text or picture)', click: () => tellPanel('ex-view', String(rel)) },
        ...(/\.html?$/i.test(f) ? [{ label: 'Open in a new tab', click: () => exOpenHtml(String(rel)).catch(e => notify(e.message)) }] : [])] : []),
      ...(isFile ? [] : [{ label: 'Zip folder', click: () => exZip(String(rel)).then(r => tellPanel('ex-changed', zipNote(r)), e => tellPanel('side-note', e.message)) }]),
      ...(isFile ? [] : [{ label: 'Select all files inside', click: () => tellPanel('ex-loose', String(rel)) }]),
      ...(isFile && Explorer.isText(f) ? [{ label: 'Copy contents', click: () => {
        try { clipboard.writeText(Explorer.textContent(exRoot.real, String(rel))); tellPanel('side-note', 'Copied the text.'); }
        catch (e) { tellPanel('side-note', e.message); }
      } }] : []),
      { label: 'Rename…', click: () => tellPanel('ex-rename', String(rel)) },
      { label: many.length > 1 ? `Delete ${many.length} items…` : 'Delete…', click: () => exDelete(many).then(r => tellPanel('ex-changed', exNote(r)), e => tellPanel('side-note', e.message)) },
      { label: 'Copy path', click: () => clipboard.writeText(f) },
      { label: 'Show in folder', click: () => shell.showItemInFolder(f) },
      ...(src ? sourceItems(src) : []),
    ]).popup({ window: win });
  }, dl);
  handle('dl:menu', id => {
    id = String(id); const r = downloads.items.get(id); if (!r) return;
    const done = r.state === 'completed', usable = done && !r.missing, running = r.state === 'progressing';
    let hasLink = true; try { downloads.linkOf(id); } catch { hasLink = false; }
    const tell = m => { if (panel && !panel.webContents.isDestroyed()) panel.webContents.send('side-note', m); };
    const tpl = [
      ...(r.isDir ? [{ label: 'Explore here', enabled: usable, click: () => tellPanel('dl-explore', id) },
        { label: 'Open in the system file manager', enabled: usable, click: () => downloads.open(id).catch(err => tell(err.message)) }]
        : [{ label: 'Open', enabled: usable, click: () => downloads.open(id).catch(err => tell(err.message)) }]),
      ...(isZip(r.name) && done ? [{ label: r.extractedDir && fs.existsSync(r.extractedDir) ? 'Open extracted folder' : 'Extract', enabled: usable && !r.extracting, click: () => extractAndOpen(id) },
        { label: `Extract and delete zip (to ${binName})`, enabled: usable && !r.extracting, click: () => extractAndOpen(id, { deleteAfter: true }) },
        ...(r.extractedDir && fs.existsSync(r.extractedDir) ? [{ label: `Delete zip (to ${binName})`, enabled: usable, click: () => trashZipNow(id) }] : [])] : []),
      { label: 'Show in folder', enabled: done, click: () => downloads.show(id) },
      { label: 'Rename…', enabled: usable && !r.extracting, click: () => renameInPanel(id) },
      { type: 'separator' },
      { label: 'Copy download link', enabled: hasLink, click: () => { try { const l = downloads.linkOf(id); clipboard.writeText(l.url); tell(l.partial ? 'Copied the link without its query part. The full link is only kept until the app closes.' : 'Download link copied.'); } catch (err) { tell(err.message); } } },
      { type: 'separator' },
      ...(running ? [{ label: 'Open when complete', type: 'checkbox', checked: !!r.openWhenDone, click: () => downloads.setOpenWhenDone(id, !r.openWhenDone) }, { label: r.paused ? 'Resume' : 'Pause', click: () => (r.paused ? downloads.resume(id) : downloads.pause(id)) }, { label: 'Cancel download', click: () => downloads.cancel(id) }]
        : [{ label: 'Remove from list', click: () => downloads.remove(id) },
           { label: `Delete file (to ${binName})`, enabled: done && !r.extracting, click: () => downloads.deleteFile(id).then(n => notify(`Moved ${n} to ${binName}.`)).catch(e => notify(e.message)) }]),
      ...sourceItems(r),
    ];
    Menu.buildFromTemplate(tpl).popup({ window: win });
  }, dl);
  // Show one saved password, for a few seconds, after the system has just verified the person. It never travels in the state.
  const revealLimit = reveal.limiter();
  handle('pm:reveal', async id => {
    if (!vault.available) throw new Error('Secure storage is not available on this computer.');
    const sec = vault.secret(String(id)); if (!sec) throw new Error('That saved login is no longer there.');
    if (!revealLimit()) throw new Error('Too many passwords shown in a minute. Wait a little and try again.');
    const r = await reveal.authorize({ platform: process.platform, helloVerify: hello.verify, helloDescribe: hello.describe,
      canTouchId: () => { try { return !!systemPreferences.canPromptTouchID(); } catch { return false; } }, touchId: m => systemPreferences.promptTouchID(m) },
      `Show the saved password for ${hostOf(sec.origin).replace(/^www\./, '')}`);
    if (!r.ok) throw new Error(r.error);
    log('password-viewed');   // never the password, the site or the user name
    return { id: sec.id, password: sec.password, seconds: reveal.SHOW_SECONDS };
  }, dl);
  handle('dl:choose', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose the download folder', defaultPath: downloadDir(), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    setDownloadDir(r.filePaths[0]); return r.filePaths[0];
  });
}

// Exactly one waiting session per website. Older versions could leave several; extra empty ones are discarded.
async function normalizePending() {
  for (const ws of store.workspaces) {
    const pend = store.sessionsOf(ws.id).filter(x => x.status === 'pending');
    const keep = pend.find(x => x.id === ws.lastSessionId) || pend[0];
    for (const x of pend) if (x !== keep) { await deleteSessionData(x); store.removeSession(x.id); }
    if (!keep) store.addSession(ws.id);
  }
}

// After a restart, sessions that were signed in to Google before the account list existed are picked up too,
// so the chooser lists every Google account known to the app.
async function reconcileGoogle() {
  for (const s of [...store.data.sessions]) {
    if (s.status !== 'assigned' || s.googleId) continue;
    try { if (await sg.hasGoogleLogin(session.fromPartition(partitionOf(s)), googleSuffixes)) await syncGoogle(s.id); } catch { /* best effort */ }
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 480, title: 'Session Browser',
    icon: winIcon(),
    // Tabs live in the title bar, like Chrome: no native title bar, the system min/max/close buttons float over the tab strip.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 14 } }
      : { titleBarOverlay: { color: appearance().vars['--chrome'], symbolColor: appearance().vars['--ink'], height: 42 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.on('resize', layout);
  win.on('close', e => { if (!quitting && !confirmClose()) e.preventDefault(); });   // v78: ask first
  win.on('session-end', () => { closeConfirmed = true; });   // Windows is shutting down: do not hold it up
  win.removeMenu();
  nativeTheme.on('updated', () => { applyTitleBarTheme(); push(); });
  win.webContents.on('context-menu', (_e, params) => { if (params.isEditable || params.selectionText) showContextMenu(win.webContents, { ...params, linkURL: '', mediaType: 'none' }, { page: false }); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('did-fail-load', (_e, code, desc) => bootLog(`ui load failed ${code} ${desc}`));
  win.webContents.on('preload-error', (_e, p, err) => bootLog('preload error ' + (err && err.message)));
  win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });
  win.loadFile(path.join(__dirname, 'ui', 'index.html')).catch(err => bootLog('loadFile ' + err.message));
  win.webContents.once('did-finish-load', async () => {
    await normalizePending();
    const cur = currentSession(); if (cur) ensureView(cur);
    layout(); push(); sendDownloads();
    reconcileGoogle();
    refreshAllLogins(); setInterval(refreshAllLogins, 60 * 1000).unref?.();
  });
}

// v78: closing the app asks first. What would be interrupted is named. (In the test run it only asks when a test says so.)
let closeConfirmed = false;
function confirmClose() {
  if (closeConfirmed || !win || win.isDestroyed() || (process.env.SB_TEST === '1' && !global.__askClose)) return true;
  const lost = [];
  if (downloads && [...downloads.items.values()].some(d => d.state === 'progressing')) lost.push('Downloads still running will stop.');
  if (liveSave) lost.push('The site capture will not be saved.');
  else if (traffic.state().on) lost.push('The site recording will be lost.');
  if (store.data.sessions.some(s => s.task && s.task.schedule && s.task.schedule.enabled && s.task.steps.length)) lost.push('Timed actions only run while the app is open.');
  const pick = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Close', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true, title: 'Session Browser', message: 'Close Session Browser?', ...(lost.length ? { detail: lost.join('\n') } : {}) });
  closeConfirmed = pick === 0;
  return closeConfirmed;
}
if (!app.requestSingleInstanceLock()) { app.quit(); } else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    try {
      bootLog('starting');
    store = new Store(path.join(app.getPath('userData'), 'session-browser.json'));
    if (store.recovered) log('metadata-recovered');
    vault = new Vault(path.join(app.getPath('userData'), 'vault.json'), safeStorage);
    { const n = vault.purgeAnonymous(); if (n) setTimeout(() => notify(`Removed ${n} saved password${n > 1 ? 's' : ''} that had no username (they could not be told apart). Sign in again to save them.`), 3000); }
    downloads = new DownloadManager({ store, dir: downloadDir(), shell, sourceOf: wc => { for (const [sid, v] of views) if (v.webContents === wc) return { sessionId: sid, page: wc.getURL() }; return null; } });   // v67: which account's page a download started from
    downloads.on('change', sendDownloads);
    downloads.on('maxspeed', () => push());
    // Balloons for downloads. When a download starts: "Open when complete". When it finishes: "Open" and "Show in folder".
    // (If another box is busy, or no page is showing, the plain notice is used instead, without buttons.)
    const dlBalloon = (r, title, buttons, ttl, fallback) => {
      // Shown whenever the window is up (even with Settings open, and even with no page showing). Not shown only while a save-password offer
      // is waiting for an answer; then it is tried again for a few seconds. What happened is written to startup-error.log in the app's data folder.
      const tryShow = (left) => {
        const up = !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
        if (up && showToast({ kind: 'download', id: require('crypto').randomUUID(), dlId: r.id, ttl, title, body: String(r.name).slice(0, 200), buttons })) return;
        bootLog(`download balloon not shown (${title}): window ${up ? 'up' : 'not showing'}, other box: ${toastCur ? toastCur.kind : 'none'}`);
        if (left > 0 && up) setTimeout(() => tryShow(left - 1), 2000); else notify(fallback);
      };
      tryShow(4);
    };
    downloads.on('started', r => dlBalloon(r, 'Downloading', [{ id: 'openwhen', label: isZip(r.name) ? 'Extract when complete' : 'Open when complete', icon: isZip(r.name) ? 'zip' : 'open', primary: true }], 9000, `Downloading ${r.name}`));
    downloads.on('done', r => {
      if (r.state === 'completed') {
        if (r.openWhenDone && isZip(r.name)) { if (toastCur && toastCur.kind === 'download') closeToast(); extractAndOpen(r.id); return; }
        if (r.openWhenDone) {   // asked for when it started: open it now (programs are shown in their folder, never run)
          downloads.open(r.id).then(how => notify(how === 'revealed' ? `Downloaded ${r.name}. Programs are shown in their folder, not run.` : `Opened ${r.name}`)).catch(e => notify(e.message));
          if (toastCur && toastCur.kind === 'download') closeToast();
          return;
        }
        dlBalloon(r, 'Download complete', [isZip(r.name) ? { id: 'extract', label: 'Extract', icon: 'zip', primary: true } : { id: 'open', label: 'Open', icon: 'open', primary: true }, isZip(r.name) ? { id: 'extractdel', label: 'Extract and delete the zip (to ' + binName + ')', icon: 'zipdel' } : { blank: true }, { id: 'show', label: 'Show in folder', icon: 'folder' }, { id: 'rename', label: 'Rename', icon: 'rename' }], 20000, `Downloaded ${r.name}`);
      } else if (r.state === 'interrupted') { if (toastCur && toastCur.kind === 'download') closeToast(); notify(`Download failed: ${r.name}`); }
    });
    if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
    else Menu.setApplicationMenu(null);   // no menu bar: everything is in the three-dot menu
    if (process.env.SB_TEST === '1') {
      global.__sb = { actions, store, views, snapshot, downloads, recState: () => rec && { shown: !!rec.shown, bounds: rec.view && rec.view.getBounds(), wc: rec.view && rec.view.webContents.id }, recWc: () => rec && rec.view && rec.view.webContents, panelWc: () => panel && panel.webContents, miniState: () => mini && { shown: mini.shown, bounds: mini.view && mini.view.getBounds(), right: mini.right }, miniWc: () => mini && mini.view.webContents, toggleConsole: () => toggleConsole(), devState: () => dev && { sid: dev.sid, ok: dev.ok, railUrl: dev.rail.webContents.getURL(), host: !!dev.host, hostBounds: dev.host && dev.host.getBounds(), railBounds: dev.rail.getBounds() }, devRail: () => dev && dev.rail.webContents, devHost: () => dev && dev.host && dev.host.webContents, win: () => win,
        destroyView: id => destroyView(id), mouse: (x, y) => { const nb = notesView && notesView.getVisible() ? notesView.getBounds() : null; const inN = nb && x >= nb.x && x < nb.x + nb.width && y >= nb.y && y < nb.y + nb.height; const wc = inN ? notesView.webContents : win.webContents, ox = inN ? nb.x : 0, oy = inN ? nb.y : 0; wc.sendInputEvent({ type: 'mouseMove', x: x - ox, y: y - oy }); return inN; }, notesState: () => notesView ? { b: notesView.getBounds(), vis: notesView.getVisible(), H: notesH, over: notesOver, for: notesFor, win: win.getContentSize(), top: TOP_H } : null, notesJs: c => notesView.webContents.executeJavaScript(c), setGoogleSuffixes: x => { googleSuffixes = x; }, setGoogleInfoUrl: x => { googleInfoUrl = x; }, syncGoogle: id => syncGoogle(id), baselineReady: id => baselines.get(id) instanceof Map,
        exec: (id, code) => views.get(id).webContents.executeJavaScript(code),
        go: async (id, url) => {   // retries when a concurrent load aborts this one (ERR_ABORTED)
          for (let i = 0; ; i++) {
            try { return await views.get(id).webContents.loadURL(url); }
            catch (e) { if (i >= 4 || !/ERR_ABORTED|\(-3\)/.test(e.message + e.code)) throw e; await new Promise(r => setTimeout(r, 250)); }
          }
        } };
    }
    wireIpc(); createWindow();
      bootLog('window created');
    } catch (err) {
      bootLog('startup failed ' + (err && err.stack || err));
      dialog.showErrorBox('Session Browser could not start', String(err && err.message || err));
      app.exit(1);
    }
  });
  app.on('window-all-closed', () => app.quit());
  // Make sure cookies and storage reach disk before exit so logins survive a restart.
  app.on('before-quit', e => {
    if (quitting) return;
    if (!confirmClose()) return void e.preventDefault();   // v78
    e.preventDefault(); quitting = true;
    try { noteViewing(); if (lastViewing) saveViewed(lastViewing); } catch { /* never block quitting */ }
    const parts = store ? [...store.data.sessions.map(partitionOf), ...store.data.googleAccounts.map(g => 'persist:' + g.partition)] : [];
    const jobs = parts.map(async p => {
      const ses = session.fromPartition(p);
      await ses.cookies.flushStore(); await ses.flushStorageData();
    });
    // Never hang on exit: a lingering invisible process would hold the single-instance lock and block the next launch.
    const bail = setTimeout(() => app.exit(0), 4000);
    Promise.allSettled(jobs).then(() => { clearTimeout(bail); app.quit(); });
  });
}
