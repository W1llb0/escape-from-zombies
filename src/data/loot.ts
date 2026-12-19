import { ITEMS } from './items';
import type { Cat, ItemDef } from '../core/types';

// Containers found in raids. Each pulls categories by weight, then an item weighted by rarity.
export interface ContainerType {
  id: string;
  name: string;
  icon: string;
  w: number; h: number;          // grid size of the container
  count: [number, number];       // item rolls
  cats: Partial<Record<Cat | 'tool' | 'elec' | 'chem' | 'medb' | 'metal' | 'fuel', number>>;
  search: number;                // seconds per item to reveal
  bonus?: number;                // rarity bonus
}

export const CONTAINERS: Record<string, ContainerType> = {
  crate: { id: 'crate', name: 'Деревянный ящик', icon: '📦', w: 4, h: 3, count: [1, 4], search: 0.6, cats: { barter: 5, metal: 3, tool: 2, food: 1, ammo: 1, throw: 0.3, weapon: 0.2 } },
  cabinet: { id: 'cabinet', name: 'Шкаф', icon: '🗄️', w: 4, h: 4, count: [1, 4], search: 0.6, cats: { barter: 4, valuable: 1.2, food: 1, med: 0.6, rig: 0.3, backpack: 0.3, helmet: 0.2, key: 0.08 } },
  fridge: { id: 'fridge', name: 'Холодильник', icon: '🧊', w: 3, h: 4, count: [1, 4], search: 0.5, cats: { food: 10, barter: 0.5 } },
  medbox: { id: 'medbox', name: 'Медицинский шкафчик', icon: '🩺', w: 3, h: 3, count: [1, 4], search: 0.6, cats: { med: 8, medb: 4 } },
  toolbox: { id: 'toolbox', name: 'Ящик с инструментами', icon: '🧰', w: 3, h: 2, count: [1, 3], search: 0.5, cats: { tool: 6, metal: 5, elec: 2, barter: 1 } },
  weaponbox: { id: 'weaponbox', name: 'Оружейный ящик', icon: '🗃️', w: 5, h: 3, count: [2, 4], search: 0.9, bonus: 1, cats: { weapon: 4, ammo: 6, throw: 1, armor: 0.8, helmet: 0.6, rig: 0.6 } },
  safe: { id: 'safe', name: 'Сейф', icon: '🔐', w: 3, h: 3, count: [1, 3], search: 1.0, bonus: 1.5, cats: { valuable: 8, money: 5, key: 0.6 } },
  body: { id: 'body', name: 'Тело выжившего', icon: '💀', w: 4, h: 4, count: [1, 4], search: 0.8, cats: { barter: 2, ammo: 2, med: 1.5, food: 1.5, weapon: 0.5, money: 1.2, valuable: 0.6, throw: 0.5, key: 0.15, rig: 0.3, backpack: 0.3 } },
  car: { id: 'car', name: 'Багажник', icon: '🚗', w: 5, h: 3, count: [1, 4], search: 0.7, cats: { barter: 3, tool: 2, fuel: 0.6, elec: 1, food: 1, med: 0.5, backpack: 0.4, ammo: 0.5 } },
  pc: { id: 'pc', name: 'Компьютер', icon: '🖥️', w: 3, h: 2, count: [1, 2], search: 0.8, cats: { elec: 10 } },
  dumpster: { id: 'dumpster', name: 'Мусорный бак', icon: '🗑️', w: 4, h: 3, count: [0, 3], search: 0.5, cats: { barter: 6, food: 1, metal: 2 } },
  register: { id: 'register', name: 'Кассовый аппарат', icon: '🧾', w: 2, h: 2, count: [1, 2], search: 0.6, cats: { money: 8, valuable: 1 } },
  jacket: { id: 'jacket', name: 'Куртка на вешалке', icon: '🧥', w: 2, h: 2, count: [0, 2], search: 0.4, cats: { barter: 2, money: 2, key: 0.5, food: 1, med: 0.6 } },
  ammobox: { id: 'ammobox', name: 'Ящик с патронами', icon: '🟫', w: 3, h: 2, count: [2, 4], search: 0.5, cats: { ammo: 10, throw: 1 } },
  lab: { id: 'lab', name: 'Лабораторный шкаф', icon: '🧪', w: 4, h: 3, count: [2, 4], search: 0.9, bonus: 2, cats: { med: 6, chem: 4, elec: 3, valuable: 1, key: 0.3 } },
};

const RARITY_W = [100, 40, 14, 4, 1];

function pool(cat: string): ItemDef[] {
  switch (cat) {
    case 'tool': return ITEMS.filter(i => i.tags?.includes('tool'));
    case 'elec': return ITEMS.filter(i => i.tags?.includes('elec'));
    case 'chem': return ITEMS.filter(i => i.tags?.includes('chem'));
    case 'metal': return ITEMS.filter(i => i.tags?.includes('metal'));
    case 'medb': return ITEMS.filter(i => i.tags?.includes('med'));
    case 'fuel': return ITEMS.filter(i => i.tags?.includes('fuel'));
    case 'weapon': return ITEMS.filter(i => i.cat === 'weapon' || i.cat === 'melee');
    case 'quest': return [];
    case 'special': return [];
    default: return ITEMS.filter(i => i.cat === cat && i.id !== 'secure_case' && i.id !== 'secure_box');
  }
}
const POOLS: Record<string, ItemDef[]> = {};
export function poolFor(cat: string) { return POOLS[cat] ??= pool(cat); }

export function pickWeighted<T>(arr: T[], w: (t: T) => number, rnd = Math.random): T {
  let total = 0;
  for (const a of arr) total += w(a);
  let r = rnd() * total;
  for (const a of arr) { r -= w(a); if (r <= 0) return a; }
  return arr[arr.length - 1];
}

/** Rolls container contents as item ids. tier: location quality 0..3 */
export function rollLoot(type: ContainerType, tier: number, rnd = Math.random): { id: string; n: number }[] {
  const out: { id: string; n: number }[] = [];
  const [a, b] = type.count;
  const n = a + Math.floor(rnd() * (b - a + 1 + (tier >= 2 ? 1 : 0)));
  const cats = Object.entries(type.cats).filter(([, w]) => (w ?? 0) > 0) as [string, number][];
  const boost = tier * 0.6 + (type.bonus ?? 0);
  for (let i = 0; i < n; i++) {
    const [cat] = pickWeighted(cats, c => c[1], rnd);
    const p = poolFor(cat);
    if (!p.length) continue;
    const it = pickWeighted(p, d => RARITY_W[d.rarity] * Math.pow(1 + boost, d.rarity) / (d.rarity === 0 ? 1 + boost * 0.3 : 1), rnd);
    let cnt = 1;
    if (it.cat === 'ammo') cnt = Math.max(4, Math.floor((it.stack ?? 30) * (0.25 + rnd() * 0.5)));
    else if (it.cat === 'money') cnt = Math.floor((300 + rnd() * 2500) * (1 + tier * 0.8) * (type.id === 'safe' ? 3 : 1));
    out.push({ id: it.id, n: cnt });
  }
  return out;
}
