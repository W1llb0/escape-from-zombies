import type { GridData, Item, Placed, Profile, GearSlot } from './types';
import { def } from '../data/items';

let uidCounter = Date.now() % 100000;
export const newUid = () => (++uidCounter).toString(36) + Math.random().toString(36).slice(2, 6);

export function makeItem(id: string, n = 1, opts: Partial<Item> = {}): Item {
  const d = def(id);
  const it: Item = { uid: newUid(), id, n: Math.max(1, Math.min(n, d.stack ?? 1)) };
  if (d.armor) it.dur = d.armor.dur;
  if (d.weapon) { it.mag = 0; }
  if (d.med && d.med.uses > 1) it.uses = d.med.uses;
  if (d.cat === 'key') it.uses = 5;
  if (d.container) it.grid = newGrid(d.container.w, d.container.h);
  return Object.assign(it, opts);
}

export const newGrid = (w: number, h: number): GridData => ({ w, h, items: [] });

export function itemSize(it: Item, r: boolean): [number, number] {
  const d = def(it.id);
  return r ? [d.h, d.w] : [d.w, d.h];
}

export function canPlace(g: GridData, it: Item, x: number, y: number, r: boolean, ignoreUid?: string): boolean {
  const [w, h] = itemSize(it, r);
  if (x < 0 || y < 0 || x + w > g.w || y + h > g.h) return false;
  for (const p of g.items) {
    if (p.item.uid === ignoreUid || p.item.uid === it.uid) continue;
    const [pw, ph] = itemSize(p.item, p.r);
    if (x < p.x + pw && x + w > p.x && y < p.y + ph && y + h > p.y) return false;
  }
  return true;
}

export function itemAt(g: GridData, x: number, y: number): Placed | undefined {
  return g.items.find(p => {
    const [w, h] = itemSize(p.item, p.r);
    return x >= p.x && x < p.x + w && y >= p.y && y < p.y + h;
  });
}

export function findSpot(g: GridData, it: Item, preferRot = false): { x: number; y: number; r: boolean } | null {
  const rots = preferRot ? [true, false] : [false, true];
  for (const r of rots) {
    const d = def(it.id);
    if (r && d.w === d.h) continue;
    for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++)
        if (canPlace(g, it, x, y, r)) return { x, y, r };
  }
  return null;
}

export function removeFromGrid(g: GridData, uid: string): Placed | undefined {
  const i = g.items.findIndex(p => p.item.uid === uid);
  if (i < 0) return undefined;
  return g.items.splice(i, 1)[0];
}

/** Tries to merge into existing stacks, then place in free space. Returns how many units did NOT fit. */
export function addToGrid(g: GridData, it: Item): number {
  const d = def(it.id);
  if ((d.stack ?? 1) > 1) {
    for (const p of g.items) {
      if (p.item.id === it.id && p.item.n < (d.stack ?? 1)) {
        const take = Math.min(it.n, (d.stack ?? 1) - p.item.n);
        p.item.n += take; it.n -= take;
        p.item.fir = p.item.fir || it.fir;
        if (it.n <= 0) return 0;
      }
    }
  }
  const s = findSpot(g, it);
  if (!s) return it.n;
  g.items.push({ item: it, x: s.x, y: s.y, r: s.r });
  return 0;
}

/** Walk every item in a grid recursively (including container contents). */
export function* walk(g: GridData): Generator<{ p: Placed; g: GridData }> {
  for (const p of g.items) {
    yield { p, g };
    if (p.item.grid) yield* walk(p.item.grid);
  }
}

export function containsUid(it: Item, uid: string): boolean {
  if (it.uid === uid) return true;
  if (!it.grid) return false;
  for (const { p } of walk(it.grid)) if (p.item.uid === uid) return true;
  return false;
}

export function gridValue(g: GridData): number {
  let v = 0;
  for (const { p } of walk(g)) v += def(p.item.id).price * p.item.n;
  return v;
}

export function itemWeight(it: Item): number {
  let w = def(it.id).kg * it.n;
  if (it.grid) for (const { p } of walk(it.grid)) w += def(p.item.id).kg * p.item.n;
  return w;
}

// -------- Player inventories (gear + pockets) --------
export interface Inventories { gear: Partial<Record<GearSlot, Item>>; pockets: GridData }

/** Grids where loot goes, in priority order. */
export function playerGrids(inv: Inventories): GridData[] {
  const out: GridData[] = [];
  if (inv.gear.rig?.grid) out.push(inv.gear.rig.grid);
  out.push(inv.pockets);
  if (inv.gear.backpack?.grid) out.push(inv.gear.backpack.grid);
  if (inv.gear.secure?.grid) out.push(inv.gear.secure.grid);
  return out;
}
export function addToPlayer(inv: Inventories, it: Item): number {
  let left = it.n;
  for (const g of playerGrids(inv)) {
    if (g === inv.gear.secure?.grid && it.grid) continue;
    left = addToGrid(g, it);
    if (left <= 0) return 0;
  }
  return left;
}

export function countIn(grids: GridData[], id: string): number {
  let n = 0;
  for (const g of grids) for (const { p } of walk(g)) if (p.item.id === id) n += p.item.n;
  return n;
}

/** Removes n units of an item id from grids (recursively). Returns how many were removed. */
export function takeFrom(grids: GridData[], id: string, n: number): number {
  let need = n;
  for (const g of grids) {
    const stack: GridData[] = [g];
    while (stack.length && need > 0) {
      const cur = stack.pop()!;
      for (const p of [...cur.items]) {
        if (need <= 0) break;
        if (p.item.id === id) {
          const take = Math.min(need, p.item.n);
          p.item.n -= take; need -= take;
          if (p.item.n <= 0) removeFromGrid(cur, p.item.uid);
        } else if (p.item.grid) stack.push(p.item.grid);
      }
    }
  }
  return n - need;
}

export function inventoryWeight(inv: Inventories): number {
  let w = 0;
  for (const it of Object.values(inv.gear)) if (it) w += itemWeight(it);
  for (const { p } of walk(inv.pockets)) w += def(p.item.id).kg * p.item.n;
  return w;
}

/** Find any Item by uid in profile (stash, gear, pockets). Returns container grid (if any) */
export function locateInProfile(pr: Profile, uid: string): { grid?: GridData; slot?: GearSlot; placed?: Placed } | null {
  for (const [slot, it] of Object.entries(pr.gear) as [GearSlot, Item][]) if (it?.uid === uid) return { slot };
  const grids = [pr.stash, pr.pockets, ...Object.values(pr.gear).filter(Boolean).map(i => i!.grid).filter(Boolean) as GridData[]];
  for (const g of grids) for (const r of walk(g)) if (r.p.item.uid === uid) return { grid: r.g, placed: r.p };
  return null;
}

export function sortGrid(g: GridData) {
  const items = g.items.map(p => p.item);
  g.items = [];
  items.sort((a, b) => {
    const da = def(a.id), db = def(b.id);
    return db.w * db.h - da.w * da.h || da.cat.localeCompare(db.cat) || da.id.localeCompare(db.id);
  });
  const leftovers: Item[] = [];
  for (const it of items) if (addToGrid(g, it) > 0) leftovers.push(it);
  // should not happen, but never lose items: force-append at the bottom
  for (const it of leftovers) { g.h += def(it.id).h; addToGrid(g, it); }
}

export function cloneItem(it: Item): Item { return JSON.parse(JSON.stringify(it)); }
