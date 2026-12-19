'use strict';
// v66: the folder explorer of the Downloads panel. It shows ONE folder (the one opened from a Downloads row) and the folders inside it.
// The panel only ever names things by a path relative to that folder ("sub/file.txt"); everything here re-checks that the real path
// (links followed) is still inside the folder before it reads, lists or hands a file over, so a name in the list, a link inside the folder
// or a ".." can never reach anything outside it. Reading happens here; the panel only receives names, sizes, dates, text and picture data.
const fs = require('fs'), path = require('path');

const PAGE = 400;                       // entries sent per listing; "Show more" asks for the next chunk
const TEXT_MAX = 256 * 1024;            // the viewer shows at most this much of a text file
const IMAGE_MAX = 12 * 1024 * 1024;     // larger pictures are opened in the system app instead
const IMAGES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon' };
const TEXTS = new Set(('txt md markdown log csv tsv json jsonl xml html htm css js mjs cjs ts tsx jsx yml yaml toml ini cfg conf env properties sql sh bat cmd ps1 py rb go rs java c h cpp hpp cs php pl lua swift kt gradle tex rtf srt vtt diff patch gitignore editorconfig lock').split(' '));
const ci = process.platform === 'win32' || process.platform === 'darwin';
const norm = p => ci ? p.toLowerCase() : p;
const ext = n => { const i = n.lastIndexOf('.'); return i > 0 || (i === 0 && n.length > 1) ? n.slice(i + 1).toLowerCase() : ''; };

function inside(root, p) { const a = norm(root), b = norm(p); return b === a || b.startsWith(a.endsWith(path.sep) ? a : a + path.sep); }
const badName = s => !s || s === '.' || s === '..' || /[\\/\0]/.test(s);

// The real root of an explorer: the folder must exist and be a folder.
function openRoot(folder) {
  let real; try { real = fs.realpathSync(folder); } catch { throw new Error('The folder was moved or deleted.'); }
  if (!fs.statSync(real).isDirectory()) throw new Error('That is not a folder.');
  return real;
}
// rel = "a/b/c" (no leading slash, never "..") -> the real absolute path, which must be inside root.
function resolveIn(root, rel) {
  rel = String(rel || '');
  const segs = rel === '' ? [] : rel.split('/');
  if (segs.some(badName)) throw new Error('That path is not allowed.');
  let real; try { real = fs.realpathSync(path.join(root, ...segs)); } catch { throw new Error('That file or folder is gone.'); }
  if (!inside(root, real)) throw new Error('That is outside the folder you opened.');
  return real;
}
// Natural order (file2 before file10), folders first.
const cmp = (a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

function list(root, rel, offset = 0) {
  const dir = resolveIn(root, rel);
  if (!fs.statSync(dir).isDirectory()) throw new Error('That is not a folder.');
  const all = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    let isDir = d.isDirectory(), link = d.isSymbolicLink(), out = false;
    if (link) {   // a link is followed only when it ends up inside the folder
      try { const t = fs.realpathSync(path.join(dir, d.name)); if (inside(root, t)) isDir = fs.statSync(t).isDirectory(); else out = true; } catch { out = true; }
    }
    all.push({ name: d.name, dir: isDir, link, locked: out || badName(d.name) });
  }
  all.sort(cmp);
  offset = Math.max(0, offset | 0);
  const slice = all.slice(offset, offset + PAGE).map(e => {
    let size = 0, mtime = 0;
    if (!e.locked) { try { const s = fs.statSync(path.join(dir, e.name)); size = e.dir ? 0 : s.size; mtime = s.mtimeMs; } catch { e.locked = true; } }
    const x = e.dir ? '' : ext(e.name);
    return { name: e.name, dir: e.dir, link: e.link, locked: e.locked, size, mtime, kind: e.dir ? 'folder' : IMAGES[x] ? 'image' : (TEXTS.has(x) || x === '') ? 'text' : 'other' };
  });
  return { rel: rel || '', total: all.length, offset, entries: slice, next: offset + PAGE < all.length ? offset + PAGE : null };
}

// What the viewer gets for a file: picture data, text, or "other" (the panel then offers to open it in the system app).
function view(root, rel) {
  const file = resolveIn(root, rel), st = fs.statSync(file);
  if (!st.isFile()) throw new Error('That is not a file.');
  const x = ext(path.basename(file));
  if (IMAGES[x]) {
    if (st.size > IMAGE_MAX) return { kind: 'big', size: st.size, name: path.basename(file) };
    return { kind: 'image', mime: IMAGES[x], size: st.size, name: path.basename(file), b64: fs.readFileSync(file).toString('base64') };
  }
  const fd = fs.openSync(file, 'r');
  try {
    const n = Math.min(st.size, TEXT_MAX), buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, 0);
    const looksText = buf.subarray(0, 8000).indexOf(0) === -1;
    if (!looksText || (!TEXTS.has(x) && x !== '' && !/^[\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]*$/.test(buf.subarray(0, 2000).toString('utf8')))) return { kind: 'other', size: st.size, name: path.basename(file) };
    return { kind: 'text', size: st.size, name: path.basename(file), truncated: st.size > TEXT_MAX, shown: n, text: buf.toString('utf8') };
  } finally { fs.closeSync(fd); }
}

// v67: rename inside the folder. The new name is one plain name (no slash, no "." / ".."), and nothing is ever overwritten.
function rename(root, rel, newName) {
  const src = resolveIn(root, rel);
  if (!rel) throw new Error('The opened folder is renamed from the download list.');
  const raw = String(newName == null ? '' : newName);
  if (/[\u0000-\u001f]/.test(raw)) throw new Error('That name is not allowed.');
  const name = raw.trim().replace(/[. ]+$/, '');
  if (!name || name === '.' || name === '..' || /[\\/:*?"<>|]/.test(name) && process.platform === 'win32' || /[\\/\0]/.test(name)) throw new Error('That name is not allowed.');
  if (name.length > 150) throw new Error('That name is too long.');
  const dest = path.join(path.dirname(src), name);
  if (norm(dest) !== norm(src) && fs.existsSync(dest)) throw new Error('That name is already used here.');
  if (dest !== src) fs.renameSync(src, dest);
  return { name, rel: [...String(rel).split('/').slice(0, -1), name].join('/') };
}

module.exports = { openRoot, resolveIn, list, view, rename, inside, PAGE, TEXT_MAX, IMAGE_MAX, IMAGES };
