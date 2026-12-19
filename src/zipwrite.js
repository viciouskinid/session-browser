'use strict';
// Writes a folder into a .zip (v64), the other direction of extract.js. Nothing is held in memory but one chunk: each file is streamed through deflate and
// its size and checksum are written after it (a "data descriptor"), which every unzip tool reads. Rules:
//  - the folder is the single top-level entry, so extracting the zip gives back the same folder,
//  - symbolic links and special files are skipped (never followed, never stored),
//  - it writes to a hidden temporary name beside the result and renames it into place at the end, so a failure leaves no half-written zip,
//  - an existing file is never overwritten ("name.zip", "name (1).zip", ...),
//  - plain zip only: a file or archive over 4 GiB, or over 65,000 entries, is refused with a message (no zip64).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');

const MAX = 0xffffffff, MAX_ENTRIES = 65000;
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (crc, buf) => { let c = ~crc >>> 0; for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const dos = d => ({ time: ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff, date: ((Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff });

function walk(root, rel, out) {   // folders first-in-order, files after; links and special files skipped
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const r = rel ? rel + '/' + e.name : e.name, full = path.join(root, r);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { out.push({ rel: r + '/', full, dir: true }); walk(root, r, out); } else if (e.isFile()) out.push({ rel: r, full, dir: false });
  }
  return out;
}
function uniqueFile(dir, base) {
  let n = base + '.zip', i = 1;
  while (fs.existsSync(path.join(dir, n))) n = `${base} (${i++}).zip`;
  return path.join(dir, n);
}

// folder -> a zip in outDir named after the folder. Returns { path, files, bytes } (bytes = the size of the zip).
async function zipFolder(folder, outDir = path.dirname(folder)) {
  const top = path.basename(folder), list = [{ rel: top + '/', full: folder, dir: true }];
  for (const e of walk(folder, '', [])) list.push({ ...e, rel: top + '/' + e.rel });
  if (list.length > MAX_ENTRIES) throw new Error('The folder has too many files to zip.');
  const tmp = path.join(outDir, '.' + top.slice(0, 40) + '.zipping-' + process.pid + '-' + Date.now());
  const fd = fs.openSync(tmp, 'wx', 0o644);
  let pos = 0, files = 0; const central = [];
  const put = buf => { fs.writeSync(fd, buf); pos += buf.length; };
  try {
    for (const e of list) {
      const name = Buffer.from(e.rel, 'utf8'), st = fs.statSync(e.full), t = dos(st.mtime), offset = pos;
      if (e.dir) {
        const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8); h.writeUInt16LE(t.time, 10); h.writeUInt16LE(t.date, 12); h.writeUInt16LE(name.length, 26);
        put(Buffer.concat([h, name])); central.push({ name, t, offset, crc: 0, csize: 0, usize: 0, method: 0, flags: 0x0800, attr: ((0o040755 << 16) | 0x10) >>> 0 }); continue;
      }
      if (st.size > MAX) throw new Error(`${path.basename(e.full)} is over 4 GiB, which a plain zip cannot hold.`);
      const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0808, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(t.time, 10); h.writeUInt16LE(t.date, 12); h.writeUInt16LE(name.length, 26);
      put(Buffer.concat([h, name]));
      let crc = 0, usize = 0, csize = 0;
      const tap = new Transform({ transform(c, _e, cb) { crc = crc32(crc, c); usize += c.length; cb(null, c); } });
      const sink = new Transform({ transform(c, _e, cb) { csize += c.length; if (pos + c.length > MAX) return cb(new Error('The zip would be over 4 GiB, which a plain zip cannot hold.')); put(c); cb(); } });
      await pipeline(fs.createReadStream(e.full), tap, zlib.createDeflateRaw({ level: 6 }), sink);
      const d = Buffer.alloc(16); d.writeUInt32LE(0x08074b50, 0); d.writeUInt32LE(crc, 4); d.writeUInt32LE(csize, 8); d.writeUInt32LE(usize, 12); put(d);
      files++; central.push({ name, t, offset, crc, csize, usize, method: 8, flags: 0x0808, attr: ((0o100644 << 16)) >>> 0 });
    }
    const cdStart = pos;
    for (const c of central) {
      const h = Buffer.alloc(46); h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(0x031e, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(c.flags, 8); h.writeUInt16LE(c.method, 10); h.writeUInt16LE(c.t.time, 12); h.writeUInt16LE(c.t.date, 14);
      h.writeUInt32LE(c.crc, 16); h.writeUInt32LE(c.csize, 20); h.writeUInt32LE(c.usize, 24); h.writeUInt16LE(c.name.length, 28); h.writeUInt32LE(c.attr, 38); h.writeUInt32LE(c.offset, 42);
      put(Buffer.concat([h, c.name]));
    }
    const cdSize = pos - cdStart, end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10); end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(cdStart, 16);
    put(end); fs.closeSync(fd);
    let dest = uniqueFile(outDir, top);
    for (let k = 0; k < 20; k++) { try { fs.linkSync(tmp, dest); fs.unlinkSync(tmp); break; } catch (e) { if (e.code === 'EEXIST') dest = uniqueFile(outDir, top); else { fs.renameSync(tmp, dest); break; } } }   // link, not rename: it never replaces a file that appeared meanwhile
    if (fs.existsSync(tmp)) fs.renameSync(tmp, dest);
    return { path: dest, files, bytes: fs.statSync(dest).size };
  } catch (e) { try { fs.closeSync(fd); } catch { /* already closed */ } try { fs.unlinkSync(tmp); } catch { /* none */ } throw e; }
}
module.exports = { zipFolder, crc32 };
