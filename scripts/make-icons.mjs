// Generates PNG app icons without dependencies (tiny PNG encoder + signed-distance drawing).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(size, px) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; for (let x = 0; x < size; x++) { const [r, g, b, a] = px(x / size, y / size); const o = y * (size * 4 + 1) + 1 + x * 4; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const sm = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
function icon(u, v) {
  const x = u - 0.5, y = v - 0.5, r = Math.hypot(x, y), a = Math.atan2(y, x);
  let col = mix([28, 34, 24], [10, 12, 9], Math.min(1, r * 1.6));
  // outer ring
  const ring = 1 - sm(0.006, 0.014, Math.abs(r - 0.33));
  col = mix(col, [200, 162, 74], ring);
  // biohazard-ish three lobes
  for (let k = 0; k < 3; k++) {
    const ang = -Math.PI / 2 + k * (2 * Math.PI / 3);
    const cx = Math.cos(ang) * 0.13, cy = Math.sin(ang) * 0.13;
    const d = Math.hypot(x - cx, y - cy);
    const lobe = (1 - sm(0.095, 0.105, d)) * sm(0.045, 0.055, Math.hypot(x - cx * 1.35, y - cy * 1.35));
    col = mix(col, [120, 200, 80], lobe);
  }
  const core = 1 - sm(0.045, 0.055, r);
  col = mix(col, [120, 200, 80], core * sm(0.02, 0.03, r));
  // crosshair ticks
  const tick = (Math.abs(x) < 0.008 || Math.abs(y) < 0.008) && r > 0.36 && r < 0.44 ? 1 : 0;
  col = mix(col, [200, 162, 74], tick);
  void a;
  return [...col, 255];
}
mkdirSync('public/icons', { recursive: true });
for (const [name, s] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180], ['favicon.png', 64]]) writeFileSync('public/icons/' + name, png(s, icon));
console.log('icons ok');
