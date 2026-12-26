'use strict';
// Download manager, in the spirit of Chrome's: files save straight to the Downloads folder (never overwriting),
// progress is tracked, and finished downloads are remembered. Only name, path, source host, size and state are kept.
// Never the full URL, which can carry tokens.
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
const { EventEmitter } = require('events');
const { extractZip } = require('./extract');

const { zipFolder } = require('./zipwrite');
const isZip = n => /\.zip$/i.test(String(n));
const RISKY = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|js|jse|wsf|hta|jar|lnk|reg|dll|cpl|app|command|sh|pkg|dmg|appimage)$/i;
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
// The address as it is kept on disk: http(s) only, no credentials, no query, no fragment (those can carry tokens).
const keptLink = u => { try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:' ? x.origin + x.pathname : null; } catch { return null; } };

function safeName(n) {
  const base = path.basename(String(n || '')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(0, 150);
  return base || 'download';
}
function uniquePath(dir, name, taken, isDir = false) {
  const ext = isDir ? '' : path.extname(name), stem = isDir ? name : path.basename(name, ext);   // a folder name has no extension ("v1.2" is a whole name)
  let p = path.join(dir, name);
  for (let i = 1; taken(p); i++) p = path.join(dir, `${stem} (${i})${ext}`);
  return p;
}
const plain = r => ({ id: r.id, name: r.name, path: r.path, host: r.host, link: r.link || null, sessionId: r.sessionId || null, page: r.page || null, total: r.total, received: r.received,
  state: r.state, startedAt: r.startedAt, endedAt: r.endedAt, ...(r.isDir ? { isDir: true, extractedFrom: r.extractedFrom || null } : {}) });

// Total size of a folder, for the folder entry. Capped so a huge tree cannot stall the app.
async function dirBytes(dir, cap = 100000) {
  let total = 0, seen = 0; const todo = [dir];
  while (todo.length && seen < cap) {
    const d = todo.pop(); let ents; try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (++seen > cap) break;
      const p = path.join(d, e.name);
      if (e.isDirectory()) todo.push(p); else if (e.isFile()) { try { total += (await fs.promises.stat(p)).size; } catch {} }
    }
  }
  return total;
}

class DownloadManager extends EventEmitter {
  constructor({ store, dir, shell, sourceOf }) {
    super();
    this.store = store; this.dir = dir; this.shell = shell; this.sourceOf = sourceOf || null;
    this.items = new Map(); this.live = new Map(); this.reserved = new Set(); this.timer = null;
    this.maxDirty = false; this.maxTimer = null;
    for (const d of [...store.data.downloads].reverse())   // anything unfinished when the app last closed did not finish
      this.items.set(d.id, { ...d, state: d.state === 'progressing' ? 'interrupted' : d.state, paused: false, canResume: false, speed: 0, missing: false });
  }

  attach(ses) { ses.on('will-download', (_e, item, wc) => this.add(item, wc)); }

  add(item, wc) {
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch {}
    const wantedName = safeName(item.getFilename());
    const savePath = uniquePath(this.dir, wantedName, p => this.reserved.has(p) || fs.existsSync(p));
    this.reserved.add(savePath);
    item.setSavePath(savePath);   // no save dialog, like Chrome
    const rec = { id: randomUUID(), name: path.basename(savePath), path: savePath, host: hostOf(item.getURL()),
      url: String(item.getURL() || ''), link: keptLink(item.getURL()),   // url (the full address) stays in memory only, never saved
      samples: 0,
      total: Math.max(0, item.getTotalBytes()), received: 0, state: 'progressing', paused: false, canResume: false,
      speed: 0, startedAt: Date.now(), endedAt: null, missing: false };
    // v67: the account (session) and page the download started from, so a right-click can lead back to them. The page keeps origin and path only.
    try { const src = this.sourceOf && wc ? this.sourceOf(wc) : null; if (src) { rec.sessionId = src.sessionId || null; rec.page = keptLink(src.page); } } catch {}
    // v62: the name the site asked for, kept (in memory only) when the file had to be saved as "name (1).ext", so the row can offer "Rename existing?" like after a rename
    if (path.basename(savePath) !== wantedName) rec.wanted = wantedName;
    this.items.set(rec.id, rec); this.live.set(rec.id, item);
    let lastT = Date.now(), lastB = 0;
    item.on('updated', (_e, state) => {
      const now = Date.now(), b = item.getReceivedBytes();
      if (now - lastT >= 500) {
        const inst = (b - lastB) / ((now - lastT) / 1000);
        rec.speed = rec.speed ? rec.speed * 0.6 + inst * 0.4 : inst; lastT = now; lastB = b; rec.samples++;
        this._noteSpeed(rec);
      }
      rec.received = b; rec.total = Math.max(0, item.getTotalBytes());
      rec.paused = item.isPaused(); rec.canResume = item.canResume();
      rec.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      if (rec.paused || rec.state === 'interrupted') rec.speed = 0;
      this._changed();
    });
    item.once('done', (_e, state) => {
      rec.received = item.getReceivedBytes(); rec.total = Math.max(rec.total, item.getTotalBytes());
      rec.state = state; rec.endedAt = Date.now(); rec.speed = 0; rec.paused = false; rec.canResume = false;
      this.live.delete(rec.id); this.reserved.delete(savePath);
      this.store.upsertDownload(plain(rec));   // saves the whole file, including a pending peak-speed record
      this.maxDirty = false; clearTimeout(this.maxTimer); this.maxTimer = null;
      // v65: with "rename the existing file automatically" on, a download that had to be saved as "name (1).ext" takes its plain name now (Revert undoes it)
      if (state === 'completed' && rec.wanted && this._auto()) { try { this._autoSwap(rec, rec.wanted, rec.name); } catch (e) { rec.autoFail = e.message; } }
      this._changed(true); this.emit('done', rec);
    });
    this._changed(true); this.emit('started', rec);
    return rec;
  }

  // The peak speed record. The smoothed speed is used (one lucky half second is not a record), and only after a few samples.
  // The record lives in memory at once and is written to disk at most every 5 seconds (and when a download ends).
  _noteSpeed(rec) {
    if (rec.samples < 3 || rec.paused || !(rec.speed > 0)) return;
    if (!this.store.noteMaxSpeed(rec.speed, rec.name, Date.now(), { save: false })) return;
    this.maxDirty = true; this.emit('maxspeed');
    if (!this.maxTimer) { this.maxTimer = setTimeout(() => { this.maxTimer = null; if (this.maxDirty) { this.maxDirty = false; try { this.store.flush(); } catch {} } }, 5000); this.maxTimer.unref?.(); }
  }
  // What "Copy download link" copies: the full address while this run still has it, otherwise the saved one without its query part.
  linkOf(id) {
    const r = this.items.get(id); if (!r) throw new Error('That download is no longer in the list.');
    if (r.url) return { url: r.url, partial: false };
    if (r.link) return { url: r.link, partial: true };
    throw new Error('The link for this download was not kept.');
  }
  // The row changes at once (Electron may send no further update while a download is paused).
  pause(id) { const it = this.live.get(id), r = this.items.get(id); if (it && r && !it.isPaused()) { it.pause(); r.paused = true; r.speed = 0; this._changed(true); } }
  resume(id) { const it = this.live.get(id), r = this.items.get(id); if (it && r && it.canResume()) { it.resume(); r.paused = false; this._changed(true); } }
  cancel(id) { this.live.get(id)?.cancel(); }
  remove(id) {   // forgets the entry only. The file itself is left alone
    this.live.get(id)?.cancel(); this.live.delete(id);
    this.items.delete(id); this.store.removeDownload(id); this._changed(true);
  }
  // Deletes the file itself: it goes to the Recycle Bin / Trash (so it can be recovered), and its row is removed from the list.
  async deleteFile(id) {
    const r = this.items.get(id);
    if (!r || r.state !== 'completed') throw new Error('Only a finished download can be deleted.');
    if (r.extracting || r.zipping) throw new Error('Wait until the zip has finished.');
    if (fs.existsSync(r.path)) await this.shell.trashItem(r.path);
    this.items.delete(id); this.store.removeDownload(id); this._changed(true);
    return r.name;
  }
  clear() {
    for (const id of [...this.items.keys()]) if (!this.live.has(id)) this.items.delete(id);
    this.store.clearDownloads(id => this.live.has(id)); this._changed(true);
  }
  checkFiles() { for (const r of this.items.values()) if (r.state === 'completed') r.missing = !fs.existsSync(r.path); }

  async open(id) {
    const r = this.items.get(id);
    if (!r || r.state !== 'completed') throw new Error('That download is not finished.');
    if (!fs.existsSync(r.path)) { r.missing = true; this._changed(true); throw new Error('The file was moved or deleted.'); }
    // Programs and scripts are shown in their folder rather than run straight from the browser.
    if (!r.isDir && RISKY.test(r.path)) { this.shell.showItemInFolder(r.path); return 'revealed'; }
    const err = await this.shell.openPath(r.path);
    if (err) throw new Error(err);
    return 'opened';
  }
  // "Open when complete": remembered for this run only (the app opens the file itself when the download ends).
  setOpenWhenDone(id, on) { const r = this.items.get(id); if (r && r.state === 'progressing') { r.openWhenDone = !!on; this._changed(true); } return !!(r && r.state === 'progressing' && r.openWhenDone); }
  // Rename a finished download (the file itself is renamed, in the same folder). Never overwrites another file: when the name is taken the file
  // gets a number suffix instead ("name (1).ext") and the answer says so (conflict: true), so the panel can tell the user.
  renameDetailed(id, newName) {
    const r = this._finished(id);
    const name = safeName(newName);
    if (name === r.name) return { name: r.name, wanted: name, conflict: false };
    const dir = path.dirname(r.path), wanted = path.join(dir, name), own = r.path.toLowerCase();
    const conflict = wanted.toLowerCase() !== own && fs.existsSync(wanted);
    let autoError = '';
    if (conflict && this._auto()) {   // v65: this file takes the name, the file that had it takes this file's old name; Revert puts both back
      const prev = r.name;
      try { this._autoSwap(r, name, prev); return { name: r.name, wanted: name, conflict: false, auto: true, revertTo: prev }; } catch (e) { autoError = e.message; }
    }
    const dest = conflict ? uniquePath(dir, name, p => p.toLowerCase() !== own && fs.existsSync(p), !!r.isDir) : wanted;
    if (dest.toLowerCase() !== own) fs.renameSync(r.path, dest);   // (typing the name this file already has, with a clash, changes nothing)
    r.path = dest; r.name = path.basename(dest); r.missing = false;
    this.store.upsertDownload(plain(r)); this._changed(true);
    return { name: r.name, wanted: name, conflict, autoError };
  }
  rename(id, newName) { return this.renameDetailed(id, newName).name; }
  _finished(id) {
    const r = this.items.get(id);
    if (!r || r.state !== 'completed') throw new Error('Only a finished download can be renamed.');
    if (r.extracting) throw new Error('Wait until the zip has finished extracting.');
    if (!fs.existsSync(r.path)) { r.missing = true; this._changed(true); throw new Error('The file was moved or deleted.'); }
    return r;
  }
  // v65: the setting "rename the existing file automatically" (off by default)
  _auto() { return !!(this.store.data.ui && this.store.data.ui.autoRenameExisting); }
  // Swaps at once, and remembers (in memory only) what to put back. It refuses when the plain name belongs to a download that is still arriving.
  _autoSwap(r, wantName, revertTo) {
    const want = path.join(path.dirname(r.path), safeName(wantName)).toLowerCase();
    for (const id of this.live.keys()) { const x = this.items.get(id); if (x && x !== r && x.path && x.path.toLowerCase() === want) throw new Error('Another download is still being saved under that name.'); }
    const out = this.swapNames(r.id, wantName);
    r.autoSwap = { revertTo }; r.autoFail = '';
    return out;
  }
  // Revert: this file goes back to the name it had, and the other file gets its own name back.
  revertNames(id) {
    const r = this._finished(id);
    if (!r.autoSwap) throw new Error('There is nothing to revert for this file.');
    const back = r.autoSwap.revertTo; r.autoSwap = null;
    try { const out = this.swapNames(id, back); r.wanted = null; return out; }
    catch (e) { r.autoSwap = { revertTo: back }; throw e; }
  }
  // "Rename existing?": this file takes the name that was asked for, and the file that already had that name takes this file's current name
  // (the "name (1).ext" it was given). Nothing is overwritten or deleted. If the other file is also in the list, its entry follows it.
  swapNames(id, wantedName) {
    const r = this._finished(id);
    const name = safeName(wantedName), dir = path.dirname(r.path), want = path.join(dir, name);
    if (want.toLowerCase() === r.path.toLowerCase()) return { name: r.name, other: null };
    if (!fs.existsSync(want)) return { ...this.renameDetailed(id, name), other: null };   // nothing is in the way any more
    const mine = r.path, tmp = path.join(dir, '.rename-' + randomUUID().slice(0, 8));
    fs.renameSync(mine, tmp);
    try { fs.renameSync(want, mine); }
    catch { try { fs.renameSync(tmp, mine); } catch { /* it is still safe under its temporary name */ } throw new Error('Could not rename the other file (is it open in another program?). Nothing was changed.'); }
    try { fs.renameSync(tmp, want); }
    catch { try { fs.renameSync(mine, want); fs.renameSync(tmp, mine); } catch { /* best effort */ } throw new Error('Could not finish the swap. Nothing was changed.'); }
    const other = [...this.items.values()].find(x => x !== r && x.path && x.path.toLowerCase() === want.toLowerCase());
    if (other) { other.path = mine; other.name = path.basename(mine); other.missing = false; this.store.upsertDownload(plain(other)); }
    r.path = want; r.name = path.basename(want); r.missing = false; r.wanted = null; this.store.upsertDownload(plain(r)); this._changed(true);
    return { name: r.name, other: path.basename(mine), otherInList: !!other };
  }
  // "Open extracted" for a zip: extracts next to the zip (once), then opens the folder. Asking again just opens the folder.
  async extract(id) {
    const r = this.items.get(id);
    if (!r || r.state !== 'completed' || !isZip(r.path)) throw new Error('That is not a finished zip download.');
    if (r.extracting) throw new Error('That zip is already being extracted.');
    if (!fs.existsSync(r.path)) { r.missing = true; this._changed(true); throw new Error('The file was moved or deleted.'); }
    if (r.extractedDir && fs.existsSync(r.extractedDir)) return { dir: r.extractedDir, files: 0, bytes: 0, again: true };
    r.extracting = true; this._changed(true);
    try { const out = await extractZip(r.path, path.dirname(r.path)); r.extractedDir = out.dir; r.extractedBytes = out.bytes; return out; }
    finally { r.extracting = false; this._changed(true); }
  }
  // v64: "Zip again" for a folder row (a folder that came from a zip, or any folder in the list): <folder>.zip beside it (never overwriting; "name (1).zip" when taken),
  // added to the list as a finished zip download. The folder is left as it is.
  async zipFolder(id) {
    const r = this.items.get(id);
    if (!r || r.state !== 'completed' || !r.isDir) throw new Error('Only a folder in the list can be zipped.');
    if (r.zipping) throw new Error('That folder is already being zipped.');
    if (!fs.existsSync(r.path)) { r.missing = true; this._changed(true); throw new Error('The folder was moved or deleted.'); }
    r.zipping = true; this._changed(true);
    try {
      const out = await zipFolder(r.path, path.dirname(r.path)), now = Date.now();
      const rec = { id: randomUUID(), name: path.basename(out.path), path: out.path, host: r.host || '', url: '', link: '', sessionId: r.sessionId || null, page: r.page || null, samples: 0, total: out.bytes, received: out.bytes, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: now, endedAt: now, missing: false };
      this.items.set(rec.id, rec); this.store.upsertDownload(plain(rec));
      return { name: rec.name, files: out.files, bytes: out.bytes, id: rec.id };
    } finally { r.zipping = false; this._changed(true); }
  }
  // v69: a text file the app itself made (the traffic export) is saved into the download folder and listed like a finished download.
  // v73: a new folder in Downloads that `fill(path)` creates and fills (Save this site's files). It gets a free name, and joins the list.
  addFolder(wanted, fill, source = {}) {
    fs.mkdirSync(this.dir, { recursive: true });
    const dir = uniquePath(this.dir, safeName(wanted), p => this.reserved.has(p) || fs.existsSync(p), true), now = Date.now();
    let out; try { out = fill(dir); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }   // no half-made folder is left (dir did not exist before)
    const rec = { id: randomUUID(), name: path.basename(dir), path: dir, host: source.host || '', url: '', link: '', sessionId: source.sessionId || null, page: source.page || null, samples: 0, total: out.bytes, received: out.bytes, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: now, endedAt: now, missing: false, isDir: true };
    this.items.set(rec.id, rec); this.store.upsertDownload(plain(rec)); this._changed(true);
    return { id: rec.id, name: rec.name, files: out.files, bytes: out.bytes };
  }
  addText(wanted, text) {
    fs.mkdirSync(this.dir, { recursive: true });
    const file = uniquePath(this.dir, safeName(wanted), p => this.reserved.has(p) || fs.existsSync(p)), bytes = Buffer.byteLength(text), now = Date.now();
    fs.writeFileSync(file, text, { flag: 'wx' });
    const rec = { id: randomUUID(), name: path.basename(file), path: file, host: '', url: '', link: '', samples: 0, total: bytes, received: bytes, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: now, endedAt: now, missing: false };
    this.items.set(rec.id, rec); this.store.upsertDownload(plain(rec)); this._changed(true);
    return { id: rec.id, name: rec.name };
  }
  // Moves the zip to the Recycle Bin / Trash (recoverable). Only offered after it was extracted.
  async trashZip(id) {
    const r = this.items.get(id);
    if (!r || r.state !== 'completed' || !isZip(r.path)) throw new Error('That is not a finished zip download.');
    if (!fs.existsSync(r.path)) { r.missing = true; this._changed(true); throw new Error('The file was moved or deleted.'); }
    await this.shell.trashItem(r.path);
    if (r.extractedDir && fs.existsSync(r.extractedDir)) await this._becomeFolder(r);
    else { r.missing = true; this._changed(true); }
  }
  // The zip is gone and its folder is there: this entry now stands for the folder, as if the folder itself had been downloaded (same place in the list,
  // same date and source). Open, Show in folder, Rename and Delete then act on the folder.
  async _becomeFolder(r) {
    const dir = r.extractedDir, bytes = Number.isFinite(r.extractedBytes) ? r.extractedBytes : await dirBytes(dir);
    r.extractedFrom = r.name; r.path = dir; r.name = path.basename(dir); r.isDir = true; r.missing = false;
    r.extractedDir = null; r.extractedBytes = undefined; r.total = bytes; r.received = bytes;
    this.store.upsertDownload(plain(r)); this._changed(true);
  }
  show(id) {
    const r = this.items.get(id); if (!r) return;
    if (fs.existsSync(r.path)) this.shell.showItemInFolder(r.path); else this.shell.openPath(this.dir);
  }
  folder() { fs.mkdirSync(this.dir, { recursive: true }); return this.shell.openPath(this.dir); }

  payload() {
    const items = [...this.items.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 100)
      .map(r => ({ id: r.id, name: r.name, host: r.host, total: r.total, received: r.received, state: r.state, paused: r.paused,
        canResume: r.canResume, speed: r.speed, startedAt: r.startedAt, endedAt: r.endedAt, missing: !!r.missing, openWhenDone: !!r.openWhenDone,
        hasLink: !!(r.url || r.link), risky: !r.isDir && RISKY.test(r.path), isDir: !!r.isDir, extractedFrom: r.extractedFrom || '', isZip: isZip(r.path), wanted: r.state === 'completed' && r.wanted ? r.wanted : '', autoSwap: r.autoSwap ? r.autoSwap.revertTo : '', autoFail: r.autoFail || '', extracting: !!r.extracting, zipping: !!r.zipping, extracted: !!(r.extractedDir && fs.existsSync(r.extractedDir)) }));
    const live = [...this.live.keys()].map(id => this.items.get(id)).filter(Boolean);
    const total = live.reduce((n, r) => n + r.total, 0), got = live.reduce((n, r) => n + r.received, 0);
    return { items, active: live.length, progress: live.length && total ? Math.min(1, got / total) : null };
  }
  _changed(now) {
    if (now) { clearTimeout(this.timer); this.timer = null; this.emit('change'); }
    else if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.emit('change'); }, 250);
  }
}

module.exports = { DownloadManager, safeName, uniquePath, RISKY, keptLink, isZip, dirBytes };
