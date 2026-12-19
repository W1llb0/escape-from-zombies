import type { LocationDef, ZType } from '../data/world';

export const TS = 32;

// Tile visuals
export const T = {
  GRASS: 0, ASPHALT: 1, WOOD: 2, TILEF: 3, CONCRETE: 4, DIRT: 5, CARPET: 6, LINE: 7,
  WALL: 8, CWALL: 9, WINDOW: 10, FENCE: 11, TREE: 12, LOCKED: 13, BUSH: 14, SIDEWALK: 15, HELI: 16,
} as const;
export const TILE_COUNT = 17;

// Physics flags
export const F_SOLID = 1, F_OPAQUE = 2, F_BULLET = 4;

export interface ContainerSpawn { x: number; y: number; type: string; locked?: string; quest?: string }
export interface Prop { x: number; y: number; kind: string; rot: number; w: number; h: number }
export interface ExtractDef { x: number; y: number; name: string; kind: 'normal' | 'flare' | 'closed' }
export interface ZombieSpawn { x: number; y: number; type: ZType }
export interface BanditSpawn { x: number; y: number; boss?: boolean; guard?: boolean }
export interface LockedDoor { x: number; y: number; key: string }

export interface MapData {
  w: number; h: number;
  tiles: Uint8Array;
  flags: Uint8Array;
  containers: ContainerSpawn[];
  props: Prop[];
  extracts: ExtractDef[];
  zombies: ZombieSpawn[];
  bandits: BanditSpawn[];
  doors: LockedDoor[];
  spawn: { x: number; y: number };
}

// Seeded RNG
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface Rect { x: number; y: number; w: number; h: number }
type Kind = 'house' | 'shop' | 'warehouse' | 'office' | 'garage' | 'pharmacy' | 'police' | 'lab' | 'clinic' | 'shed';

export function generateMap(loc: LocationDef, seed = Date.now()): MapData {
  const R = rng(seed);
  const ri = (a: number, b: number) => a + Math.floor(R() * (b - a + 1));
  const pick = <X>(a: X[]): X => a[Math.floor(R() * a.length)];
  const [W, H] = loc.size;
  const tiles = new Uint8Array(W * H);
  const flags = new Uint8Array(W * H);
  const reserved = new Uint8Array(W * H); // 1 = road/building, prevents overlap
  const idx = (x: number, y: number) => y * W + x;
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const set = (x: number, y: number, t: number) => {
    if (!inb(x, y)) return;
    tiles[idx(x, y)] = t;
    flags[idx(x, y)] = flagFor(t);
  };
  const get = (x: number, y: number) => inb(x, y) ? tiles[idx(x, y)] : T.WALL;
  const solid = (x: number, y: number) => !inb(x, y) || (flags[idx(x, y)] & F_SOLID) !== 0;

  const containers: ContainerSpawn[] = [];
  const props: Prop[] = [];
  const doors: LockedDoor[] = [];
  const occupied = new Set<number>(); // tiles with containers/props

  const style = loc.style;
  const ground = style === 'suburb' ? T.GRASS : style === 'industrial' ? T.DIRT : T.CONCRETE;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, ground);
  // ground variation patches
  for (let i = 0; i < (W * H) / 120; i++) {
    const cx = ri(0, W - 1), cy = ri(0, H - 1), r = ri(1, 3);
    const t = style === 'suburb' ? pick([T.DIRT, T.GRASS]) : style === 'industrial' ? pick([T.CONCRETE, T.GRASS, T.DIRT]) : pick([T.ASPHALT, T.DIRT, T.CONCRETE]);
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (inb(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= r * r) set(x, y, t);
  }

  // ---------- roads ----------
  const roadW = style === 'city' ? 4 : 3;
  const block = style === 'city' ? 22 : style === 'industrial' ? 26 : 24;
  const vRoads: number[] = [], hRoads: number[] = [];
  for (let x = ri(10, 16); x < W - 8; x += block + ri(-2, 3)) vRoads.push(x);
  for (let y = ri(9, 14); y < H - 8; y += block - 4 + ri(-2, 3)) hRoads.push(y);
  const paveRoad = (x0: number, y0: number, w: number, h: number, vertical: boolean) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      if (!inb(x, y)) continue;
      set(x, y, T.ASPHALT); reserved[idx(x, y)] = 1;
      const mid = vertical ? x === x0 + Math.floor(w / 2) && w % 2 === 1 : y === y0 + Math.floor(h / 2) && h % 2 === 1;
      if (mid && (vertical ? y : x) % 3 === 0) set(x, y, T.LINE);
    }
  };
  for (const x of vRoads) paveRoad(x, 0, roadW, H, true);
  for (const y of hRoads) paveRoad(0, y, W, roadW, false);
  // sidewalks in city
  if (style === 'city') {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (reserved[idx(x, y)]) continue;
      const nearRoad = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => inb(x + dx, y + dy) && (get(x + dx, y + dy) === T.ASPHALT || get(x + dx, y + dy) === T.LINE) && reserved[idx(x + dx, y + dy)]);
      if (nearRoad) { set(x, y, T.SIDEWALK); }
    }
  }

  // ---------- blocks ----------
  const xs = [0, ...vRoads.map(v => [v, v + roadW]).flat(), W];
  const ys = [0, ...hRoads.map(v => [v, v + roadW]).flat(), H];
  const blocks: Rect[] = [];
  for (let i = 0; i < xs.length; i += 2) for (let j = 0; j < ys.length; j += 2) {
    const x0 = xs[i] + 2, x1 = xs[i + 1] - 2, y0 = ys[j] + 2, y1 = ys[j + 1] - 2;
    if (x1 - x0 >= 8 && y1 - y0 >= 7) blocks.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }

  const areaFree = (r: Rect, pad = 1) => {
    for (let y = r.y - pad; y < r.y + r.h + pad; y++) for (let x = r.x - pad; x < r.x + r.w + pad; x++)
      if (!inb(x, y) || reserved[idx(x, y)]) return false;
    return true;
  };
  const reserve = (r: Rect) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (inb(x, y)) reserved[idx(x, y)] = 1; };

  const addContainer = (x: number, y: number, type: string, locked?: string) => {
    if (occupied.has(idx(x, y))) return false;
    occupied.add(idx(x, y));
    flags[idx(x, y)] |= F_SOLID | F_BULLET;
    containers.push({ x, y, type, locked });
    return true;
  };
  const addProp = (x: number, y: number, kind: string, w = 1, h = 1, rot = 0, blocks = true) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      if (!inb(xx, yy) || occupied.has(idx(xx, yy))) return false;
    }
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      occupied.add(idx(xx, yy));
      if (blocks) flags[idx(xx, yy)] |= F_SOLID | F_BULLET;
    }
    props.push({ x, y, kind, w, h, rot });
    return true;
  };

  const buildingKinds: Kind[] = [];
  const specials: Kind[] = style === 'suburb' ? ['pharmacy', 'shop', 'clinic'] : style === 'industrial' ? ['warehouse', 'garage', 'lab', 'office'] : ['police', 'pharmacy', 'lab', 'clinic', 'shop'];

  // Building generator: returns rooms
  const makeBuilding = (r: Rect, kind: Kind) => {
    reserve({ x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 });
    const wallT = kind === 'warehouse' || kind === 'garage' || kind === 'lab' || kind === 'police' ? T.CWALL : T.WALL;
    const floorT = kind === 'warehouse' || kind === 'garage' ? T.CONCRETE : kind === 'house' ? pick([T.WOOD, T.WOOD, T.CARPET]) : kind === 'shed' ? T.WOOD : T.TILEF;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const edge = x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1;
      set(x, y, edge ? wallT : floorT);
    }
    // BSP rooms
    const rooms: Rect[] = [];
    const split = (rr: Rect, depth: number) => {
      const canV = rr.w >= 9, canH = rr.h >= 8;
      const big = kind === 'warehouse' || kind === 'garage';
      if (depth > (big ? 1 : 3) || (!canV && !canH) || (depth > 0 && R() < 0.2)) { rooms.push(rr); return; }
      const vertical = canV && (!canH || rr.w > rr.h ? true : R() < 0.5);
      if (vertical) {
        const sx = rr.x + ri(4, rr.w - 5);
        for (let y = rr.y; y < rr.y + rr.h; y++) set(sx, y, wallT);
        const dy = ri(rr.y + 1, rr.y + rr.h - 2);
        set(sx, dy, floorT); if (rr.h > 6 && R() < 0.4) set(sx, Math.min(dy + 1, rr.y + rr.h - 2), floorT);
        split({ x: rr.x, y: rr.y, w: sx - rr.x, h: rr.h }, depth + 1);
        split({ x: sx + 1, y: rr.y, w: rr.x + rr.w - sx - 1, h: rr.h }, depth + 1);
      } else {
        const sy = rr.y + ri(3, rr.h - 4);
        for (let x = rr.x; x < rr.x + rr.w; x++) set(x, sy, wallT);
        const dx = ri(rr.x + 1, rr.x + rr.w - 2);
        set(dx, sy, floorT); if (rr.w > 6 && R() < 0.4) set(Math.min(dx + 1, rr.x + rr.w - 2), sy, floorT);
        split({ x: rr.x, y: rr.y, w: rr.w, h: sy - rr.y }, depth + 1);
        split({ x: rr.x, y: sy + 1, w: rr.w, h: rr.y + rr.h - sy - 1 }, depth + 1);
      }
    };
    split({ x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 }, 0);
    // exterior doors
    const nDoors = r.w * r.h > 120 ? 2 + (R() < 0.5 ? 1 : 0) : 1 + (R() < 0.4 ? 1 : 0);
    const sides = [0, 1, 2, 3].sort(() => R() - 0.5);
    for (let i = 0; i < nDoors; i++) {
      const s = sides[i % 4];
      for (let tries = 0; tries < 12; tries++) {
        let x = 0, y = 0;
        if (s === 0) { x = ri(r.x + 1, r.x + r.w - 3); y = r.y; }
        if (s === 1) { x = ri(r.x + 1, r.x + r.w - 3); y = r.y + r.h - 1; }
        if (s === 2) { x = r.x; y = ri(r.y + 1, r.y + r.h - 3); }
        if (s === 3) { x = r.x + r.w - 1; y = ri(r.y + 1, r.y + r.h - 3); }
        const inX = s === 2 ? x + 1 : s === 3 ? x - 1 : x;
        const inY = s === 0 ? y + 1 : s === 1 ? y - 1 : y;
        if (solid(inX, inY)) continue;
        const wide = kind === 'warehouse' || kind === 'garage' ? 3 : R() < 0.3 ? 2 : 1;
        for (let k = 0; k < wide; k++) {
          const xx = s < 2 ? x + k : x, yy = s < 2 ? y : y + k;
          if ((s < 2 && xx < r.x + r.w - 1) || (s >= 2 && yy < r.y + r.h - 1)) set(xx, yy, floorT);
        }
        break;
      }
    }
    // windows
    if (kind !== 'warehouse' && kind !== 'lab' && kind !== 'garage') {
      for (let x = r.x + 2; x < r.x + r.w - 2; x++) for (const y of [r.y, r.y + r.h - 1])
        if (get(x, y) === wallT && R() < 0.22 && get(x - 1, y) === wallT && get(x + 1, y) === wallT) set(x, y, T.WINDOW);
      for (let y = r.y + 2; y < r.y + r.h - 2; y++) for (const x of [r.x, r.x + r.w - 1])
        if (get(x, y) === wallT && R() < 0.22 && get(x, y - 1) === wallT && get(x, y + 1) === wallT) set(x, y, T.WINDOW);
    }
    return { rooms, wallT, floorT };
  };

  const isDoorway = (x: number, y: number) => {
    // floor tile in a wall line (walls on two opposite sides)
    const s = (a: number, b: number) => solid(a, b) && get(a, b) !== T.TREE;
    return (s(x - 1, y) && s(x + 1, y) && !s(x, y - 1) && !s(x, y + 1)) || (s(x, y - 1) && s(x, y + 1) && !s(x - 1, y) && !s(x + 1, y));
  };
  const nearDoor = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!solid(x + dx, y + dy) && isDoorway(x + dx, y + dy)) return true;
    return false;
  };
  // free cells along room walls
  const wallCells = (rm: Rect) => {
    const out: [number, number][] = [];
    for (let y = rm.y; y < rm.y + rm.h; y++) for (let x = rm.x; x < rm.x + rm.w; x++) {
      if (solid(x, y) || occupied.has(idx(x, y))) continue;
      const touches = solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1);
      if (touches && !nearDoor(x, y)) out.push([x, y]);
    }
    return out.sort(() => R() - 0.5);
  };

  const roomContainers: Record<Kind, string[]> = {
    house: ['fridge', 'cabinet', 'jacket', 'cabinet', 'medbox', 'pc', 'crate'],
    shop: ['register', 'cabinet', 'fridge', 'crate', 'crate'],
    warehouse: ['crate', 'crate', 'toolbox', 'crate', 'ammobox', 'cabinet'],
    office: ['pc', 'pc', 'cabinet', 'safe', 'jacket'],
    garage: ['toolbox', 'toolbox', 'crate', 'cabinet'],
    pharmacy: ['medbox', 'medbox', 'register', 'cabinet'],
    police: ['cabinet', 'pc', 'jacket', 'ammobox'],
    lab: ['lab', 'lab', 'pc', 'medbox'],
    clinic: ['medbox', 'medbox', 'cabinet', 'pc'],
    shed: ['toolbox', 'crate'],
  };
  const decorFor: Record<Kind, string[]> = {
    house: ['bed', 'table', 'sofa', 'shelf'], shop: ['shelf', 'shelf', 'table'], warehouse: ['pallet', 'barrel', 'shelf'],
    office: ['desk', 'desk', 'shelf'], garage: ['barrel', 'pallet', 'table'], pharmacy: ['shelf', 'table'], police: ['desk', 'shelf'],
    lab: ['desk', 'shelf'], clinic: ['bed', 'shelf', 'desk'], shed: ['barrel'],
  };

  const lockKeyFor = (kind: Kind) => kind === 'pharmacy' ? 'pharmacy' : kind === 'police' ? 'armory' : kind === 'lab' ? 'lab' : kind === 'warehouse' ? 'warehouse' : null;

  const fillBuilding = (r: Rect, kind: Kind) => {
    const { rooms, floorT } = makeBuilding(r, kind);
    // locked special room: pick smallest room with exactly one doorway, convert it
    const key = lockKeyFor(kind);
    let lockedRoom: Rect | null = null;
    if (key && rooms.length > 1) {
      const cands = rooms.filter(rm => rm.w * rm.h <= 40 && rm.w >= 2 && rm.h >= 2);
      for (const rm of cands.sort(() => R() - 0.5)) {
        const ways: [number, number][] = [];
        for (let y = rm.y - 1; y <= rm.y + rm.h; y++) for (let x = rm.x - 1; x <= rm.x + rm.w; x++) {
          const border = x === rm.x - 1 || x === rm.x + rm.w || y === rm.y - 1 || y === rm.y + rm.h;
          if (border && inb(x, y) && !solid(x, y)) ways.push([x, y]);
        }
        if (ways.length >= 1 && ways.length <= 2) {
          for (const [x, y] of ways) { set(x, y, T.LOCKED); doors.push({ x, y, key }); }
          lockedRoom = rm; break;
        }
      }
    }
    for (const rm of rooms) {
      const cells = wallCells(rm);
      const area = rm.w * rm.h;
      const locked = rm === lockedRoom;
      let nC = locked ? Math.min(3, cells.length) : Math.min(cells.length, Math.max(1, Math.round(area / 22)) + (R() < 0.3 ? 1 : 0));
      if (kind === 'warehouse' || kind === 'garage') nC = Math.min(cells.length, Math.round(area / 16));
      for (let i = 0; i < nC && cells.length; i++) {
        const [x, y] = cells.pop()!;
        let type = pick(roomContainers[kind]);
        if (locked) type = kind === 'police' ? pick(['weaponbox', 'weaponbox', 'ammobox']) : kind === 'pharmacy' ? 'medbox' : kind === 'lab' ? pick(['lab', 'safe']) : pick(['weaponbox', 'crate', 'safe', 'toolbox']);
        addContainer(x, y, type, locked ? key! : undefined);
      }
      // decor
      const nD = Math.min(cells.length, Math.floor(area / 18));
      for (let i = 0; i < nD && cells.length; i++) {
        const [x, y] = cells.pop()!;
        addProp(x, y, pick(decorFor[kind]), 1, 1, Math.floor(R() * 4));
      }
      // warehouse shelf rows
      if ((kind === 'warehouse') && rm.w >= 8 && rm.h >= 7) {
        for (let y = rm.y + 2; y < rm.y + rm.h - 2; y += 3) for (let x = rm.x + 2; x < rm.x + rm.w - 2; x++)
          if (!occupied.has(idx(x, y)) && !solid(x, y) && R() < 0.75) { if (R() < 0.12) addContainer(x, y, 'crate'); else addProp(x, y, 'shelf', 1, 1, 0); }
      }
    }
    void floorT;
  };

  const placeInBlock = (b: Rect) => {
    if (style === 'suburb') {
      // houses with yards
      let tries = 0, placed = 0;
      while (tries++ < 30 && placed < 4) {
        const w = ri(7, 11), h = ri(6, 9);
        const r = { x: ri(b.x, b.x + b.w - w), y: ri(b.y, b.y + b.h - h), w, h };
        if (r.x < b.x || r.y < b.y || !areaFree(r, 2)) continue;
        const kind: Kind = specials.length && R() < 0.3 ? specials.pop()! : R() < 0.15 ? 'shed' : 'house';
        fillBuilding(r, kind); placed++;
        // fence yard
        if (R() < 0.6) {
          const fx0 = r.x - 2, fy0 = r.y - 2, fx1 = r.x + r.w + 1, fy1 = r.y + r.h + 1;
          for (let x = fx0; x <= fx1; x++) for (const y of [fy0, fy1]) if (inb(x, y) && !reserved[idx(x, y)] && R() < 0.85) set(x, y, T.FENCE);
          for (let y = fy0; y <= fy1; y++) for (const x of [fx0, fx1]) if (inb(x, y) && !reserved[idx(x, y)] && R() < 0.85) set(x, y, T.FENCE);
          reserve({ x: fx0, y: fy0, w: fx1 - fx0 + 1, h: fy1 - fy0 + 1 });
        }
      }
    } else if (style === 'industrial') {
      let tries = 0, placed = 0;
      while (tries++ < 25 && placed < 2) {
        const big = R() < 0.6;
        const w = big ? ri(14, Math.min(20, b.w)) : ri(8, 11), h = big ? ri(10, Math.min(14, b.h)) : ri(7, 9);
        if (w > b.w || h > b.h) continue;
        const r = { x: ri(b.x, b.x + b.w - w), y: ri(b.y, b.y + b.h - h), w, h };
        if (!areaFree(r, 2)) continue;
        const kind: Kind = big ? (specials.includes('warehouse') && R() < 0.5 ? (specials.splice(specials.indexOf('warehouse'), 1), 'warehouse') : 'warehouse')
          : specials.length && R() < 0.5 ? specials.pop()! : pick<Kind>(['garage', 'office', 'shed']);
        fillBuilding(r, kind); placed++;
      }
    } else {
      let tries = 0, placed = 0;
      while (tries++ < 30 && placed < 3) {
        const w = ri(9, Math.min(16, b.w)), h = ri(8, Math.min(13, b.h));
        if (w > b.w || h > b.h) continue;
        const r = { x: ri(b.x, b.x + b.w - w), y: ri(b.y, b.y + b.h - h), w, h };
        if (!areaFree(r, 1)) continue;
        const kind: Kind = specials.length && R() < 0.4 ? specials.pop()! : pick<Kind>(['office', 'shop', 'house', 'clinic', 'office']);
        fillBuilding(r, kind); placed++;
      }
    }
  };
  blocks.sort(() => R() - 0.5).forEach(placeInBlock);
  void buildingKinds;

  // ---------- outdoor props ----------
  const freeOutdoor = (x: number, y: number) => inb(x, y) && !solid(x, y) && !occupied.has(idx(x, y)) && !reserved[idx(x, y)];
  // trees / bushes
  const nTrees = style === 'suburb' ? (W * H) / 40 : style === 'industrial' ? (W * H) / 140 : (W * H) / 260;
  for (let i = 0; i < nTrees; i++) {
    const x = ri(1, W - 2), y = ri(1, H - 2);
    if (!freeOutdoor(x, y) || tiles[idx(x, y)] === T.SIDEWALK) continue;
    if (R() < 0.55) set(x, y, T.TREE); else set(x, y, T.BUSH);
  }
  // cars on roads
  const nCars = Math.round((vRoads.length + hRoads.length) * (style === 'city' ? 5 : 3));
  for (let i = 0; i < nCars; i++) {
    const vertical = R() < 0.5 && vRoads.length;
    if (vertical) {
      const rx = pick(vRoads) + (R() < 0.5 ? 0 : roadW - 2), y = ri(2, H - 4);
      if (addProp(rx, y, 'car', 2, 3, 0)) if (R() < 0.6) containers.push({ x: rx, y: y + 1, type: 'car' });
    } else if (hRoads.length) {
      const ry = pick(hRoads) + (R() < 0.5 ? 0 : roadW - 2), x = ri(2, W - 4);
      if (addProp(x, ry, 'car', 3, 2, 1)) if (R() < 0.6) containers.push({ x: x + 1, y: ry, type: 'car' });
    }
  }
  // dumpsters, barrels, bodies
  for (let i = 0; i < (W * H) / 260; i++) {
    const x = ri(1, W - 2), y = ri(1, H - 2);
    if (!freeOutdoor(x, y)) continue;
    const r = R();
    if (r < 0.35) addContainer(x, y, 'dumpster');
    else if (r < 0.55) addContainer(x, y, 'body');
    else if (r < 0.7 && style !== 'suburb') addContainer(x, y, 'crate');
    else addProp(x, y, R() < 0.5 ? 'barrel' : 'tires');
  }
  // military checkpoint in city / industrial
  if (style !== 'suburb') {
    for (let tries = 0; tries < 40; tries++) {
      const x = ri(4, W - 10), y = ri(4, H - 10);
      let ok = true;
      for (let yy = y; yy < y + 5 && ok; yy++) for (let xx = x; xx < x + 6 && ok; xx++) if (!freeOutdoor(xx, yy)) ok = false;
      if (!ok) continue;
      for (let xx = x; xx < x + 6; xx++) { addProp(xx, y, 'sandbag'); }
      addContainer(x + 1, y + 2, 'weaponbox'); addContainer(x + 3, y + 2, 'ammobox'); addContainer(x + 4, y + 3, 'body');
      reserve({ x, y, w: 6, h: 5 });
      break;
    }
  }

  // ---------- border ----------
  for (let x = 0; x < W; x++) { set(x, 0, T.FENCE); set(x, H - 1, T.FENCE); }
  for (let y = 0; y < H; y++) { set(0, y, T.FENCE); set(W - 1, y, T.FENCE); }

  // ---------- reachability (from a road) ----------
  const reach = new Uint8Array(W * H);
  const sx0 = (vRoads[0] ?? Math.floor(W / 2)) + 1;
  let sy0 = Math.floor(H / 2);
  while (sy0 < H - 2 && (flags[idx(sx0, sy0)] & F_SOLID)) sy0++;
  const q: number[] = [idx(sx0, sy0)]; reach[q[0]] = 1;
  while (q.length) {
    const c = q.pop()!; const cx = c % W, cy = (c / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (!inb(nx, ny)) continue;
      const n = idx(nx, ny);
      if (reach[n] || (flags[n] & F_SOLID)) continue;
      reach[n] = 1; q.push(n);
    }
  }
  const reachable = (x: number, y: number) => inb(x, y) && reach[idx(x, y)] === 1;
  // fix containers that cannot be reached (and are not behind a locked door)
  const lockedNear = (c: ContainerSpawn) => !!c.locked;
  for (let i = containers.length - 1; i >= 0; i--) {
    const c = containers[i];
    if (lockedNear(c)) continue;
    const ok = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => reachable(c.x + dx, c.y + dy));
    if (!ok) containers.splice(i, 1);
  }

  // ---------- spawns & extracts ----------
  const randomFree = (cond: (x: number, y: number) => boolean, tries = 400) => {
    for (let i = 0; i < tries; i++) {
      const x = ri(2, W - 3), y = ri(2, H - 3);
      if (reachable(x, y) && !occupied.has(idx(x, y)) && cond(x, y)) return { x, y };
    }
    return null;
  };
  // player spawns at one road end
  const edgeRoadPoints: { x: number; y: number; side: number }[] = [];
  for (const x of vRoads) { edgeRoadPoints.push({ x: x + 1, y: 2, side: 0 }); edgeRoadPoints.push({ x: x + 1, y: H - 3, side: 1 }); }
  for (const y of hRoads) { edgeRoadPoints.push({ x: 2, y: y + 1, side: 2 }); edgeRoadPoints.push({ x: W - 3, y: y + 1, side: 3 }); }
  const okPts = edgeRoadPoints.filter(p => reachable(p.x, p.y) && !occupied.has(idx(p.x, p.y)));
  const spawnPt = pick(okPts);
  const others = okPts.filter(p => p.side !== spawnPt.side).sort(() => R() - 0.5);
  const extracts: ExtractDef[] = [];
  const names = {
    suburb: ['Трасса на север', 'Лесная тропа', 'Ж/д переезд', 'Старый мост', 'Лодочная станция'],
    industrial: ['Проходная', 'Ж/д ветка', 'Пролом в заборе', 'Грузовой терминал', 'Дренажный тоннель'],
    city: ['Метро «Центральная»', 'Блокпост военных', 'Подземный переход', 'Набережная', 'Канализация'],
  }[style].sort(() => R() - 0.5);
  // choose far ones
  others.sort((a, b) => Math.hypot(b.x - spawnPt.x, b.y - spawnPt.y) - Math.hypot(a.x - spawnPt.x, a.y - spawnPt.y));
  const chosen: typeof others = [];
  for (const p of others) {
    if (chosen.length >= 3) break;
    if (chosen.every(c => Math.hypot(c.x - p.x, c.y - p.y) > 20)) chosen.push(p);
  }
  chosen.forEach((p, i) => extracts.push({ x: p.x, y: p.y, name: names[i] ?? 'Выход', kind: i === 2 && R() < 0.5 ? 'closed' : 'normal' }));
  // flare extraction: helipad in open space
  const heli = randomFree((x, y) => {
    for (let yy = y - 2; yy <= y + 2; yy++) for (let xx = x - 2; xx <= x + 2; xx++) if (!inb(xx, yy) || solid(xx, yy) || occupied.has(idx(xx, yy))) return false;
    return Math.hypot(x - spawnPt.x, y - spawnPt.y) > 25;
  }, 1500);
  if (heli) {
    for (let yy = heli.y - 1; yy <= heli.y + 1; yy++) for (let xx = heli.x - 1; xx <= heli.x + 1; xx++) set(xx, yy, T.HELI);
    extracts.push({ x: heli.x, y: heli.y, name: 'Вертолётная площадка', kind: 'flare' });
  }

  // zombies
  const zombies: ZombieSpawn[] = [];
  const zmix = Object.entries(loc.zmix) as [ZType, number][];
  const pickZ = () => { let t = 0; for (const [, w] of zmix) t += w; let r = R() * t; for (const [z, w] of zmix) { r -= w; if (r <= 0) return z; } return 'walker' as ZType; };
  let zc = 0, zguard = 0;
  while (zc < loc.zombies && zguard++ < 500) {
    const p = randomFree((x, y) => Math.hypot(x - spawnPt.x, y - spawnPt.y) > 14);
    if (!p) break;
    const g = Math.min(loc.zombies - zc, ri(1, 4));
    for (let i = 0; i < g; i++) {
      const x = p.x + ri(-2, 2), y = p.y + ri(-2, 2);
      if (!reachable(x, y)) continue;
      zombies.push({ x, y, type: pickZ() }); zc++;
    }
  }

  // bandits
  const bandits: BanditSpawn[] = [];
  let bc = 0, guard = 0;
  while (bc < loc.bandits && guard++ < 50) {
    const p = randomFree((x, y) => Math.hypot(x - spawnPt.x, y - spawnPt.y) > 24);
    if (!p) break;
    const g = Math.min(loc.bandits - bc, ri(1, 3));
    for (let i = 0; i < g; i++) { bandits.push({ x: p.x + (i % 2), y: p.y + Math.floor(i / 2) }); bc++; }
  }
  if (loc.boss) {
    const p = randomFree((x, y) => Math.hypot(x - spawnPt.x, y - spawnPt.y) > 35);
    if (p) {
      bandits.push({ x: p.x, y: p.y, boss: true });
      for (let i = 0; i < 3; i++) bandits.push({ x: p.x + (i - 1), y: p.y + 1, guard: true });
    }
  }
  // filter spawns that are inside solids
  const okSpawn = (s: { x: number; y: number }) => reachable(s.x, s.y) && !occupied.has(idx(s.x, s.y));

  return {
    w: W, h: H, tiles, flags, containers, props, extracts, doors,
    zombies: zombies.filter(okSpawn), bandits: bandits.filter(okSpawn),
    spawn: { x: spawnPt.x, y: spawnPt.y },
  };
}

export function flagFor(t: number): number {
  switch (t) {
    case T.WALL: case T.CWALL: case T.LOCKED: return F_SOLID | F_OPAQUE | F_BULLET;
    case T.WINDOW: return F_SOLID;
    case T.FENCE: return F_SOLID;
    case T.TREE: return F_SOLID | F_BULLET;
    default: return 0;
  }
}
