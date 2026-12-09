'use strict';

// The gitflow-pr icon as PNG, drawn in code (no image library): browsers install a page as an app
// with a PNG icon, and some (e.g. Brave) ignore SVG ones. Same drawing as FAVICON_SVG in util.js (256x256).

const zlib = require('zlib');

const BLUE = [0x00, 0x52, 0xcc];
const WHITE = [0xff, 0xff, 0xff];

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inRoundRect(x, y) {
  const r = 56, x0 = 8, y0 = 8, x1 = 248, y1 = 248;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.max(x0 + r, Math.min(x1 - r, x));
  const cy = Math.max(y0 + r, Math.min(y1 - r, y));
  return Math.hypot(x - cx, y - cy) <= r;
}

// Colour at a point of the 256x256 drawing, or null when transparent.
function colorAt(x, y) {
  let c = inRoundRect(x, y) ? BLUE : null;
  const segs = [[92, 62, 92, 194], [92, 160, 164, 120], [164, 120, 164, 70]];
  if (segs.some((s) => segDist(x, y, ...s) <= 8)) c = WHITE;
  for (const [cx, cy] of [[92, 62], [92, 194], [164, 70]]) {
    const d = Math.hypot(x - cx, y - cy);
    if (d <= 32) c = d >= 16 ? WHITE : BLUE;
  }
  return c;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

const cache = new Map();

function iconPng(size) {
  if (cache.has(size)) return cache.get(size);
  const ss = 4; // 4x4 samples per pixel, for smooth edges
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = colorAt(((px + (sx + 0.5) / ss) * 256) / size, ((py + (sy + 0.5) / ss) * 256) / size);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
        }
      }
      const o = py * (size * 4 + 1) + 1 + px * 4;
      if (a) { raw[o] = Math.round(r / a); raw[o + 1] = Math.round(g / a); raw[o + 2] = Math.round(b / a); }
      raw[o + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
  cache.set(size, png);
  return png;
}

module.exports = { iconPng };
