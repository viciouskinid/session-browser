'use strict';
// Metadata only: workspace labels, session labels, partition names, last path.
// Never passwords, cookies, tokens, page titles or URL query strings.
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

function isHttp(u) { try { const p = new URL(u).protocol; return p === 'http:' || p === 'https:'; } catch { return false; } }

const Engines = require('./ui/engines.js');
const Lookup = require('./ui/lookup.js');
const Alarm = require('./ui/alarm.js');
const Tasks = require('./ui/tasks.js');
const scope = require('./sitescope');
// Words typed instead of an address go to the chosen search engine. searchUrl is that engine's template (see engines.js).
function normalizeUrl(input, { strict = false, searchUrl = null } = {}) {
  const s = String(input || '').trim();
  if (!s) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z0-9.-]+:\d+/i.test(s);
  if (hasScheme) { return isHttp(s) ? new URL(s).toString() : null; }
  const looksLikeHost = !/\s/.test(s) && (/^localhost(:\d+)?([/?#]|$)/i.test(s) || /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(s));
  if (looksLikeHost) {
    const local = /^(localhost|127\.|\d+\.\d+\.\d+\.\d+)/i.test(s);
    try { return new URL((local ? 'http://' : 'https://') + s).toString(); } catch { return null; }
  }
  return strict ? null : Engines.searchUrl(searchUrl || Engines.template(null), s);
}

// Persist origin + path only. Query strings and fragments can carry tokens.
function persistedUrl(u) {
  try { const x = new URL(u); return (x.protocol === 'http:' || x.protocol === 'https:') ? x.origin + x.pathname : null; } catch { return null; }
}

// Notes on an account: a list of free-text notes, in the order the person arranged them.
const NOTE_MAX = 2000, NOTES_PER_ACCOUNT = 200;
const cleanNote = t => String(t == null ? '' : t).replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTE_MAX);

const SPELL_LOG_MAX = 1000;
function cleanSpellLog(l) {
  const t = v => (typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60) : '');
  return (Array.isArray(l) ? l : []).map(e => e && Number.isFinite(e.at) && t(e.from) && t(e.to) ? { at: e.at, from: t(e.from), to: t(e.to), how: ['menu', 'hover', 'double-click'].includes(e.how) ? e.how : 'menu', account: t(e.account) } : null).filter(Boolean).slice(0, SPELL_LOG_MAX);
}
class Store {
  constructor(file) { this.file = file; this.recovered = false; this.data = this._load(); }
  _empty() { return { version: 1, workspaces: [], sessions: [], googleAccounts: [], downloads: [], history: [], ui: { activeWorkspaceId: null, sidebarOpen: true, theme: 'system', homeUrl: '' } }; }
  _load() {
    let raw;
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return this._empty(); raw = null; }
    try {
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.workspaces) || !Array.isArray(d.sessions)) throw new Error('shape');
      d.ui = d.ui || { activeWorkspaceId: null };
      d.ui.theme = d.ui.theme || 'system';
      d.ui.homeUrl = d.ui.homeUrl || '';
      d.googleAccounts = d.googleAccounts || [];
      for (const g of d.googleAccounts) g.provider = g.provider || 'google';   // 'googleAccounts' now holds saved sessions of any provider
      d.downloads = Array.isArray(d.downloads) ? d.downloads : [];
      { const m = d.ui.maxDownloadSpeed;   // the peak speed record: drop anything that is not a plain record
        if (!(m && Number.isFinite(m.bps) && m.bps > 0 && Number.isFinite(m.at))) delete d.ui.maxDownloadSpeed;
        else d.ui.maxDownloadSpeed = { bps: m.bps, at: m.at, name: String(m.name || '').slice(0, 150) }; }
      if (d.ui.searchEngine !== undefined && d.ui.searchEngine !== 'custom' && !Engines.byId(d.ui.searchEngine)) delete d.ui.searchEngine;
      if (d.ui.synonymSource !== undefined) { if (d.ui.dictionarySource === undefined) d.ui.dictionarySource = d.ui.synonymSource; delete d.ui.synonymSource; }   // the setting's old name (v27)
      if (d.ui.dictionarySource !== undefined && !Lookup.valid(d.ui.dictionarySource)) delete d.ui.dictionarySource;   // a damaged file falls back to the default
      d.history = Array.isArray(d.history) ? d.history : [];
      d.spellLog = cleanSpellLog(d.spellLog);
      // Notes: an account used to have ONE note (s.note). It becomes the first item of its list of notes. The old field is left untouched.
      for (const s of d.sessions) {
        if (s.task !== undefined) { const t = Tasks.normalizeTask(s.task); if (t) s.task = t; else delete s.task; }   // timed actions (v38): anything invalid is dropped
        if (s.alarm !== undefined) { const a = Alarm.normalize(s.alarm); if (a) s.alarm = a; else delete s.alarm; }   // alarm and colour (v35): anything invalid is dropped
        if (!Array.isArray(s.notes)) s.notes = cleanNote(s.note) ? [{ id: randomUUID(), text: cleanNote(s.note), at: Number.isFinite(s.createdAt) ? s.createdAt : Date.now() }] : [];
        else s.notes = s.notes.filter(n => n && typeof n.text === 'string' && cleanNote(n.text)).slice(0, NOTES_PER_ACCOUNT)
          .map(n => ({ id: String(n.id || randomUUID()), text: cleanNote(n.text), at: Number.isFinite(n.at) ? n.at : Date.now(), ...(typeof n.link === 'string' && isHttp(n.link) ? { link: n.link.slice(0, 2000) } : {}), ...(n.hidden === true ? { hidden: true } : {}) }));
      }
      return d;
    } catch {
      try { fs.renameSync(this.file, `${this.file}.corrupt-${Date.now()}`); } catch {}
      this.recovered = true;
      return this._empty();
    }
  }
  _save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
  // Open websites only. A website closed while it had accounts stays in the data (closed: true) with those accounts, until it is opened again.
  get workspaces() { return this.data.workspaces.filter(w => !w.closed).sort((a, b) => a.sortOrder - b.sortOrder); }
  workspace(id) { return this.data.workspaces.find(w => w.id === id) || null; }
  session(id) { return this.data.sessions.find(s => s.id === id) || null; }
  sessionsOf(wsId) {
    return this.data.sessions.filter(s => s.workspaceId === wsId)
      .sort((a, b) => (a.sortOrder - b.sortOrder) || (a.createdAt - b.createdAt));
  }
  get activeWorkspaceId() { return this.data.ui.activeWorkspaceId; }
  addWorkspace(label, startUrl) {
    const ws = { id: randomUUID(), label: String(label).trim().slice(0, 40), startUrl,
      sortOrder: Math.max(0, ...this.data.workspaces.map(w => w.sortOrder)) + 1, lastSessionId: null };
    this.data.workspaces.push(ws); this._save(); return ws;
  }
  // ---- Alarm & highlight of an account (see ui/alarm.js). null removes it.
  setAlarm(id, alarm) {
    const s = this.session(id); if (!s) throw new Error('That account no longer exists.');
    const a = Alarm.normalize(alarm);
    if (a) s.alarm = a; else delete s.alarm;
    this._save(); return a;
  }
  // ---- Timed actions of an account (see ui/tasks.js). null removes them. The schedule is saved "armed": the moment just passed counts as handled.
  setTask(id, task, now = Date.now()) {
    const s = this.session(id); if (!s) throw new Error('That account no longer exists.');
    const t = Tasks.normalizeTask(task);
    const old = s.task && s.task.schedule, strip = x => JSON.stringify({ ...x, lastKey: '' });
    if (t && t.schedule) t.schedule = old && strip(old) === strip(t.schedule) ? { ...t.schedule, lastKey: old.lastKey } : Tasks.arm(t.schedule, now);   // only a changed schedule is armed again
    if (t) s.task = t; else delete s.task;
    this._save(); return t;
  }
  // ---- Spelling corrections (v48): what a word was and what it became, newest first. Kept on this computer; Settings can export or clear it.
  spellLogList() { return (this.data.spellLog || []).map(e => ({ ...e })); }
  logSpell(e) { const x = cleanSpellLog([e])[0]; if (!x) return null; this.data.spellLog = cleanSpellLog([x, ...(this.data.spellLog || [])]); this._save(); return x; }
  clearSpellLog() { this.data.spellLog = []; this._save(); }
  setScheduleKey(id, key) { const s = this.session(id); if (!s || !s.task || !s.task.schedule) return; s.task.schedule.lastKey = String(key).slice(0, 24); this._save(); }
  recordRun(id, entry) { const s = this.session(id); if (!s || !s.task) return; s.task.log = Tasks.pushLog(s.task.log, entry); this._save(); }
  // ---- State change watch of an account (v53): { on, kind: appears|disappears|changes, loc, run, message, alarm, color, keep }. null removes it.
  setWatch(id, w) {
    const s = this.session(id); if (!s) throw new Error('That account no longer exists.');
    if (!w) { delete s.watch; this._save(); return null; }
    const loc = w.loc && typeof w.loc === 'object' ? Object.fromEntries(['text', 'css', 'label', 'id', 'tag', 'placeholder', 'name', 'role'].filter(k => typeof w.loc[k] === 'string' && w.loc[k].trim()).map(k => [k, w.loc[k].trim().slice(0, 300)])) : {};
    if (!Object.keys(loc).length) throw new Error('Say which element to watch for.');
    const color = typeof w.color === 'string' && /^#[0-9a-f]{6}$/i.test(w.color) ? w.color.toLowerCase() : null;
    const t = { on: w.on !== false, kind: ['appears', 'disappears', 'changes'].includes(w.kind) ? w.kind : 'appears', loc, run: w.run === true, message: w.message !== false, alarm: w.alarm === true, color, keep: w.keep === true, ...(s.watch && s.watch.lastFired ? { lastFired: s.watch.lastFired } : {}) };
    if (!t.run && !t.message && !t.alarm && !t.color) throw new Error('Choose at least one action.');
    if (t.run && !(s.task && s.task.steps && s.task.steps.length)) throw new Error('This account has no timed action steps to run. Add them in Timed actions first, or untick "Run the timed action".');
    s.watch = t; this._save(); return { ...t };
  }
  // ---- Notes (see NOTE_MAX). An account's notes live in its session record, so they are removed with the account.
  notesOf(id) { const s = this.session(id); return s ? (s.notes || []).map(n => ({ ...n })) : []; }
  addNote(id, text) {
    const s = this.session(id); if (!s) throw new Error('That account no longer exists.');
    if (!s.notes) s.notes = [];
    const t = cleanNote(text); if (!t) throw new Error('Type a note first.');
    if (s.notes.length >= NOTES_PER_ACCOUNT) throw new Error(`An account can hold ${NOTES_PER_ACCOUNT} notes.`);
    const n = { id: randomUUID(), text: t, at: Date.now() }; s.notes.unshift(n); this._save(); return { ...n };   // newest first (v57)
  }
  editNote(id, noteId, text) {
    const s = this.session(id); const n = s && (s.notes || []).find(x => x.id === noteId); if (!n) throw new Error('That note no longer exists.');
    const t = cleanNote(text); if (!t) throw new Error('A note cannot be empty. Delete it instead.');
    n.text = t; this._save(); return { ...n };
  }
  // A note can carry one link, and only to the account's own website (same site as the tab's address). null or '' removes it.
  setNoteLink(id, noteId, link) {
    const s = this.session(id); const n = s && (s.notes || []).find(x => x.id === noteId); if (!n) throw new Error('That note no longer exists.');
    if (link == null || String(link).trim() === '') { delete n.link; this._save(); return { ...n }; }
    const ws = this.workspace(s.workspaceId); let raw = String(link).trim();
    if (ws && raw.startsWith('/') && !raw.startsWith('//')) { try { raw = new URL(raw, ws.startUrl).href; } catch { /* checked below */ } }   // "/billing" means this website's /billing
    const u = normalizeUrl(raw, { strict: true });
    if (!u) throw new Error('Enter a web address (http or https).');
    if (!ws || !scope.sameSite(ws.startUrl, u)) {
      let host = ''; try { host = new URL(ws.startUrl).host.replace(/^www\./, ''); } catch { /* no address yet */ }
      throw new Error(host ? `The link must be on ${host}.` : 'This website has no address yet, so a link cannot be checked.');
    }
    if (u.length > 2000) throw new Error('That link is too long.');
    n.link = u; this._save(); return { ...n };
  }
  // v53: a hidden note is not shown in the hover window; it stays in the All notes tab (shown there when "Include hidden notes" is on).
  setNoteHidden(id, noteId, hidden) {
    const s = this.session(id); const n = s && (s.notes || []).find(x => x.id === noteId); if (!n) throw new Error('That note no longer exists.');
    if (hidden === true) n.hidden = true; else delete n.hidden;
    this._save(); return { ...n };
  }
  // The first note of an account whose link is this page (ignoring # and a trailing /), for the "save this page as a note" button.
  noteForPage(id, url) {
    const s = this.session(id); if (!s || !url) return null;
    const f = u => { try { const x = new URL(u); x.hash = ''; return x.origin + x.pathname.replace(/\/+$/, '') + x.search; } catch { return null; } }, want = f(url);
    const n = want && (s.notes || []).find(x => x.link && f(x.link) === want); return n ? { ...n } : null;
  }
  removeNote(id, noteId) {
    const s = this.session(id); const i = s ? (s.notes || []).findIndex(x => x.id === noteId) : -1; if (i < 0) throw new Error('That note no longer exists.');
    const [n] = s.notes.splice(i, 1); this._save(); return { note: { ...n }, index: i };
  }
  restoreNote(id, note, index) {   // undo of a delete: the note goes back where it was
    const s = this.session(id); if (!s) throw new Error('That account no longer exists.');
    if (!s.notes) s.notes = [];
    const t = cleanNote(note && note.text); if (!t || s.notes.length >= NOTES_PER_ACCOUNT || s.notes.some(x => x.id === note.id)) throw new Error('That note cannot be restored.');
    const n = { id: String(note.id || randomUUID()), text: t, at: Number.isFinite(note.at) ? note.at : Date.now(), ...(typeof note.link === 'string' && isHttp(note.link) ? { link: note.link.slice(0, 2000) } : {}), ...(note.hidden === true ? { hidden: true } : {}) };
    s.notes.splice(Math.max(0, Math.min(Number(index) || 0, s.notes.length)), 0, n); this._save(); return { ...n };
  }
  reorderNotes(id, ids) {   // ids are the notes that are shown (the hidden ones keep their places), in the new order
    const s = this.session(id); if (!s) throw new Error('That account no longer exists.');
    if (!s.notes) s.notes = [];
    const slots = []; s.notes.forEach((n, i) => { if (n.hidden !== true) slots.push(i); });
    if (!Array.isArray(ids) || ids.length !== slots.length || new Set(ids).size !== ids.length) throw new Error('The list of notes changed. Try again.');
    const by = new Map(s.notes.filter(n => n.hidden !== true).map(n => [n.id, n])); if (!ids.every(x => by.has(x))) throw new Error('The list of notes changed. Try again.');
    const next = s.notes.slice(); ids.forEach((x, k) => { next[slots[k]] = by.get(x); }); s.notes = next; this._save();
  }
  // Removes the history that belongs to an account. Visits made in a tab with no account (a waiting session) are only detached from it, so
  // the list of websites you visited stays complete. `all` forces removal of every match.
  _dropHistory(match, all = false) {
    const accounts = new Set(this.data.sessions.filter(x => x.status === 'assigned').map(x => x.id));
    this.data.history = this.data.history.filter(h => {
      if (!match(h)) return true;
      if (all || accounts.has(h.sessionId)) return false;
      h.sessionId = null; h.workspaceId = null; return true;
    });
  }
  // Closing a website tab keeps its signed-in accounts, so adding the site again brings them back. Returns the sessions that were
  // dropped (the empty Unassigned one) so the caller can delete their data. A website with no account is simply removed.
  closeWorkspace(id) {
    const ws = this.workspace(id); if (!ws) return [];
    const kept = this.sessionsOf(id).filter(x => x.status === 'assigned');
    if (!kept.length) return this.removeWorkspace(id);
    const drop = this.sessionsOf(id).filter(x => x.status !== 'assigned');
    this.data.sessions = this.data.sessions.filter(x => !drop.includes(x));
    ws.closed = true; ws.closedAt = Date.now();
    if (this.data.ui.activeWorkspaceId === id) this.data.ui.activeWorkspaceId = this.workspaces[0]?.id || null;
    this._save(); return drop;
  }
  findClosed(url) { return this.data.workspaces.find(w => w.closed && scope.sameSite(w.startUrl, url)) || null; }
  reopenWorkspace(id) {
    const ws = this.workspace(id); if (!ws) return null;
    delete ws.closed; delete ws.closedAt;
    ws.sortOrder = Math.max(0, ...this.data.workspaces.filter(w => w !== ws).map(w => w.sortOrder)) + 1;
    this._save(); return ws;
  }
  removeWorkspace(id) {
    const removed = this.sessionsOf(id);
    this._dropHistory(h => h.workspaceId === id);   // before the sessions go: it needs to know which were accounts
    this.data.sessions = this.data.sessions.filter(s => s.workspaceId !== id);
    this.data.workspaces = this.data.workspaces.filter(w => w.id !== id);
    if (this.data.ui.activeWorkspaceId === id) this.data.ui.activeWorkspaceId = this.workspaces[0]?.id || null;
    this._save(); return removed;
  }
  // Drag-and-drop tab order: put the website at position toIndex (0-based) of the tab strip.
  updateWorkspace(id, patch) { const w = this.workspace(id); if (w) { Object.assign(w, patch); this._save(); } return w; }
  moveWorkspace(id, toIndex) {
    const list = this.workspaces, from = list.findIndex(w => w.id === id);
    const to = Math.max(0, Math.min(list.length - 1, Number(toIndex)));
    if (from < 0 || !Number.isInteger(to) || from === to) return null;
    const [moved] = list.splice(from, 1); list.splice(to, 0, moved);
    list.forEach((w, i) => { w.sortOrder = i + 1; });
    this._save(); return moved;
  }
  addSession(wsId) {
    const now = Date.now();
    const s = { id: randomUUID(), workspaceId: wsId, label: null, status: 'pending', partition: 'sb-' + randomUUID(),
      createdAt: now, lastUsedAt: now, lastUrl: null, sortOrder: 0, isPinned: false, notes: [] };
    this.data.sessions.push(s); this._save(); return s;
  }
  assign(id, label) {
    const s = this.session(id); if (!s) throw new Error('Session not found');
    const l = String(label || '').trim().slice(0, 40); if (!l) throw new Error('Enter a name for this account');
    s.label = l; s.status = 'assigned';
    s.sortOrder = Math.max(0, ...this.sessionsOf(s.workspaceId).filter(x => x.status === 'assigned').map(x => x.sortOrder)) + 1;
    this._save(); return s;
  }
  updateSession(id, patch) { const s = this.session(id); if (s) { Object.assign(s, patch); this._save(); } return s; }
  moveSession(id, dir) {
    const s = this.session(id);
    if (!s || s.status !== 'assigned') return null;
    const list = this.sessionsOf(s.workspaceId).filter(x => x.status === 'assigned');
    const idx = list.findIndex(x => x.id === id);
    if (idx < 0) return null;
    const target = dir === 'up' ? idx - 1 : dir === 'down' ? idx + 1 : -1;
    if (target < 0 || target >= list.length) return null;
    const [moved] = list.splice(idx, 1);
    list.splice(target, 0, moved);
    list.forEach((x, i) => { x.sortOrder = i + 1; });
    this._save();
    return s;
  }
  // Drag-and-drop order: put the account at position toIndex among its website's accounts.
  moveSessionTo(id, toIndex) {
    const s = this.session(id);
    if (!s || s.status !== 'assigned') return null;
    const list = this.sessionsOf(s.workspaceId).filter(x => x.status === 'assigned');
    const from = list.findIndex(x => x.id === id), to = Math.max(0, Math.min(list.length - 1, Number(toIndex)));
    if (from < 0 || !Number.isInteger(to) || from === to) return null;
    const [moved] = list.splice(from, 1); list.splice(to, 0, moved);
    list.forEach((x, i) => { x.sortOrder = i + 1; });
    this._save(); return s;
  }
  // Recent pages, per account. The address has no query or fragment (the caller passes the cleaned URL), so tokens never land here.
  touchHistory(sessionId, url, title = '') {
    // Every page opened in any tab is kept, whether or not the tab has an account (sessionId may even be gone later).
    const s = this.session(sessionId); if (!s || this.data.ui.saveHistory === false || !/^https?:\/\//i.test(String(url))) return null;
    title = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const h = this.data.history, i = h.findIndex(x => x.sessionId === sessionId && x.url === url);
    const now = Date.now();
    if (i >= 0) {
      const e = h[i];
      if (i === 0 && (!title || title === e.title) && now - e.at < 30000) return e;   // nothing new: no disk write
      if (title) e.title = title; e.at = now; h.splice(i, 1); h.unshift(e);
    } else h.unshift({ sessionId, workspaceId: s.workspaceId, url: String(url).slice(0, 500), title, at: now });
    if (h.length > 1000) h.length = 1000;
    this._save(); return h[0];
  }
  setHello(on) { this.data.ui.requireHello = !!on; this._save(); }
  clearHistory() { this.data.history = []; this._save(); }
  removeSession(id) {
    const s = this.session(id); if (!s) return null;
    this.data.sessions = this.data.sessions.filter(x => x.id !== id);
    this._dropHistory(h => h.sessionId === id, s.status === 'assigned');   // an account's pages go with it; a tab without an account keeps its visits
    const ws = this.workspace(s.workspaceId);
    if (ws && ws.lastSessionId === id) ws.lastSessionId = this.sessionsOf(ws.id)[0]?.id || null;
    this._save(); return s;
  }
  googleAccount(id) { return this.data.googleAccounts.find(x => x.id === id) || null; }
  findGoogleByEmail(email, exceptId) {
    const e = String(email || '').toLowerCase();
    return (e && this.data.googleAccounts.find(x => x.email === e && x.id !== exceptId)) || null;
  }
  addGoogle(label, email = null, provider = 'google') {
    const g = { id: randomUUID(), provider, label: String(label).trim().slice(0, 80), email: email ? String(email).toLowerCase() : null,
      partition: 'google-' + randomUUID(), signedIn: false, addedAt: Date.now() };
    this.data.googleAccounts.push(g); this._save(); return g;
  }
  updateGoogle(id, patch) { const g = this.googleAccount(id); if (g) { Object.assign(g, patch); this._save(); } return g; }
  removeGoogle(id) {
    this.data.googleAccounts = this.data.googleAccounts.filter(x => x.id !== id);
    for (const s of this.data.sessions) if (s.googleId === id) s.googleId = null;
    this._save();
  }
  // Download history: file name, saved path, source host, size, state, and the address WITHOUT its query or fragment (the part
  // that can carry tokens). The full address lives in memory only, for the current run.
  upsertDownload(rec) {
    const i = this.data.downloads.findIndex(d => d.id === rec.id);
    if (i >= 0) this.data.downloads[i] = rec; else this.data.downloads.unshift(rec);
    this.data.downloads = this.data.downloads.slice(0, 200); this._save();
  }
  removeDownload(id) { this.data.downloads = this.data.downloads.filter(d => d.id !== id); this._save(); }
  clearDownloads(keep) { this.data.downloads = this.data.downloads.filter(d => keep(d.id)); this._save(); }
  // The fastest download speed ever seen (bytes per second, smoothed by the download manager). Returns true if this is a new record.
  // save=false only updates memory (the manager flushes now and then, so a fast download does not write the file every half second).
  noteMaxSpeed(bps, name, at = Date.now(), { save = true } = {}) {
    const cur = this.data.ui.maxDownloadSpeed;
    if (!Number.isFinite(bps) || bps <= 0 || (cur && cur.bps >= bps)) return false;
    this.data.ui.maxDownloadSpeed = { bps: Math.round(bps), at, name: String(name || '').slice(0, 150) };
    if (save) this._save();
    return true;
  }
  flush() { this._save(); }
  setSidebar(open) { this.data.ui.sidebarOpen = !!open; this._save(); }
  // Appearance settings are validated here so a bad value (from the UI or a damaged file) can never reach a page as CSS.
  setSettings(patch) {
    const ui = this.data.ui, Themes = require('./ui/themes.js');
    const oneOf = (v, list) => list.includes(v);
    const id = v => /^[a-z0-9-]{1,40}$/.test(String(v));
    if (patch.theme !== undefined && (patch.theme === 'system' || id(patch.theme))) ui.theme = String(patch.theme);
    if (patch.themeLight !== undefined && id(patch.themeLight)) ui.themeLight = String(patch.themeLight);
    if (patch.themeDark !== undefined && id(patch.themeDark)) ui.themeDark = String(patch.themeDark);
    const width = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
    if (typeof patch.hideSite === 'boolean') ui.hideSite = patch.hideSite;   // v78: exports without the website's address
    for (const k of ['recX', 'recY']) if (Number.isInteger(patch[k])) ui[k] = Math.max(-20000, Math.min(20000, patch[k]));   // v64: where the step recorder's box was left
    if (patch.sidebarExpandW !== undefined && width(patch.sidebarExpandW, 180, 460) !== null) ui.sidebarExpandW = width(patch.sidebarExpandW, 180, 460);   // v61: the width the accounts panel returns to when expanded again
    if (patch.sidebarWidth !== undefined && width(patch.sidebarWidth, 64, 460) !== null) ui.sidebarWidth = width(patch.sidebarWidth, 64, 460);
    if (patch.panelWidth !== undefined && width(patch.panelWidth, 260, 760) !== null) ui.panelWidth = width(patch.panelWidth, 260, 760);
    if (patch.devWidth !== undefined && width(patch.devWidth, 360, 1000) !== null) ui.devWidth = width(patch.devWidth, 360, 1000);
    if (patch.devDock !== undefined && ['dock', 'window'].includes(patch.devDock)) ui.devDock = patch.devDock;   // v55: the developer console opens in the side dock (default) or in its own window
    if (patch.notesAllWidth !== undefined && width(patch.notesAllWidth, 240, 900) !== null) ui.notesAllWidth = width(patch.notesAllWidth, 240, 900);
    if (patch.homeUrl !== undefined) ui.homeUrl = String(patch.homeUrl).trim();
    if (typeof patch.saveHistory === 'boolean') ui.saveHistory = patch.saveHistory;
    if (typeof patch.autoRenameExisting === 'boolean') ui.autoRenameExisting = patch.autoRenameExisting;   // v65: a taken download name renames the existing file by itself (Revert in the list)
    for (const [k, list] of Object.entries(require('./capturelimits').CHOICES)) if (list.includes(patch[k])) ui[k] = patch[k];   // v74: size limits of recording and saving sites
    if (typeof patch.showCpu === 'boolean') ui.showCpu = patch.showCpu;   // header readouts: CPU off, RAM on unless chosen otherwise
    if (typeof patch.showRam === 'boolean') ui.showRam = patch.showRam;
    if (Array.isArray(patch.recentColors)) ui.recentColors = Alarm.cleanColors(patch.recentColors);   // non-standard highlight colours used lately
    if (Array.isArray(patch.usedColors)) ui.usedColors = Alarm.cleanUsed(patch.usedColors);   // v83: the Highlight panel's Recent column
    if (Array.isArray(patch.recentAlarms)) ui.recentAlarms = Alarm.cleanRecent(patch.recentAlarms);   // alarms used lately, for the Reuse list
    // timed actions (v38): how a run looks and behaves (defaults: hidden, tell me only when one fails, catch up 10 minutes, open a closed account, not paused, do not keep the computer awake)
    if (['hidden', 'shown'].includes(patch.taskShow)) ui.taskShow = patch.taskShow;
    if (['fail', 'always', 'never'].includes(patch.taskNotify)) ui.taskNotify = patch.taskNotify;
    if (patch.taskRetry !== undefined && [0, 1, 2].includes(Number(patch.taskRetry))) ui.taskRetry = Number(patch.taskRetry);
    if (typeof patch.taskRetrySafe === 'boolean') ui.taskRetrySafe = patch.taskRetrySafe;
    if (patch.taskDelay !== undefined && Number.isInteger(Number(patch.taskDelay)) && Number(patch.taskDelay) >= 0 && Number(patch.taskDelay) <= 600) ui.taskDelay = Number(patch.taskDelay);
    if (patch.taskCatchUp !== undefined && Number.isInteger(Number(patch.taskCatchUp)) && Number(patch.taskCatchUp) >= 0 && (Number(patch.taskCatchUp) <= 240 || Number(patch.taskCatchUp) === 99999)) ui.taskCatchUp = Number(patch.taskCatchUp);
    for (const k of ['taskAutoOpen', 'taskPause', 'taskKeepAwake']) if (typeof patch[k] === 'boolean') ui[k] = patch[k];
    if (typeof patch.clipTime === 'boolean') ui.clipTime = patch.clipTime;   // the "set a timed action for the time you copied" card (on unless switched off)
    if (typeof patch.showAlarmMenu === 'boolean') ui.showAlarmMenu = patch.showAlarmMenu;   // the Alarm… entries of an account's menu (hidden unless switched on)
    if (typeof patch.dblSpell === 'boolean') ui.dblSpell = patch.dblSpell;   // double-click a misspelled word to correct it (on unless switched off)
    if (typeof patch.taskShots === 'boolean') ui.taskShots = patch.taskShots;   // screenshots of a failed timed action (on unless switched off)
    if (typeof patch.hoverSpell === 'boolean') ui.hoverSpell = patch.hoverSpell;   // spelling suggestions on hover (on unless switched off)
    if (typeof patch.synonymLookup === 'boolean') ui.synonymLookup = patch.synonymLookup;
    if (patch.dictionarySource !== undefined && Lookup.valid(patch.dictionarySource)) ui.dictionarySource = patch.dictionarySource;
    if (typeof patch.autoFreeOn === 'boolean') ui.autoFreeOn = patch.autoFreeOn;
    if (patch.autoFreePercent !== undefined && Number.isFinite(Number(patch.autoFreePercent))) ui.autoFreePercent = Math.max(50, Math.min(98, Math.round(Number(patch.autoFreePercent) * 2) / 2));
    if (typeof patch.freezeOn === 'boolean') ui.freezeOn = patch.freezeOn;
    if (typeof patch.freezePurge === 'boolean') ui.freezePurge = patch.freezePurge;
    if (typeof patch.restoreOn === 'boolean') ui.restoreOn = patch.restoreOn;
    if (patch.freezeMinutes !== undefined && [2, 5, 10, 15, 30, 60].includes(Number(patch.freezeMinutes))) ui.freezeMinutes = Number(patch.freezeMinutes);
    if (patch.helloMinutes !== undefined && [1, 5, 15, 60].includes(Number(patch.helloMinutes))) ui.helloMinutes = Number(patch.helloMinutes);
    // NOTE: requireHello is deliberately NOT settable here. It changes only through setHello(), after Windows has verified the user.
    if (patch.maxDownloadSpeed === null) delete ui.maxDownloadSpeed;   // the record can only be cleared from the UI, never set
    if (['ask', 'here', 'tab'].includes(patch.sameSiteOpen)) ui.sameSiteOpen = patch.sameSiteOpen;
    if (patch.spellLanguage !== undefined && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(String(patch.spellLanguage))) ui.spellLanguage = String(patch.spellLanguage);
    if (patch.searchEngine !== undefined && (patch.searchEngine === 'custom' || Engines.byId(patch.searchEngine))) ui.searchEngine = patch.searchEngine;
    if (patch.searchCustom !== undefined) { const c = Engines.checkTemplate(patch.searchCustom); if (c.ok) ui.searchCustom = c.url; }
    if (patch.downloadDir !== undefined) ui.downloadDir = patch.downloadDir === null ? null : (require('path').isAbsolute(String(patch.downloadDir)) ? String(patch.downloadDir) : ui.downloadDir);
    if (patch.accent !== undefined) ui.accent = patch.accent === null ? null : (Themes.HEX.test(String(patch.accent)) ? String(patch.accent).toLowerCase() : ui.accent);
    if (patch.density !== undefined && oneOf(patch.density, ['compact', 'comfortable', 'spacious'])) ui.density = patch.density;
    if (patch.selAccent !== undefined && (patch.selAccent === null || /^#[0-9a-fA-F]{6}$/.test(String(patch.selAccent)))) { if (patch.selAccent === null) delete ui.selAccent; else ui.selAccent = String(patch.selAccent).toLowerCase(); }
    if (Array.isArray(patch.selStyles)) ui.selStyles = [...new Set(patch.selStyles.filter(x => ['fill', 'half', 'halfr', 'bar', 'rbar', 'outline', 'bold', 'color', 'underline', 'dot', 'arrow', 'ring'].includes(x)))];
    if (patch.radius !== undefined && oneOf(patch.radius, ['sharp', 'subtle', 'rounded'])) ui.radius = patch.radius;
    if (patch.fontScale !== undefined && oneOf(patch.fontScale, ['small', 'default', 'large', 'xl'])) ui.fontScale = patch.fontScale;
    if (patch.motion !== undefined && oneOf(patch.motion, ['system', 'reduced', 'off'])) ui.motion = patch.motion;
    // Words added to the spelling dictionary (shared by every account). removedWords stops a removed word coming back from an account's old own dictionary.
    const words = a => [...a.map(w => String(w).trim()).filter(w => w && w.length <= 60 && !/\s/.test(w)).reduce((m, w) => m.has(w.toLowerCase()) ? m : m.set(w.toLowerCase(), w), new Map()).values()];
    if (Array.isArray(patch.customWords)) ui.customWords = words(patch.customWords).sort((x, y) => x.localeCompare(y)).slice(0, 5000);
    if (Array.isArray(patch.removedWords)) ui.removedWords = words(patch.removedWords).slice(-2000);
    if (Array.isArray(patch.customThemes)) ui.customThemes = patch.customThemes.map(Themes.validateCustom).filter(Boolean).slice(0, 30);
    if (Array.isArray(patch.recentThemes)) ui.recentThemes = patch.recentThemes.filter(id).map(String).slice(0, 6);
    this._save();
  }
  select(wsId, sessionId) { const ws = this.workspace(wsId); if (ws) { ws.lastSessionId = sessionId; this._save(); } }
  setActive(wsId) { this.data.ui.activeWorkspaceId = wsId; this._save(); }
}

module.exports = { Store, NOTE_MAX, NOTES_PER_ACCOUNT, normalizeUrl, persistedUrl, isHttp };
