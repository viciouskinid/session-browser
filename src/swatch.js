'use strict';
// A round colour dot as a PNG (v61): the picture beside each colour in the Highlight submenu of the account's right-click menu. A native menu cannot draw
// CSS, so the dot is made here from the colour: a filled circle with a soft edge and a thin darker rim, 32 x 32 px (shown at 16 for sharp screens).
const zlib = require('zlib');
const HEX = /^#[0-9a-f]{6}$/i;
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
function dot(hex, size = 32) {
  if (!HEX.test(String(hex))) throw new Error('Not a colour');
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  const rim = [Math.round(r * 0.6), Math.round(g * 0.6), Math.round(b * 0.6)];
  const raw = Buffer.alloc((size * 4 + 1) * size), R = size / 2 - 3, c = size / 2 - 0.5;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c), o = y * (size * 4 + 1) + 1 + x * 4;
      const a = Math.max(0, Math.min(1, R + 0.5 - d)), edge = d > R - 1.6 ? 1 : 0;   // inside the circle, and on its rim
      const col = edge ? rim : [r, g, b];
      raw[o] = col[0]; raw[o + 1] = col[1]; raw[o + 2] = col[2]; raw[o + 3] = Math.round(a * 255);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
module.exports = { dot };
