// Draws the toolbar icons (a white T-shirt on a teal square) as PNG files.
// Run with: node tools/make-icons.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SHIRT = [[0.38, 0.16], [0.17, 0.25], [0.05, 0.45], [0.19, 0.53], [0.25, 0.47], [0.25, 0.86],
  [0.75, 0.86], [0.75, 0.47], [0.81, 0.53], [0.95, 0.45], [0.83, 0.25], [0.62, 0.16], [0.5, 0.25]];

function inside(x, y, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function inRounded(x, y, r) {
  const cx = Math.min(Math.max(x, r), 1 - r); const cy = Math.min(Math.max(y, r), 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
function crc32(buf) {
  let c; const table = [];
  for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size) {
  const S = 4; const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      let bg = 0; let fg = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const u = (x + (sx + 0.5) / S) / size; const v = (y + (sy + 0.5) / S) / size;
        if (inRounded(u, v, 0.22)) { bg++; if (inside(u, v, SHIRT)) fg++; }
      }
      const n = S * S; const a = bg / n; const f = bg ? fg / bg : 0;
      const o = 1 + x * 4;
      row[o] = Math.round(31 + (255 - 31) * f); row[o + 1] = Math.round(122 + (255 - 122) * f);
      row[o + 2] = Math.round(109 + (255 - 109) * f); row[o + 3] = Math.round(a * 255);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
for (const s of [16, 32, 48, 128]) fs.writeFileSync(path.join(__dirname, '..', 'icons', `icon${s}.png`), png(s));
console.log('icons written');
