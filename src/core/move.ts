import type { GearSlot, GridData, Item } from './types';
import { canPlace, removeFromGrid, findSpot, itemAt, walk, addToGrid } from './inv';
import { def } from '../data/items';

export type Src = { kind: 'grid'; grid: GridData } | { kind: 'slot'; slot: GearSlot };
export type Dst = { kind: 'grid'; grid: GridData; x: number; y: number; r: boolean } | { kind: 'slot'; slot: GearSlot };

export interface MoveCtx {
  gear: Partial<Record<GearSlot, Item>>;
  readonlyGrids?: Set<GridData>;   // can take from but not put into (e.g. while searching)
}

export function slotAccepts(slot: GearSlot, it: Item): boolean {
  const d = def(it.id);
  switch (slot) {
    case 'primary': return d.cat === 'weapon' && d.weapon!.slot === 'primary';
    case 'secondary': return d.cat === 'weapon' && d.weapon!.slot === 'secondary';
    case 'melee': return d.cat === 'melee';
    case 'helmet': return d.cat === 'helmet';
    case 'armor': return d.cat === 'armor';
    case 'rig': return d.cat === 'rig';
    case 'backpack': return d.cat === 'backpack';
    case 'secure': return d.cat === 'secure';
  }
}
export function slotFor(it: Item): GearSlot | null {
  const d = def(it.id);
  if (d.cat === 'weapon') return d.weapon!.slot;
  if (d.cat === 'melee') return 'melee';
  if (d.cat === 'helmet' || d.cat === 'armor' || d.cat === 'rig' || d.cat === 'backpack' || d.cat === 'secure') return d.cat;
  return null;
}

function gridInsideItem(it: Item, g: GridData): boolean {
  if (!it.grid) return false;
  if (it.grid === g) return true;
  for (const { p } of walk(it.grid)) if (p.item.grid === g) return true;
  return false;
}

export function canPut(ctx: MoveCtx, it: Item, g: GridData): string | null {
  if (ctx.readonlyGrids?.has(g)) return 'Сначала обыщите контейнер';
  if (gridInsideItem(it, g)) return 'Нельзя положить контейнер в самого себя';
  if (ctx.gear.secure?.grid === g && it.grid) return 'В защищённый контейнер нельзя класть сумки';
  if (it.grid && it.grid.items.length && g !== undefined) {
    // allow nested containers with content only in stash-like big grids
    const d = def(it.id);
    if (d.cat === 'secure' && ctx.gear.backpack?.grid === g) return null;
  }
  return null;
}

function detach(ctx: MoveCtx, it: Item, src: Src) {
  if (src.kind === 'grid') removeFromGrid(src.grid, it.uid);
  else if (ctx.gear[src.slot]?.uid === it.uid) delete ctx.gear[src.slot];
}
function reattach(ctx: MoveCtx, it: Item, src: Src, pos?: { x: number; y: number; r: boolean }) {
  if (src.kind === 'grid') {
    if (pos) src.grid.items.push({ item: it, ...pos }); else addToGrid(src.grid, it);
  } else ctx.gear[src.slot] = it;
}

/** Performs a move. Returns error message or null on success. */
export function moveItem(ctx: MoveCtx, it: Item, src: Src, dst: Dst): string | null {
  const srcPos = src.kind === 'grid' ? src.grid.items.find(p => p.item.uid === it.uid) : undefined;
  const origin = srcPos ? { x: srcPos.x, y: srcPos.y, r: srcPos.r } : undefined;

  if (dst.kind === 'slot') {
    if (!slotAccepts(dst.slot, it)) return 'Не подходит для этого слота';
    if (src.kind === 'slot' && src.slot === dst.slot) return null;
    const old = ctx.gear[dst.slot];
    detach(ctx, it, src);
    if (old) {
      delete ctx.gear[dst.slot];
      // put old where the new came from
      if (src.kind === 'grid') {
        const err = canPut(ctx, old, src.grid);
        const spot = err ? null : origin && canPlace(src.grid, old, origin.x, origin.y, origin.r) ? origin : findSpot(src.grid, old);
        if (!spot) { ctx.gear[dst.slot] = old; reattach(ctx, it, src, origin); return 'Нет места для снимаемого предмета'; }
        src.grid.items.push({ item: old, ...spot });
      } else {
        if (!slotAccepts(src.slot, old)) { ctx.gear[dst.slot] = old; reattach(ctx, it, src); return 'Нельзя поменять местами'; }
        ctx.gear[src.slot] = old;
      }
    }
    ctx.gear[dst.slot] = it;
    return null;
  }

  // grid destination
  const g = dst.grid;
  const err = canPut(ctx, it, g);
  if (err) return err;
  const d = def(it.id);
  const under = itemAt(g, dst.x, dst.y);
  // merge stacks
  if (under && under.item.uid !== it.uid && under.item.id === it.id && (d.stack ?? 1) > 1) {
    const room = (d.stack ?? 1) - under.item.n;
    if (room <= 0) return 'Стопка заполнена';
    const mv = Math.min(room, it.n);
    under.item.n += mv; it.n -= mv;
    under.item.fir = under.item.fir || it.fir;
    if (it.n <= 0) detach(ctx, it, src);
    return null;
  }
  // load ammo into weapon by dropping onto it
  if (under && d.ammo && def(under.item.id).weapon) {
    const w = def(under.item.id).weapon!;
    if (w.caliber !== d.ammo.caliber) return 'Не тот калибр';
    const wi = under.item;
    if (wi.mag && wi.ammo && wi.ammo !== it.id) return 'Сначала разрядите оружие';
    const room = w.mag - (wi.mag ?? 0);
    if (room <= 0) return 'Магазин полон';
    const mv = Math.min(room, it.n);
    wi.mag = (wi.mag ?? 0) + mv; wi.ammo = it.id; it.n -= mv;
    if (it.n <= 0) detach(ctx, it, src);
    return null;
  }
  if (!canPlace(g, it, dst.x, dst.y, dst.r, it.uid)) return 'Нет места';
  detach(ctx, it, src);
  g.items.push({ item: it, x: dst.x, y: dst.y, r: dst.r });
  return null;
}

/** Quick-move into the first grid with room. */
export function quickMove(ctx: MoveCtx, it: Item, src: Src, targets: GridData[]): string | null {
  for (const g of targets) {
    if (src.kind === 'grid' && src.grid === g) continue;
    if (canPut(ctx, it, g)) continue;
    // merge into stacks first
    const d = def(it.id);
    if ((d.stack ?? 1) > 1) {
      for (const p of g.items) if (p.item.id === it.id && p.item.n < (d.stack ?? 1) && p.item.uid !== it.uid) {
        const mv = Math.min(it.n, (d.stack ?? 1) - p.item.n); p.item.n += mv; it.n -= mv;
        if (it.n <= 0) { detach(ctx, it, src); return null; }
      }
    }
    const spot = findSpot(g, it);
    if (spot) { detach(ctx, it, src); g.items.push({ item: it, ...spot }); return null; }
  }
  return 'Нет свободного места';
}
