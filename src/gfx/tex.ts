import * as THREE from 'three';

// Procedural canvas textures (ground, walls, decals, particles). Generated once and cached.
const cache = new Map<string, THREE.CanvasTexture>();
type Draw = (c: CanvasRenderingContext2D, s: number) => void;

function rnd(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function canvasTex(key: string, size: number, draw: Draw, opts: { repeat?: boolean; srgb?: boolean; mip?: boolean } = {}): THREE.CanvasTexture {
  let t = cache.get(key);
  if (t) return t;
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  draw(c, size);
  t = new THREE.CanvasTexture(cv);
  if (opts.repeat !== false) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (opts.mip === false) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  cache.set(key, t);
  return t;
}

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
function speckle(c: CanvasRenderingContext2D, s: number, n: number, seed: number, col: (r: () => number) => string, size: [number, number]) {
  const r = rnd(seed);
  for (let i = 0; i < n; i++) { c.fillStyle = col(r); const w = size[0] + r() * (size[1] - size[0]); c.fillRect(r() * s, r() * s, w, w); }
}
function blotches(c: CanvasRenderingContext2D, s: number, n: number, seed: number, col: (r: () => number) => string, rad: [number, number]) {
  const r = rnd(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * s, y = r() * s, rr = rad[0] + r() * (rad[1] - rad[0]);
    for (const [ox, oy] of [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]]) {
      const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rr);
      const cc = col(r); g.addColorStop(0, cc); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x + ox - rr, y + oy - rr, rr * 2, rr * 2);
    }
  }
}

export const GROUND: Record<string, () => THREE.CanvasTexture> = {
  grass: () => canvasTex('grass', 256, (c, s) => {
    c.fillStyle = '#56713a'; c.fillRect(0, 0, s, s);
    blotches(c, s, 26, 1, r => hsl(80 + r() * 30, 35, 30 + r() * 14, 0.5), [20, 60]);
    speckle(c, s, 2600, 2, r => hsl(70 + r() * 40, 40, 25 + r() * 25, 0.55), [1, 3]);
    speckle(c, s, 300, 3, r => hsl(45, 30, 40 + r() * 10, 0.4), [1, 2]);
  }),
  dirt: () => canvasTex('dirt', 256, (c, s) => {
    c.fillStyle = '#6e5a42'; c.fillRect(0, 0, s, s);
    blotches(c, s, 30, 4, r => hsl(28 + r() * 10, 25, 25 + r() * 20, 0.45), [16, 50]);
    speckle(c, s, 2200, 5, r => hsl(30, 20, 20 + r() * 35, 0.5), [1, 3]);
  }),
  asphalt: () => canvasTex('asphalt', 256, (c, s) => {
    c.fillStyle = '#3b3d40'; c.fillRect(0, 0, s, s);
    blotches(c, s, 18, 6, r => hsl(210, 5, 18 + r() * 16, 0.4), [20, 70]);
    speckle(c, s, 4000, 7, r => hsl(0, 0, 20 + r() * 35, 0.45), [1, 2]);
    const r = rnd(8); c.strokeStyle = 'rgba(20,20,20,0.55)'; c.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) { c.beginPath(); let x = r() * s, y = r() * s; c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; c.lineTo(x, y); } c.stroke(); }
  }),
  concrete: () => canvasTex('concrete', 256, (c, s) => {
    c.fillStyle = '#7a7a76'; c.fillRect(0, 0, s, s);
    blotches(c, s, 22, 9, r => hsl(40, 6, 40 + r() * 20, 0.35), [20, 60]);
    speckle(c, s, 2500, 10, r => hsl(0, 0, 35 + r() * 30, 0.4), [1, 2]);
    c.strokeStyle = 'rgba(40,40,40,0.5)'; c.lineWidth = 2; c.strokeRect(0, 0, s, s);
  }),
  sidewalk: () => canvasTex('sidewalk', 128, (c, s) => {
    c.fillStyle = '#8b8a84'; c.fillRect(0, 0, s, s);
    speckle(c, s, 900, 11, r => hsl(40, 5, 40 + r() * 25, 0.45), [1, 2]);
    c.strokeStyle = 'rgba(50,50,50,0.6)'; c.lineWidth = 2; c.strokeRect(1, 1, s - 2, s - 2);
  }),
  wood: () => canvasTex('wood', 256, (c, s) => {
    const r = rnd(12);
    for (let i = 0; i < 8; i++) {
      c.fillStyle = hsl(28 + r() * 8, 35 + r() * 10, 28 + r() * 10); c.fillRect(0, i * s / 8, s, s / 8);
      for (let k = 0; k < 40; k++) { c.fillStyle = `rgba(30,15,5,${r() * 0.25})`; c.fillRect(r() * s, i * s / 8 + r() * s / 8, 20 + r() * 60, 1); }
      c.fillStyle = 'rgba(20,10,5,0.6)'; c.fillRect(0, i * s / 8, s, 2);
      const off = r() * s; c.fillRect(off, i * s / 8, 2, s / 8);
    }
  }),
  tile: () => canvasTex('tile', 128, (c, s) => {
    const r = rnd(13);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { c.fillStyle = hsl(200, 6, 70 + r() * 8); c.fillRect(x * s / 2, y * s / 2, s / 2, s / 2); }
    speckle(c, s, 300, 14, r2 => hsl(0, 0, 55 + r2() * 20, 0.35), [1, 2]);
    c.strokeStyle = '#5c6264'; c.lineWidth = 3;
    for (let i = 0; i <= 2; i++) { c.beginPath(); c.moveTo(i * s / 2, 0); c.lineTo(i * s / 2, s); c.stroke(); c.beginPath(); c.moveTo(0, i * s / 2); c.lineTo(s, i * s / 2); c.stroke(); }
    blotches(c, s, 4, 15, () => 'rgba(90,80,60,0.25)', [10, 30]);
  }),
  carpet: () => canvasTex('carpet', 128, (c, s) => {
    c.fillStyle = '#6b3434'; c.fillRect(0, 0, s, s);
    speckle(c, s, 2500, 16, r => hsl(0, 35, 22 + r() * 18, 0.5), [1, 2]);
    c.strokeStyle = 'rgba(200,170,90,0.25)'; c.lineWidth = 3; c.strokeRect(8, 8, s - 16, s - 16);
  }),
};

export const WALLTEX = {
  brick: () => canvasTex('brick', 128, (c, s) => {
    c.fillStyle = '#5a4a40'; c.fillRect(0, 0, s, s);
    const r = rnd(20); const rows = 8, bh = s / rows;
    for (let y = 0; y < rows; y++) for (let x = -1; x < 3; x++) {
      const ox = (y % 2) * s / 4;
      c.fillStyle = hsl(12 + r() * 10, 35 + r() * 15, 32 + r() * 12);
      c.fillRect(x * s / 2 + ox + 2, y * bh + 2, s / 2 - 4, bh - 4);
    }
    speckle(c, s, 500, 21, r2 => `rgba(0,0,0,${r2() * 0.25})`, [1, 3]);
  }),
  plaster: () => canvasTex('plaster', 128, (c, s) => {
    c.fillStyle = '#b8b0a0'; c.fillRect(0, 0, s, s);
    blotches(c, s, 10, 22, r => hsl(35, 15, 55 + r() * 15, 0.4), [10, 40]);
    speckle(c, s, 700, 23, r => `rgba(60,50,40,${r() * 0.2})`, [1, 2]);
    c.fillStyle = 'rgba(70,60,50,0.35)'; c.fillRect(0, s - 14, s, 14);
  }),
  concrete: () => canvasTex('cwall', 128, (c, s) => {
    c.fillStyle = '#80817c'; c.fillRect(0, 0, s, s);
    blotches(c, s, 14, 24, r => hsl(60, 4, 38 + r() * 20, 0.4), [10, 40]);
    speckle(c, s, 900, 25, r => `rgba(30,30,30,${r() * 0.3})`, [1, 2]);
    c.fillStyle = 'rgba(30,30,30,0.35)'; c.fillRect(0, 0, s, 3); c.fillRect(0, s / 2, s, 2);
    c.fillStyle = 'rgba(70,50,30,0.18)'; c.fillRect(0, s * 0.7, s, s * 0.3);
  }),
  top: () => canvasTex('walltop', 64, (c, s) => {
    c.fillStyle = '#5e5850'; c.fillRect(0, 0, s, s);
    speckle(c, s, 300, 26, r => `rgba(30,25,20,${r() * 0.35})`, [1, 3]);
    c.strokeStyle = 'rgba(25,22,20,0.7)'; c.lineWidth = 4; c.strokeRect(0, 0, s, s);
  }),
};

/** Soft round particle (white, alpha falloff) */
export const softDot = () => canvasTex('softdot', 64, (c, s) => {
  const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, s, s);
}, { repeat: false, srgb: false });
export const smokeTex = () => canvasTex('smoke', 64, (c, s) => {
  blotches(c, s, 10, 30, r => `rgba(255,255,255,${0.25 + r() * 0.3})`, [8, 18]);
  const g = c.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  c.globalCompositeOperation = 'destination-out'; c.fillStyle = g; c.fillRect(0, 0, s, s);
}, { repeat: false, srgb: false });
export const flashTex = () => canvasTex('flash', 128, (c, s) => {
  const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(0.2, 'rgba(255,220,120,0.9)'); g.addColorStop(0.5, 'rgba(255,140,40,0.35)'); g.addColorStop(1, 'rgba(255,100,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, s, s);
  c.translate(s / 2, s / 2);
  for (let i = 0; i < 6; i++) { c.rotate(Math.PI / 3); c.fillStyle = 'rgba(255,240,180,0.55)'; c.beginPath(); c.moveTo(0, -4); c.lineTo(s * 0.48, 0); c.lineTo(0, 4); c.fill(); }
}, { repeat: false });
export const bloodTex = (v: number) => canvasTex('blood' + v, 128, (c, s) => {
  const r = rnd(40 + v * 7);
  c.fillStyle = 'rgba(110,8,8,0.92)';
  const n = 5 + Math.floor(r() * 6);
  for (let i = 0; i < n; i++) { const a = r() * 6.28, d = r() * s * 0.25, rr = 6 + r() * 18; c.beginPath(); c.arc(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, rr, 0, 7); c.fill(); }
  for (let i = 0; i < 14; i++) { const a = r() * 6.28, d = s * 0.25 + r() * s * 0.2, rr = 1.5 + r() * 4; c.beginPath(); c.arc(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, rr, 0, 7); c.fill(); }
  c.fillStyle = 'rgba(60,0,0,0.5)'; c.beginPath(); c.arc(s / 2, s / 2, 10, 0, 7); c.fill();
}, { repeat: false });
export const ringTex = () => canvasTex('ring', 256, (c, s) => {
  c.translate(s / 2, s / 2);
  const g = c.createRadialGradient(0, 0, s * 0.3, 0, 0, s * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.75, 'rgba(255,255,255,0.15)'); g.addColorStop(0.9, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, s / 2, 0, 7); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 6;
  for (let i = 0; i < 8; i++) { c.beginPath(); c.arc(0, 0, s * 0.39, i * Math.PI / 4, i * Math.PI / 4 + 0.45); c.stroke(); }
}, { repeat: false, srgb: false });
export const beamTex = () => canvasTex('beam', 64, (c, s) => {
  const g = c.createLinearGradient(0, s, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.4, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, s, s);
}, { srgb: false });
export const markTex = (kind: 'loot' | 'lock' | 'search') => canvasTex('mark' + kind, 64, (c, s) => {
  c.translate(s / 2, s / 2);
  c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 6;
  c.fillStyle = kind === 'lock' ? '#ff5a4a' : kind === 'search' ? '#9fd8ff' : '#ffd24a';
  c.beginPath(); c.moveTo(0, -22); c.lineTo(16, 0); c.lineTo(0, 22); c.lineTo(-16, 0); c.closePath(); c.fill();
  c.shadowBlur = 0; c.fillStyle = 'rgba(0,0,0,0.55)'; c.font = 'bold 22px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(kind === 'lock' ? '!' : kind === 'search' ? '?' : '•', 0, 1);
}, { repeat: false });
export const heliTex = () => canvasTex('heli', 256, (c, s) => {
  c.fillStyle = 'rgba(0,0,0,0)'; c.clearRect(0, 0, s, s);
  c.strokeStyle = '#e8c547'; c.lineWidth = 14; c.beginPath(); c.arc(s / 2, s / 2, s * 0.42, 0, 7); c.stroke();
  c.fillStyle = '#e8e4d0'; c.font = 'bold 150px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('H', s / 2, s / 2 + 8);
}, { repeat: false });
export const scorchTex = () => canvasTex('scorch', 128, (c, s) => {
  blotches(c, s, 12, 50, r => `rgba(10,8,6,${0.35 + r() * 0.3})`, [10, 30]);
  const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(15,10,8,0.85)'); g.addColorStop(1, 'rgba(15,10,8,0)');
  c.fillStyle = g; c.fillRect(0, 0, s, s);
}, { repeat: false });
export const lineTex = () => canvasTex('roadline', 64, (c, s) => { c.fillStyle = '#d9b84a'; c.fillRect(0, 0, s, s); speckle(c, s, 200, 60, r => `rgba(60,50,30,${r() * 0.5})`, [1, 3]); });
