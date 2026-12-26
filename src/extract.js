'use strict';
// Extracts a .zip next to itself, safely. The archive is untrusted input, so:
//  - nothing can be written outside the destination (names with .. or absolute paths are refused, and every path is checked again),
//  - symbolic links and other special entries are skipped (never created),
//  - the real number of bytes written is counted (not the sizes the archive claims) and extraction stops at a limit (zip bombs),
//  - the entry count is limited,
//  - it works in a hidden temporary folder and only moves the result into place when everything succeeded, so a failure leaves nothing behind,
//  - existing files and folders are never overwritten ("name", "name (2)", ...),
//  - no file is made executable.
// The result is always a folder named after the zip. If the archive holds a single top-level folder, that folder is renamed to the zip's name (no "name/name/").
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');
const yauzl = require('yauzl');

const MAX_BYTES = 8 * 1024 ** 3, MAX_ENTRIES = 50000;
const WIN = process.platform === 'win32';

// Windows cannot hold some characters or names; make each part of a path safe there (and harmless elsewhere).
function cleanPart(p) {
  if (!WIN) return p;
  let s = p.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(s)) s = '_' + s;
  return s || '_';
}
function uniqueName(parent, name) {
  let n = name, i = 1;   // v82: numbered like every other file: "name (1)"
  while (fs.existsSync(path.join(parent, n))) n = `${name} (${i++})`;
  return n;
}
const openZip = file => new Promise((res, rej) => yauzl.open(file, { lazyEntries: true, autoClose: true, validateEntrySizes: true }, (e, z) => (e ? rej(e) : res(z))));
const openStream = (z, entry) => new Promise((res, rej) => z.openReadStream(entry, (e, s) => (e ? rej(e) : res(s))));

async function extractZip(zipPath, parentDir, { maxBytes = MAX_BYTES, maxEntries = MAX_ENTRIES } = {}) {
  const base = path.basename(zipPath).replace(/\.zip$/i, '') || 'extracted';
  const tmp = fs.mkdtempSync(path.join(parentDir, '.' + base.slice(0, 40) + '.extracting-'));
  let files = 0, bytes = 0, entries = 0;
  try {
    const zip = await openZip(zipPath);
    await new Promise((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', async entry => {
        try {
          if (++entries > maxEntries) throw new Error('The zip has too many files to extract safely.');
          const name = entry.fileName.replace(/\\/g, '/');
          const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (mode === 0o120000 || (mode && mode !== 0o100000 && mode !== 0o040000)) return zip.readEntry();   // links and special files: skipped
          const parts = name.split('/').filter(Boolean).map(cleanPart);
          if (!parts.length) return zip.readEntry();
          const dest = path.join(tmp, ...parts);
          if (dest !== tmp && !dest.startsWith(tmp + path.sep)) throw new Error('The zip contains a path outside its folder, so it was not extracted.');
          if (name.endsWith('/')) { fs.mkdirSync(dest, { recursive: true }); return zip.readEntry(); }
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          const src = await openStream(zip, entry);
          const counter = new Transform({ transform(chunk, _e, cb) {
            bytes += chunk.length;
            if (bytes > maxBytes) return cb(new Error('The zip is too large to extract safely.'));
            cb(null, chunk);
          } });
          await pipeline(src, counter, fs.createWriteStream(dest, { flags: 'wx', mode: 0o644 }));
          files++; zip.readEntry();
        } catch (e) { zip.close(); reject(e); }
      });
      zip.readEntry();
    });
    if (!files) throw new Error('The zip is empty.');
    const top = fs.readdirSync(tmp);
    let dir;
    if (top.length === 1 && fs.statSync(path.join(tmp, top[0])).isDirectory()) {
      dir = path.join(parentDir, uniqueName(parentDir, cleanPart(base)));
      fs.renameSync(path.join(tmp, top[0]), dir); fs.rmSync(tmp, { recursive: true, force: true });
    } else {
      dir = path.join(parentDir, uniqueName(parentDir, base));
      fs.renameSync(tmp, dir);
    }
    return { dir, files, bytes, wanted: top.length === 1 && path.basename(dir).startsWith(cleanPart(base)) ? cleanPart(base) : base };
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

module.exports = { extractZip, MAX_BYTES, MAX_ENTRIES };
