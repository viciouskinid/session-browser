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
  state: r.state, startedAt: r.startedAt, endedAt: r.endedAt, ...(r.already ? { already: true } : {}), ...(r.isDir ? { isDir: true, extractedFrom: r.extractedFrom || null } : {}) });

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

// v81: byte for byte, stopping at the first difference. Small files are compared at once, large ones without holding up the app.
const SYNC_LIMIT = 8 * 1048576;
function sameBytesNow(a, b) { try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; } }
async function sameBytes(a, b) {
  const fa = await fs.promises.open(a, 'r'); let fb;
  try {
    fb = await fs.promises.open(b, 'r');
    const x = Buffer.alloc(1 << 20), y = Buffer.alloc(1 << 20);
    for (let at = 0; ;) {
      const n = (await fa.read(x, 0, x.length, at)).bytesRead;
      let m = 0; while (m < n) { const got = (await fb.read(y, m, n - m, at + m)).bytesRead; if (!got) return false; m += got; }
      if (!n) return (await fb.read(y, 0, 1, at)).bytesRead === 0;
      if (!x.subarray(0, n).equals(y.subarray(0, n))) return false;
      at += n;
    }
  } finally { await fa.close(); await fb?.close(); }
}

const blockedText = name => `Couldn't rename “${name}”. It may be open in another program. Close it, then retry.`;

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
      const finish = () => {
      this.live.delete(rec.id); this.reserved.delete(savePath);
      this.store.upsertDownload(plain(rec));   // saves the whole file, including a pending peak-speed record
      this.maxDirty = false; clearTimeout(this.maxTimer); this.maxTimer = null;
      // v65: with "rename the existing file automatically" on, a download that had to be saved as "name (1).ext" takes its plain name now (Revert undoes it)
      if (state === 'completed' && rec.wanted && this._auto()) { try { this._autoSwap(rec, rec.wanted, rec.name); } catch (e) { if (!e.locked) rec.autoFail = e.message; } }
      this._changed(true); this.emit('done', rec);
      };
      // v81: a file that is already here, byte for byte, is not kept twice. Only files of exactly the same size are read.
      const same = state === 'completed' ? this._sameSize(savePath) : [];
      if (!same.length) return finish();
      let size = 0; try { size = fs.statSync(savePath).size; } catch {}
      if (size <= SYNC_LIMIT) {
        const p = same.find(x => sameBytesNow(savePath, x));
        try { if (p) this._takeExisting(rec, p); } catch { /* the new copy is kept */ }
        return finish();
      }
      rec.state = 'progressing';   // still being checked
      this._useExisting(rec, same).catch(() => { /* the new copy is kept */ }).then(() => {
        rec.state = state; this.live.delete(rec.id); this.reserved.delete(savePath);
        if (this.items.has(rec.id)) finish();   // (the entry may have been removed meanwhile)
      });
    });
    this._changed(true); this.emit('started', rec);
    return rec;
  }

  // v81: the files that could be this one: in the download folder or in the list, the same size, and not still arriving.
  _sameSize(file) {
    let size; try { size = fs.statSync(file).size; } catch { return []; }
    if (!size) return [];   // every empty file is alike; that is not the same file
    const paths = [...this.items.values()].filter(r => r.state === 'completed' && !r.isDir).map(r => r.path);
    try { for (const e of fs.readdirSync(this.dir, { withFileTypes: true })) if (e.isFile()) paths.push(path.join(this.dir, e.name)); } catch {}
    return [...new Set(paths)].filter(p => {
      if (p === file || this.reserved.has(p)) return false;
      try { const st = fs.lstatSync(p); return st.isFile() && st.size === size; } catch { return false; }
    });
  }
  // The new copy is deleted only after an identical file has been read through; the entry then stands for that file.
  async _useExisting(rec, candidates) {
    const copy = rec.path;
    for (const p of candidates) {
      let same = false; try { same = await sameBytes(copy, p); } catch {}
      if (!same || !fs.existsSync(p)) continue;
      this._takeExisting(rec, p);
      return;
    }
  }
  _takeExisting(rec, p) {
    if (!fs.existsSync(p)) return;
    fs.unlinkSync(rec.path);
    rec.path = p; rec.name = path.basename(p); rec.already = true; delete rec.wanted;
  }
  // Other entries that stand for the same file.
  shared(id) { const r = this.items.get(id); return r ? [...this.items.values()].filter(x => x !== r && x.path === r.path) : []; }
  _follow(others, to) { for (const x of others) { x.path = to; x.name = path.basename(to); x.missing = false; this.store.upsertDownload(plain(x)); } }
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
    if (!this.shared(id).length && fs.existsSync(r.path)) await this.shell.trashItem(r.path);   // v81: the last entry takes the file with it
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
    r.clashDir = false; r.block = null;
    if (conflict && this._auto()) {   // v65: this file takes the name, the file that had it takes this file's old name; Revert puts both back
      const prev = r.name;
      try { this._autoSwap(r, name, prev); return { name: r.name, wanted: name, conflict: false, auto: true, revertTo: prev }; } catch (e) { if (!e.locked) autoError = e.message; }
    }
    const dest = conflict ? uniquePath(dir, name, p => p.toLowerCase() !== own && fs.existsSync(p), !!r.isDir) : wanted;
    const others = this.shared(id);
    if (dest.toLowerCase() !== own) fs.renameSync(r.path, dest);   // (typing the name this file already has, with a clash, changes nothing)
    this._follow(others, dest);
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
    const want = path.join(path.dirname(this._target(r)), safeName(wantName)).toLowerCase();
    for (const id of this.live.keys()) { const x = this.items.get(id); if (x && x !== r && x.path && x.path.toLowerCase() === want) throw new Error('Another download is still being saved under that name.'); }
    const out = this.swapNames(r.id, wantName);
    r.autoSwap = { revertTo }; r.autoFail = ''; r.block = null; this._changed(true);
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
    const r = this._finished(id), mine = this._target(r);
    const name = safeName(wantedName), dir = path.dirname(mine), want = path.join(dir, name);
    if (want.toLowerCase() === mine.toLowerCase()) return { name: path.basename(mine), other: null };
    const there = fs.existsSync(want), tmp = path.join(dir, '.rename-' + randomUUID().slice(0, 8));
    // v82: a rename is refused when the file, or a file inside the folder, is open elsewhere. The row then offers Retry.
    const locked = () => {
      r.block = { wanted: name }; this._changed(true); this.emit('blocked', name);
      return Object.assign(new Error(blockedText(name) + ' Nothing was changed.'), { locked: true });
    };
    if (!there) {   // nothing is in the way (any more)
      try { fs.renameSync(mine, want); } catch { throw locked(); }
      this._repoint([[mine, want]]); r.wanted = null; r.block = null; this._changed(true);
      return { name, other: null };
    }
    try { fs.renameSync(mine, tmp); } catch { throw locked(); }
    try { fs.renameSync(want, mine); }
    catch { try { fs.renameSync(tmp, mine); } catch { /* it is still safe under its temporary name */ } throw locked(); }
    try { fs.renameSync(tmp, want); }
    catch { try { fs.renameSync(mine, want); fs.renameSync(tmp, mine); } catch { /* best effort */ } throw locked(); }
    const otherInList = [...this.items.values()].some(x => x !== r && x.path === want);
    this._repoint([[mine, want], [want, mine]]); r.wanted = null; r.block = null; this._changed(true);
    return { name, other: path.basename(mine), otherInList };
  }
  // v82: what a row's "File exists" is about: the file itself, or the folder a zip row was extracted to.
  _target(r) { return r.clashDir && r.extractedDir ? r.extractedDir : r.path; }
  // Every entry that stands for something that moved, or for something inside it, follows.
  _repoint(moves) {
    const moved = p => { for (const [from, to] of moves) if (p === from || (p && p.startsWith(from + path.sep))) return to + p.slice(from.length); return p; };
    for (const x of this.items.values()) {
      const p = moved(x.path), d = x.extractedDir ? moved(x.extractedDir) : x.extractedDir;
      if (p === x.path && d === x.extractedDir) continue;
      x.path = p; x.name = path.basename(p); x.extractedDir = d; x.missing = false; this.store.upsertDownload(plain(x));
    }
  }
  // v82: a new folder or zip that had to be numbered. With "rename the existing one automatically" on it takes the plain name at once.
  _settle(r, wantName) {
    const has = path.basename(this._target(r));
    r.autoSwap = null; r.autoFail = ''; r.block = null; r.wanted = null;
    if (!wantName || has === wantName) return;
    r.wanted = wantName;
    if (this._auto()) { try { this._autoSwap(r, wantName, has); } catch (e) { if (!e.locked) r.autoFail = e.message; } }
  }
  retryNames(id) {
    const r = this._finished(id);
    if (!r.block) throw new Error('There is nothing to retry for this file.');
    this._autoSwap(r, r.block.wanted, path.basename(this._target(r)));
    return { name: path.basename(this._target(r)), revertTo: r.autoSwap.revertTo };
  }
  keepNames(id) { const r = this.items.get(id); if (r) { r.block = null; r.wanted = null; r.autoFail = ''; this._changed(true); } }
  // "Open extracted" for a zip: extracts next to the zip (once), then opens the folder. Asking again just opens the folder.
  async extract(id) {
    const r = this.items.get(id);
    if (!r || r.state !== 'completed' || !isZip(r.path)) throw new Error('That is not a finished zip download.');
    if (r.extracting) throw new Error('That zip is already being extracted.');
    if (!fs.existsSync(r.path)) { r.missing = true; this._changed(true); throw new Error('The file was moved or deleted.'); }
    if (r.extractedDir && fs.existsSync(r.extractedDir)) return { dir: r.extractedDir, files: 0, bytes: 0, again: true };
    r.extracting = true; this._changed(true);
    try {
      const out = await extractZip(r.path, path.dirname(r.path)); r.extractedDir = out.dir; r.extractedBytes = out.bytes;
      r.extracting = false; r.clashDir = true; this._settle(r, out.wanted);   // (renaming is refused while it is still marked as extracting)
      return { ...out, dir: r.extractedDir };
    }
    finally { r.extracting = false; this._changed(true); }
  }
  // v64, v79: "Zip" for a folder row: <folder>.zip beside it (never overwriting; "name (1).zip" when taken). The zip takes the folder's place in the
  // list and the folder goes to the Recycle Bin / Trash. If it cannot go there, the folder stays and the zip is listed beside it.
  async zipFolder(id) {
    const r = this.items.get(id);
    if (!r || r.state !== 'completed' || !r.isDir) throw new Error('Only a folder in the list can be zipped.');
    if (r.zipping) throw new Error('That folder is already being zipped.');
    if (!fs.existsSync(r.path)) { r.missing = true; this._changed(true); throw new Error('The folder was moved or deleted.'); }
    r.zipping = true; this._changed(true);
    const wantName = path.basename(r.path) + '.zip';
    try {
      const out = await zipFolder(r.path, path.dirname(r.path));
      let kept = false; try { await this.shell.trashItem(r.path); } catch { kept = true; }
      if (kept) { const added = this.addFile(out.path, out.bytes, r), rec = this.items.get(added.id); this._settle(rec, wantName); return { name: rec.name, files: out.files, bytes: out.bytes, id: added.id, kept }; }
      r.path = out.path; r.name = path.basename(out.path); r.isDir = false; delete r.extractedFrom; r.extractedDir = null; r.extractedBytes = undefined;
      r.total = out.bytes; r.received = out.bytes; r.missing = false;
      r.clashDir = false; this._settle(r, wantName);
      this.store.upsertDownload(plain(r)); this._changed(true);
      return { name: r.name, files: out.files, bytes: out.bytes, id: r.id, kept };
    } finally { r.zipping = false; this._changed(true); }
  }
  // v79: a file the app has just written into the download folder, listed like a finished download.
  addFile(file, bytes, source = {}) {
    const now = Date.now();
    const rec = { id: randomUUID(), name: path.basename(file), path: file, host: source.host || '', url: '', link: '', sessionId: source.sessionId || null, page: source.page || null, samples: 0, total: bytes, received: bytes, state: 'completed', paused: false, canResume: false, speed: 0, startedAt: now, endedAt: now, missing: false };
    this.items.set(rec.id, rec); this.store.upsertDownload(plain(rec)); this._changed(true);
    return { id: rec.id, name: rec.name };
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
    r.extractedFrom = r.name; r.path = dir; r.name = path.basename(dir); r.isDir = true; r.missing = false; r.clashDir = false;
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
        hasLink: !!(r.url || r.link), risky: !r.isDir && RISKY.test(r.path), isDir: !!r.isDir, extractedFrom: r.extractedFrom || '', isZip: isZip(r.path), wanted: r.state === 'completed' && r.wanted && !r.block ? r.wanted : '', blocked: r.block ? blockedText(r.block.wanted) : '', clashName: path.basename(this._target(r)), autoSwap: r.autoSwap ? r.autoSwap.revertTo : '', autoFail: r.autoFail || '', extracting: !!r.extracting, zipping: !!r.zipping, extracted: !!(r.extractedDir && fs.existsSync(r.extractedDir)), already: !!r.already }));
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
