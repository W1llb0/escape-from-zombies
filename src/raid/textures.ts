import Phaser from 'phaser';
import { TS, T, TILE_COUNT, rng } from './mapgen';

type Ctx = CanvasRenderingContext2D;
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

function noise(c: Ctx, x0: number, y0: number, w: number, h: number, base: string, cols: string[], n: number, R: () => number, size = 2) {
  c.fillStyle = base; c.fillRect(x0, y0, w, h);
  for (let i = 0; i < n; i++) {
    c.fillStyle = cols[Math.floor(R() * cols.length)];
    c.fillRect(x0 + Math.floor(R() * w), y0 + Math.floor(R() * h), size, size);
  }
}

function drawTile(c: Ctx, t: number, v: number, x: number, y: number) {
  const R = rng(t * 97 + v * 13 + 7);
  const S = TS;
  const grass = () => {
    noise(c, x, y, S, S, '#34492a', ['#2c3f24', '#3d5531', '#425c34', '#2a3a22'], 70, R);
    c.strokeStyle = '#4a6638'; c.lineWidth = 1;
    for (let i = 0; i < 6; i++) { const gx = x + R() * S, gy = y + R() * S; c.beginPath(); c.moveTo(gx, gy); c.lineTo(gx + R() * 2 - 1, gy - 3); c.stroke(); }
  };
  const asphalt = () => {
    noise(c, x, y, S, S, '#2a2c2e', ['#252729', '#313336', '#2e3033', '#1f2123'], 80, R);
    if (v === 3) { c.strokeStyle = '#1b1c1e'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + 4, y + 10); c.lineTo(x + 14, y + 16); c.lineTo(x + 22, y + 14); c.stroke(); }
  };
  switch (t) {
    case T.GRASS: grass(); break;
    case T.ASPHALT: asphalt(); break;
    case T.LINE: asphalt(); c.fillStyle = '#b39a3a'; c.fillRect(x + 4, y + 14, 24, 4); break;
    case T.WOOD: {
      c.fillStyle = '#5c432c'; c.fillRect(x, y, S, S);
      for (let i = 0; i < 4; i++) {
        c.fillStyle = ['#634830', '#57402a', '#5f452d', '#523c27'][(i + v) % 4]; c.fillRect(x, y + i * 8, S, 7);
        c.fillStyle = '#3e2d1d'; c.fillRect(x + ((i * 11 + v * 7) % 28), y + i * 8, 1, 7);
      }
      break;
    }
    case T.TILEF: {
      c.fillStyle = '#7d817c'; c.fillRect(x, y, S, S);
      c.fillStyle = '#6c706b'; c.fillRect(x, y + 15, S, 1); c.fillRect(x + 15, y, 1, S); c.fillRect(x, y, S, 1); c.fillRect(x, y, 1, S);
      if (v === 2) { c.fillStyle = 'rgba(60,40,30,.25)'; c.beginPath(); c.arc(x + 20, y + 10, 5, 0, 7); c.fill(); }
      break;
    }
    case T.CONCRETE: noise(c, x, y, S, S, '#4b4d49', ['#454743', '#52544f', '#40423e'], 70, R); if (v === 1) { c.fillStyle = '#3c3e3a'; c.fillRect(x, y + 31, S, 1); } break;
    case T.DIRT: noise(c, x, y, S, S, '#4a3d2c', ['#423626', '#544532', '#3c3122', '#5a4b36'], 90, R); break;
    case T.CARPET: {
      c.fillStyle = '#4b2629'; c.fillRect(x, y, S, S);
      c.fillStyle = '#5a3033'; for (let i = 0; i < S; i += 8) for (let j = 0; j < S; j += 8) if (((i + j) / 8) % 2 === 0) c.fillRect(x + i, y + j, 8, 8);
      break;
    }
    case T.SIDEWALK: {
      c.fillStyle = '#6a6b66'; c.fillRect(x, y, S, S);
      c.fillStyle = '#5a5b57'; c.fillRect(x, y, S, 1); c.fillRect(x, y, 1, S); c.fillRect(x + 16, y, 1, S); c.fillRect(x, y + 16, S, 1);
      noise(c, x + 1, y + 1, 0, 0, '#000', ['#000'], 0, R);
      break;
    }
    case T.WALL: {
      c.fillStyle = '#6e3a2c'; c.fillRect(x, y, S, S);
      c.fillStyle = '#4d281e';
      for (let row = 0; row < 4; row++) { c.fillRect(x, y + row * 8 + 7, S, 1); for (let k = 0; k < 3; k++) c.fillRect(x + ((k * 12 + (row % 2) * 6) % S), y + row * 8, 1, 8); }
      c.fillStyle = 'rgba(255,220,200,.10)'; c.fillRect(x, y, S, 3);
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x, y + S - 3, S, 3);
      break;
    }
    case T.CWALL: {
      c.fillStyle = '#62645f'; c.fillRect(x, y, S, S);
      c.fillStyle = '#555752'; c.fillRect(x + 2, y + 2, S - 4, S - 4);
      c.fillStyle = '#6c6e68'; c.fillRect(x + 4, y + 4, S - 8, S - 8);
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x, y + S - 3, S, 3);
      break;
    }
    case T.WINDOW: {
      c.fillStyle = '#6e3a2c'; c.fillRect(x, y, S, S);
      c.fillStyle = '#3a2a22'; c.fillRect(x + 3, y + 3, S - 6, S - 6);
      c.fillStyle = '#7fa6b8'; c.fillRect(x + 5, y + 5, S - 10, S - 10);
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x + 7, y + 7, 6, 3);
      c.strokeStyle = '#2f2a26'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + 16, y + 5); c.lineTo(x + 16, y + 27); c.stroke();
      break;
    }
    case T.FENCE: {
      grass();
      c.strokeStyle = '#8b8e86'; c.lineWidth = 1;
      for (let i = -S; i < S; i += 5) { c.beginPath(); c.moveTo(x + i, y); c.lineTo(x + i + S, y + S); c.stroke(); c.beginPath(); c.moveTo(x + i + S, y); c.lineTo(x + i, y + S); c.stroke(); }
      c.fillStyle = '#5d5f59'; c.fillRect(x + 14, y + 14, 4, 4);
      break;
    }
    case T.TREE: {
      grass();
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(x + 18, y + 19, 15, 0, 7); c.fill();
      const g = ['#1f3a1c', '#23421f', '#284a22'][v % 3];
      c.fillStyle = g; c.beginPath(); c.arc(x + 16, y + 16, 15, 0, 7); c.fill();
      c.fillStyle = 'rgba(120,170,90,.25)';
      for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(x + 9 + R() * 14, y + 8 + R() * 14, 4 + R() * 3, 0, 7); c.fill(); }
      break;
    }
    case T.BUSH: {
      grass();
      c.fillStyle = '#2d4a24';
      for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(x + 8 + R() * 16, y + 8 + R() * 16, 5 + R() * 4, 0, 7); c.fill(); }
      break;
    }
    case T.LOCKED: {
      c.fillStyle = '#3b3f45'; c.fillRect(x, y, S, S);
      c.fillStyle = '#545a62'; c.fillRect(x + 3, y + 3, S - 6, S - 6);
      c.fillStyle = '#9b2c2c'; c.fillRect(x + 3, y + 13, S - 6, 6);
      c.fillStyle = '#d8b13a'; c.fillRect(x + 13, y + 11, 6, 10);
      c.fillStyle = '#3b3f45'; c.fillRect(x + 15, y + 14, 2, 4);
      break;
    }
    case T.HELI: {
      noise(c, x, y, S, S, '#4d4f4a', ['#474944', '#53554f'], 50, R);
      c.strokeStyle = '#c9a43a'; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, S - 2, S - 2);
      break;
    }
  }
}

function tileset(): HTMLCanvasElement {
  const cv = canvas(TS * 4, TS * TILE_COUNT);
  const c = cv.getContext('2d')!;
  for (let t = 0; t < TILE_COUNT; t++) for (let v = 0; v < 4; v++) drawTile(c, t, v, v * TS, t * TS);
  return cv;
}

// ---------- characters (facing right) ----------
interface CharStyle { body: string; body2: string; head: string; hair?: string; band?: string; r: number; arms: 'gun' | 'claw'; pack?: string; armor?: string; extra?: (c: Ctx, s: number) => void }
function drawChar(st: CharStyle): HTMLCanvasElement {
  const s = 64; const cv = canvas(s, s); const c = cv.getContext('2d')!;
  const cx = s / 2, cy = s / 2, r = st.r;
  c.save();
  // shadow
  c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(cx + 2, cy + 3, r + 2, r + 1, 0, 0, 7); c.fill();
  // backpack
  if (st.pack) { c.fillStyle = st.pack; c.beginPath(); c.roundRect(cx - r - 4, cy - r * 0.6, r * 0.9, r * 1.2, 3); c.fill(); }
  // arms
  if (st.arms === 'claw') {
    c.fillStyle = st.body2;
    c.beginPath(); c.roundRect(cx, cy - r * 0.85, r * 1.25, r * 0.38, 3); c.fill();
    c.beginPath(); c.roundRect(cx, cy + r * 0.48, r * 1.15, r * 0.38, 3); c.fill();
    c.fillStyle = st.head;
    c.beginPath(); c.arc(cx + r * 1.28, cy - r * 0.66, r * 0.24, 0, 7); c.fill();
    c.beginPath(); c.arc(cx + r * 1.18, cy + r * 0.67, r * 0.24, 0, 7); c.fill();
  } else {
    c.fillStyle = st.body2;
    c.beginPath(); c.roundRect(cx, cy - r * 0.6, r * 1.0, r * 0.34, 3); c.fill();
    c.beginPath(); c.roundRect(cx, cy + r * 0.12, r * 1.05, r * 0.34, 3); c.fill();
    c.fillStyle = st.head;
    c.beginPath(); c.arc(cx + r * 1.0, cy - r * 0.3, r * 0.2, 0, 7); c.fill();
    c.beginPath(); c.arc(cx + r * 1.0, cy + r * 0.25, r * 0.2, 0, 7); c.fill();
  }
  // torso
  c.fillStyle = st.body; c.beginPath(); c.ellipse(cx, cy, r * 0.72, r, 0, 0, 7); c.fill();
  if (st.armor) { c.fillStyle = st.armor; c.beginPath(); c.ellipse(cx + 1, cy, r * 0.55, r * 0.78, 0, 0, 7); c.fill(); }
  c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(cx, cy, r * 0.72, r, 0, 0, 7); c.stroke();
  // head
  c.fillStyle = st.head; c.beginPath(); c.arc(cx + 2, cy, r * 0.5, 0, 7); c.fill();
  if (st.hair) { c.fillStyle = st.hair; c.beginPath(); c.arc(cx, cy, r * 0.5, Math.PI * 0.55, Math.PI * 1.45); c.fill(); }
  if (st.band) { c.fillStyle = st.band; c.fillRect(cx - 2, cy - r * 0.5, 5, r); }
  st.extra?.(c, s);
  c.restore();
  return cv;
}

function drawGun(kind: string): HTMLCanvasElement {
  const cv = canvas(64, 16); const c = cv.getContext('2d')!;
  const L: Record<string, number> = { pistol: 14, revolver: 16, smg: 22, rifle: 30, shotgun: 30, sniper: 38, lmg: 36, melee: 20 };
  const len = L[kind] ?? 20;
  if (kind === 'melee') {
    c.fillStyle = '#6b4a2e'; c.fillRect(0, 7, 10, 3);
    c.fillStyle = '#b8bcc0'; c.fillRect(10, 6, len - 8, 4);
    return cv;
  }
  c.fillStyle = '#1c1d1f'; c.fillRect(0, 5, len * 0.55, 6);
  c.fillStyle = '#2b2d30'; c.fillRect(len * 0.4, 6, len * 0.6, 4);
  if (kind === 'rifle' || kind === 'lmg' || kind === 'smg') { c.fillStyle = '#151617'; c.fillRect(len * 0.3, 10, 4, 5); }
  if (kind === 'sniper') { c.fillStyle = '#0f1011'; c.fillRect(len * 0.25, 2, 10, 3); }
  if (kind === 'shotgun') { c.fillStyle = '#5b3d25'; c.fillRect(0, 5, 8, 6); }
  return cv;
}

function simple(w: number, h: number, f: (c: Ctx) => void) { const cv = canvas(w, h); f(cv.getContext('2d')!); return cv; }
const box = (c: Ctx, x: number, y: number, w: number, h: number, fill: string, stroke = 'rgba(0,0,0,.5)', r = 3) => {
  c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.roundRect(x + 2, y + 3, w, h, r); c.fill();
  c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
  c.strokeStyle = stroke; c.lineWidth = 1.5; c.stroke();
};

export function makeTextures(scene: Phaser.Scene) {
  const tx = scene.textures;
  if (tx.exists('tiles')) return;
  tx.addCanvas('tiles', tileset());

  const ST: Record<string, CharStyle> = {
    player: { body: '#3f5b3a', body2: '#344c30', head: '#d9b38c', hair: '#3b2a1e', r: 13, arms: 'gun', pack: '#5a4a32', armor: undefined },
    bandit: { body: '#3a3330', body2: '#2c2624', head: '#c99d78', band: '#9b2626', r: 13, arms: 'gun' },
    boss: { body: '#1e1e1e', body2: '#141414', head: '#b88a68', band: '#c22', r: 16, arms: 'gun', armor: '#3b3b3b' },
    z_walker: { body: '#51604a', body2: '#46543f', head: '#8fa07a', r: 13, arms: 'claw', extra: c => { c.fillStyle = '#6b1d1d'; c.fillRect(26, 30, 6, 4); } },
    z_runner: { body: '#6a6a48', body2: '#5a5a3d', head: '#b0b48a', r: 11, arms: 'claw', extra: c => { c.fillStyle = '#7a1d1d'; c.fillRect(30, 26, 4, 6); } },
    z_brute: { body: '#3e4a3a', body2: '#334030', head: '#7b8a69', r: 20, arms: 'claw', extra: c => { c.fillStyle = '#5b1515'; c.fillRect(24, 22, 8, 6); c.fillRect(28, 38, 6, 5); } },
    z_spitter: { body: '#4d4560', body2: '#403a52', head: '#9a8fb0', r: 13, arms: 'claw', extra: c => { c.fillStyle = '#9acd32'; for (const [x, y] of [[28, 26], [34, 36], [26, 37]]) { c.beginPath(); c.arc(x, y, 2.5, 0, 7); c.fill(); } } },
  };
  for (const [k, st] of Object.entries(ST)) tx.addCanvas('ch_' + k, drawChar(st));
  for (const k of ['pistol', 'revolver', 'smg', 'rifle', 'shotgun', 'sniper', 'lmg', 'melee']) tx.addCanvas('gun_' + k, drawGun(k));

  // corpses & blood
  for (let i = 0; i < 4; i++) tx.addCanvas('blood' + i, simple(48, 48, c => {
    const R = rng(i * 31 + 5); c.fillStyle = 'rgba(110,12,12,.75)';
    for (let k = 0; k < 7; k++) { c.beginPath(); c.arc(24 + (R() - 0.5) * 24, 24 + (R() - 0.5) * 24, 3 + R() * 7, 0, 7); c.fill(); }
  }));
  tx.addCanvas('acidpool', simple(48, 48, c => { c.fillStyle = 'rgba(140,200,40,.5)'; c.beginPath(); c.arc(24, 24, 18, 0, 7); c.fill(); }));

  // containers
  const C: Record<string, (c: Ctx) => void> = {
    crate: c => { box(c, 3, 3, 26, 26, '#7a5a34'); c.strokeStyle = '#4f3920'; c.lineWidth = 2; c.beginPath(); c.moveTo(5, 5); c.lineTo(27, 27); c.moveTo(27, 5); c.lineTo(5, 27); c.stroke(); },
    cabinet: c => { box(c, 2, 4, 28, 24, '#5d5244'); c.fillStyle = '#3d352b'; c.fillRect(15, 6, 2, 20); c.fillStyle = '#c0b090'; c.fillRect(11, 14, 2, 4); c.fillRect(19, 14, 2, 4); },
    fridge: c => { box(c, 4, 2, 24, 28, '#cfd3cf'); c.fillStyle = '#9aa09a'; c.fillRect(4, 12, 24, 2); c.fillStyle = '#555'; c.fillRect(24, 5, 2, 5); },
    medbox: c => { box(c, 4, 4, 24, 24, '#e6e6e2'); c.fillStyle = '#c62828'; c.fillRect(13, 8, 6, 16); c.fillRect(8, 13, 16, 6); },
    toolbox: c => { box(c, 3, 8, 26, 16, '#b23a2a'); c.fillStyle = '#333'; c.fillRect(11, 5, 10, 4); },
    weaponbox: c => { box(c, 1, 6, 30, 20, '#3e4a2c'); c.fillStyle = '#c9b45a'; c.font = 'bold 9px sans-serif'; c.fillText('ARMY', 5, 19); },
    safe: c => { box(c, 4, 4, 24, 24, '#2d3034'); c.strokeStyle = '#8a8f95'; c.lineWidth = 2; c.beginPath(); c.arc(16, 16, 6, 0, 7); c.stroke(); c.fillStyle = '#8a8f95'; c.fillRect(15, 9, 2, 4); },
    body: c => { c.fillStyle = 'rgba(100,10,10,.6)'; c.beginPath(); c.ellipse(16, 18, 14, 10, 0, 0, 7); c.fill(); c.fillStyle = '#4a4a40'; c.beginPath(); c.ellipse(16, 16, 7, 10, 1.2, 0, 7); c.fill(); c.fillStyle = '#a38a70'; c.beginPath(); c.arc(24, 12, 4, 0, 7); c.fill(); },
    pc: c => { box(c, 2, 8, 28, 18, '#6b5236'); c.fillStyle = '#222'; c.fillRect(8, 9, 16, 10); c.fillStyle = '#2a4a5a'; c.fillRect(9, 10, 14, 8); },
    dumpster: c => { box(c, 1, 5, 30, 22, '#2f5235'); c.fillStyle = '#244129'; c.fillRect(3, 7, 26, 4); },
    register: c => { box(c, 6, 8, 20, 16, '#3a3d40'); c.fillStyle = '#7fbf7f'; c.fillRect(9, 10, 14, 4); },
    jacket: c => { c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(17, 18, 11, 8, 0, 0, 7); c.fill(); c.fillStyle = '#5a4a3a'; c.beginPath(); c.moveTo(6, 8); c.lineTo(26, 8); c.lineTo(28, 26); c.lineTo(4, 26); c.fill(); c.fillStyle = '#3a2e24'; c.fillRect(15, 8, 2, 18); },
    ammobox: c => { box(c, 4, 8, 24, 16, '#4f5a33'); c.fillStyle = '#d0c070'; c.fillRect(8, 12, 16, 3); },
    lab: c => { box(c, 2, 4, 28, 24, '#c8d0d8'); c.fillStyle = '#5ab0d0'; for (let i = 0; i < 3; i++) c.fillRect(6 + i * 8, 9, 4, 14); },
    pile: c => { c.fillStyle = '#6b5a40'; c.beginPath(); c.ellipse(16, 18, 10, 7, 0.3, 0, 7); c.fill(); c.fillStyle = '#8a7350'; c.fillRect(10, 11, 8, 7); },
  };
  for (const [k, f] of Object.entries(C)) tx.addCanvas('c_' + k, simple(32, 32, f));

  // props
  const PR: Record<string, [number, number, (c: Ctx) => void]> = {
    bed: [32, 32, c => { box(c, 2, 2, 28, 28, '#6a6f80'); c.fillStyle = '#d8d8d0'; c.fillRect(4, 4, 24, 8); }],
    table: [32, 32, c => { box(c, 3, 3, 26, 26, '#6e5236'); }],
    sofa: [32, 32, c => { box(c, 2, 4, 28, 24, '#4a3550'); c.fillStyle = '#3a2840'; c.fillRect(2, 4, 28, 6); }],
    shelf: [32, 32, c => { box(c, 1, 6, 30, 20, '#5a4a38'); c.fillStyle = '#7a6a50'; c.fillRect(4, 9, 6, 6); c.fillRect(13, 9, 5, 7); c.fillRect(21, 10, 7, 5); c.fillRect(6, 18, 8, 5); }],
    desk: [32, 32, c => { box(c, 2, 5, 28, 22, '#5d4630'); c.fillStyle = '#ddd'; c.fillRect(6, 9, 8, 6); }],
    pallet: [32, 32, c => { box(c, 3, 3, 26, 26, '#8a6c40'); c.fillStyle = '#6a5230'; c.fillRect(3, 9, 26, 3); c.fillRect(3, 20, 26, 3); }],
    barrel: [32, 32, c => { c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(18, 19, 12, 0, 7); c.fill(); c.fillStyle = '#2f4f6f'; c.beginPath(); c.arc(16, 16, 12, 0, 7); c.fill(); c.strokeStyle = '#1f3448'; c.lineWidth = 2; c.beginPath(); c.arc(16, 16, 8, 0, 7); c.stroke(); }],
    tires: [32, 32, c => { c.fillStyle = '#1a1a1a'; c.beginPath(); c.arc(16, 16, 12, 0, 7); c.fill(); c.fillStyle = '#333'; c.beginPath(); c.arc(16, 16, 5, 0, 7); c.fill(); }],
    sandbag: [32, 32, c => { for (let i = 0; i < 3; i++) { c.fillStyle = ['#8a7a52', '#7d6f4a', '#958459'][i]; c.beginPath(); c.ellipse(6 + i * 10, 16, 7, 10, 0, 0, 7); c.fill(); } }],
    car_v: [64, 96, c => {
      const col = ['#5a2a2a', '#2a3a5a', '#4a4a4a', '#5a5a3a'][Math.floor(Math.random() * 4)];
      c.fillStyle = 'rgba(0,0,0,.4)'; c.beginPath(); c.roundRect(8, 6, 52, 88, 10); c.fill();
      c.fillStyle = col; c.beginPath(); c.roundRect(5, 3, 52, 88, 10); c.fill();
      c.fillStyle = '#1e2a30'; c.beginPath(); c.roundRect(11, 18, 40, 16, 4); c.fill(); c.beginPath(); c.roundRect(11, 64, 40, 12, 4); c.fill();
      c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(13, 38, 36, 24);
      c.fillStyle = '#d8d0a0'; c.fillRect(9, 4, 8, 3); c.fillRect(45, 4, 8, 3);
    }],
    heli: [96, 96, c => { c.strokeStyle = '#d8b440'; c.lineWidth = 4; c.beginPath(); c.arc(48, 48, 40, 0, 7); c.stroke(); c.fillStyle = '#d8b440'; c.font = 'bold 48px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('H', 48, 50); }],
  };
  for (const [k, [w, h, f]] of Object.entries(PR)) tx.addCanvas('p_' + k, simple(w, h, f));

  // fx
  tx.addCanvas('fx_flash', simple(32, 32, c => { const g = c.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,240,180,1)'); g.addColorStop(0.4, 'rgba(255,180,60,.8)'); g.addColorStop(1, 'rgba(255,120,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); }));
  tx.addCanvas('fx_spark', simple(8, 8, c => { c.fillStyle = '#ffd27a'; c.fillRect(2, 2, 4, 4); }));
  tx.addCanvas('fx_dot', simple(8, 8, c => { c.fillStyle = '#fff'; c.beginPath(); c.arc(4, 4, 4, 0, 7); c.fill(); }));
  tx.addCanvas('fx_smoke', simple(32, 32, c => { const g = c.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(120,120,120,.6)'); g.addColorStop(1, 'rgba(120,120,120,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); }));
  tx.addCanvas('fx_fire', simple(32, 32, c => { const g = c.createRadialGradient(16, 18, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,230,120,1)'); g.addColorStop(0.5, 'rgba(255,110,20,.8)'); g.addColorStop(1, 'rgba(200,40,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); }));
  tx.addCanvas('fx_grenade', simple(12, 12, c => { c.fillStyle = '#3b4a2a'; c.beginPath(); c.arc(6, 6, 5, 0, 7); c.fill(); c.fillStyle = '#999'; c.fillRect(5, 0, 2, 3); }));
  tx.addCanvas('fx_spit', simple(14, 14, c => { c.fillStyle = '#9acd32'; c.beginPath(); c.arc(7, 7, 5, 0, 7); c.fill(); c.fillStyle = '#d4ff70'; c.beginPath(); c.arc(5, 5, 2, 0, 7); c.fill(); }));
  tx.addCanvas('fx_ring', simple(128, 128, c => { c.strokeStyle = 'rgba(120,255,140,.9)'; c.lineWidth = 4; c.setLineDash([10, 8]); c.beginPath(); c.arc(64, 64, 58, 0, 7); c.stroke(); c.fillStyle = 'rgba(80,255,120,.12)'; c.beginPath(); c.arc(64, 64, 58, 0, 7); c.fill(); }));
}
