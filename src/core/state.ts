import type { Profile, Item, GridData } from './types';
import { makeItem, newGrid, addToGrid, walk, takeFrom, countIn, removeFromGrid } from './inv';
import { def } from '../data/items';
import {
  QUESTS, questById, TRADERS, TRADER_LEVELS, STATIONS, stationById, STASH_ROWS, RECIPES, xpForLevel, MAX_LEVEL,
  type Objective,
} from '../data/world';

const KEY = 'efz_profile_v1';
export const VERSION = 1;

export let P: Profile = load() ?? newProfile();

export function newProfile(): Profile {
  const p: Profile = {
    version: VERSION, money: 6000, level: 1, xp: 0,
    stash: newGrid(10, STASH_ROWS[0]),
    gear: {}, pockets: newGrid(4, 1),
    traders: Object.fromEntries(TRADERS.map(t => [t.id, { rep: 0, spent: 0 }])),
    quests: {}, hideout: { stash: 1 }, crafts: [], passive: {}, stats: {}, helpAt: 0,
    settings: { sound: true, aimAssist: true, damageNumbers: true }, seenIntro: false, log: [],
  };
  // Starter kit
  const pistol = makeItem('pistol_hornet'); pistol.mag = 12; pistol.ammo = 'ammo_9_fmj';
  p.gear.secondary = pistol;
  p.gear.melee = makeItem('knife_kitchen');
  p.gear.rig = makeItem('rig_belt');
  p.gear.secure = makeItem('secure_pouch');
  addToGrid(p.gear.rig.grid!, makeItem('ammo_9_fmj', 36));
  addToGrid(p.gear.rig.grid!, makeItem('med_bandage', 1));
  addToGrid(p.pockets, makeItem('food_crackers'));
  addToGrid(p.pockets, makeItem('drink_water'));
  const st = p.stash;
  for (const [id, n] of [['bag_plastic', 1], ['ammo_9_fmj', 40], ['med_bandage', 2], ['med_car', 1], ['crowbar', 1], ['food_stew', 1], ['thr_firecracker', 2], ['helmet_hard', 1], ['jacket_leather', 1], ['shotgun_double', 1], ['ammo_12_buck', 16]] as [string, number][])
    addToGrid(st, makeItem(id, n));
  p.quests.old1 = { state: 'active', progress: [0] };
  p.quests.doc1 = { state: 'active', progress: [0, 0] };
  return p;
}

function load(): Profile | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Profile;
    if (!p || p.version !== VERSION) return null;
    // forward-compat defaults
    p.settings ??= { sound: true, aimAssist: true, damageNumbers: true };
    p.passive ??= {}; p.stats ??= {}; p.log ??= []; p.crafts ??= [];
    for (const t of TRADERS) p.traders[t.id] ??= { rep: 0, spent: 0 };
    return p;
  } catch { return null; }
}

let saveTimer = 0;
export function save(now = false) {
  clearTimeout(saveTimer);
  const doSave = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { console.warn('save failed', e); } };
  if (now) doSave(); else saveTimer = window.setTimeout(doSave, 300);
}
export function replaceProfile(p: Profile) { P = p; save(true); }
export function exportSave(): string { return btoa(unescape(encodeURIComponent(JSON.stringify(P)))); }
export function importSave(s: string): boolean {
  try {
    const p = JSON.parse(decodeURIComponent(escape(atob(s.trim())))) as Profile;
    if (p.version !== VERSION || !p.stash) return false;
    replaceProfile(p); return true;
  } catch { return false; }
}
export function resetSave() { replaceProfile(newProfile()); }

export const stat = (k: string, d = 1) => { P.stats[k] = (P.stats[k] ?? 0) + d; };
export function log(msg: string) { P.log.unshift(msg); P.log.length = Math.min(P.log.length, 40); }

// ---------------- XP / level ----------------
export function addXp(n: number): number {
  let ups = 0;
  P.xp += Math.round(n);
  while (P.level < MAX_LEVEL && P.xp >= xpForLevel(P.level)) { P.xp -= xpForLevel(P.level); P.level++; ups++; }
  if (ups) { onLevel(); }
  return ups;
}
function onLevel() { checkQuests(); }

export const maxHp = () => 100 + ((P.hideout.medbay ?? 0) >= 2 ? 15 : 0) + ((P.hideout.medbay ?? 0) >= 3 ? 15 : 0);

// ---------------- Traders ----------------
export function traderLevel(id: string): number {
  const t = P.traders[id];
  let lv = 1;
  TRADER_LEVELS.forEach((l, i) => { if (t.rep >= l.rep && P.level >= l.plv) lv = i + 1; });
  return lv;
}
export function sellPrice(it: Item, traderId: string): number {
  const t = TRADERS.find(x => x.id === traderId)!;
  const d = def(it.id);
  const rate = t.buyRate[d.cat] ?? t.defaultRate;
  let p = d.price * rate * it.n;
  if (d.armor && it.dur !== undefined) p *= 0.3 + 0.7 * (it.dur / d.armor.dur);
  if (d.med && d.med.uses > 1 && it.uses !== undefined) p *= it.uses / d.med.uses;
  if (d.cat === 'key' && it.uses !== undefined) p *= it.uses / 5;
  let v = Math.max(1, Math.floor(p));
  if (it.grid) for (const { p: pl } of walk(it.grid)) v += sellPrice(pl.item, traderId);
  return v;
}
export function buyPrice(id: string, traderId: string): number {
  const lv = traderLevel(traderId);
  return Math.ceil(def(id).price * (1.25 - lv * 0.05));
}

// ---------------- Stash helpers ----------------
export function allGrids(): GridData[] {
  const gs: GridData[] = [P.stash, P.pockets];
  for (const it of Object.values(P.gear)) if (it?.grid) gs.push(it.grid);
  return gs;
}
export function have(id: string): number { return countIn(allGrids(), id); }
export function take(id: string, n: number): boolean {
  if (have(id) < n) return false;
  // prefer stash
  takeFrom([P.stash, ...allGrids().slice(1)], id, n);
  return true;
}
/** Adds an item to stash. Returns false if it did not fit (item dropped into overflow log). */
export function giveToStash(id: string, n: number): boolean {
  const d = def(id);
  let left = n;
  while (left > 0) {
    const chunk = Math.min(left, d.stack ?? 1);
    const it = makeItem(id, chunk);
    const rest = addToGrid(P.stash, it);
    if (rest > 0) {
      // grow stash temporarily so nothing is lost
      P.stash.h += 2; addToGrid(P.stash, it);
    }
    left -= chunk;
  }
  return true;
}
/** Converts coupons sitting in the stash into money. */
export function cashInCoupons(): number {
  let sum = 0;
  for (const p of [...P.stash.items]) if (p.item.id === 'coupons') { sum += p.item.n; removeFromGrid(P.stash, p.item.uid); }
  P.money += sum;
  return sum;
}
export function applyStashSize() {
  const rows = STASH_ROWS[(P.hideout.stash ?? 1) - 1];
  if (P.stash.h < rows) P.stash.h = rows;
}

// ---------------- Quests ----------------
export function questAvailable(id: string): boolean {
  const q = questById(id);
  if (P.quests[id]) return false;
  if (q.minLevel && P.level < q.minLevel) return false;
  return (q.req ?? []).every(r => P.quests[r]?.state === 'claimed');
}
export function acceptQuest(id: string) {
  const q = questById(id);
  P.quests[id] = { state: 'active', progress: q.obj.map(() => 0) };
  checkQuests(); save();
}
function objDone(o: Objective, prog: number): boolean {
  switch (o.t) {
    case 'kill': case 'extract': return prog >= o.n;
    case 'hand': return prog >= o.n;
    case 'find': return prog >= 1;
    case 'level': return P.level >= o.n;
    case 'station': return (P.hideout[o.station] ?? 0) >= o.lvl;
  }
}
export function objTarget(o: Objective): number {
  return o.t === 'find' ? 1 : o.t === 'level' ? o.n : o.t === 'station' ? o.lvl : o.n;
}
export function objProgress(o: Objective, prog: number): number {
  return o.t === 'level' ? P.level : o.t === 'station' ? (P.hideout[o.station] ?? 0) : prog;
}
export function checkQuests() {
  for (const [id, st] of Object.entries(P.quests)) {
    if (st.state !== 'active') continue;
    const q = questById(id);
    if (q.obj.every((o, i) => objDone(o, st.progress[i]))) st.state = 'done';
  }
}
/** Hand over items for a quest objective. Returns number handed. */
export function handOver(qid: string, idx: number): number {
  const st = P.quests[qid]; const o = questById(qid).obj[idx];
  if (!st || (o.t !== 'hand' && o.t !== 'find')) return 0;
  const need = objTarget(o) - st.progress[idx];
  const n = Math.min(need, have(o.id));
  if (n <= 0) return 0;
  take(o.id, n);
  st.progress[idx] += n;
  checkQuests(); save();
  return n;
}
export function claimQuest(id: string): string[] {
  const st = P.quests[id];
  if (st?.state !== 'done') return [];
  const q = questById(id);
  const out: string[] = [];
  st.state = 'claimed';
  if (q.reward.money) { P.money += q.reward.money; out.push(`+${q.reward.money.toLocaleString('ru')} 🎫`); }
  if (q.reward.rep) { P.traders[q.trader].rep += q.reward.rep; out.push(`+${q.reward.rep.toFixed(2)} репутации`); }
  for (const r of q.reward.items ?? []) { giveToStash(r.id, r.n); out.push(`${def(r.id).name} ×${r.n}`); }
  if (q.reward.xp) { addXp(q.reward.xp); out.push(`+${q.reward.xp} опыта`); }
  stat('quests');
  checkQuests(); save();
  return out;
}
/** Event from raid. */
export function questEvent(ev: { t: 'kill'; target: string; boss?: boolean; loc: string } | { t: 'extract'; loc: string }) {
  for (const [id, st] of Object.entries(P.quests)) {
    if (st.state !== 'active') continue;
    questById(id).obj.forEach((o, i) => {
      if (ev.t === 'kill' && o.t === 'kill') {
        if (o.loc && o.loc !== ev.loc) return;
        const ok = o.target === 'any' ? ev.target !== 'bandit' && ev.target !== 'boss'
          : o.target === 'boss' ? !!ev.boss
          : o.target === 'bandit' ? (ev.target === 'bandit' || ev.target === 'boss') : o.target === ev.target;
        if (ok && st.progress[i] < o.n) st.progress[i]++;
      }
      if (ev.t === 'extract' && o.t === 'extract' && (!o.loc || o.loc === ev.loc) && st.progress[i] < o.n) st.progress[i]++;
    });
  }
}
/** Quest items that must spawn in this location. */
export function questSpawns(loc: string): string[] {
  const out: string[] = [];
  for (const [id, st] of Object.entries(P.quests)) {
    if (st.state !== 'active') continue;
    questById(id).obj.forEach((o, i) => { if (o.t === 'find' && o.loc === loc && st.progress[i] < 1 && have(o.id) === 0) out.push(o.id); });
  }
  return out;
}
export const QUEST_COUNT = QUESTS.length;

// ---------------- Hideout ----------------
export function stationLevel(id: string) { return P.hideout[id] ?? 0; }
export function canUpgrade(id: string): { ok: boolean; why?: string } {
  const s = stationById(id); const lv = stationLevel(id);
  const next = s.levels[lv];
  if (!next) return { ok: false, why: 'Максимальный уровень' };
  if (next.plv && P.level < next.plv) return { ok: false, why: `Нужен уровень ${next.plv}` };
  for (const [r, l] of Object.entries(next.req ?? {})) if (stationLevel(r) < l) return { ok: false, why: `Нужно: ${stationById(r).name} ур. ${l}` };
  if (P.money < next.money) return { ok: false, why: 'Не хватает талонов' };
  for (const it of next.items) if (have(it.id) < it.n) return { ok: false, why: `Не хватает: ${def(it.id).name}` };
  return { ok: true };
}
export function upgrade(id: string): boolean {
  if (!canUpgrade(id).ok) return false;
  const next = stationById(id).levels[stationLevel(id)];
  P.money -= next.money;
  for (const it of next.items) take(it.id, it.n);
  P.hideout[id] = stationLevel(id) + 1;
  if (id === 'water' || id === 'garden') P.passive[id] = Date.now();
  applyStashSize(); checkQuests(); save();
  return true;
}
export const craftSpeed = () => 1 + stationLevel('generator') * 0.15;
export function startCraft(rid: string): boolean {
  const r = RECIPES.find(x => x.id === rid)!;
  if (stationLevel(r.station) < r.lvl) return false;
  if (P.crafts.some(c => c.station === r.station)) return false;
  if (!r.in.every(i => have(i.id) >= i.n)) return false;
  for (const i of r.in) take(i.id, i.n);
  P.crafts.push({ station: r.station, recipe: r.id, endsAt: Date.now() + (r.time * 1000) / craftSpeed() });
  stat('crafts'); save();
  return true;
}
export function collectCraft(station: string): string | null {
  const i = P.crafts.findIndex(c => c.station === station && c.endsAt <= Date.now());
  if (i < 0) return null;
  const c = P.crafts.splice(i, 1)[0];
  const r = RECIPES.find(x => x.id === c.recipe)!;
  giveToStash(r.out.id, r.out.n);
  addXp(20 + r.time / 6);
  save();
  return `${def(r.out.id).name} ×${r.out.n}`;
}
// passive production: returns ready count
export function passiveInfo(id: 'water' | 'garden'): { ready: number; max: number; every: number; next: number } {
  const lv = stationLevel(id);
  const every = id === 'water' ? (lv >= 2 ? 4 : 8) * 60000 : 10 * 60000;
  const max = id === 'water' ? (lv >= 2 ? 6 : 4) : 4;
  if (!lv) return { ready: 0, max, every, next: 0 };
  const last = P.passive[id] ?? Date.now();
  const ready = Math.min(max, Math.floor((Date.now() - last) / every));
  return { ready, max, every, next: every - ((Date.now() - last) % every) };
}
export function collectPassive(id: 'water' | 'garden'): number {
  const inf = passiveInfo(id);
  if (!inf.ready) return 0;
  if (id === 'water') giveToStash('drink_water', inf.ready);
  else {
    giveToStash('food_apple', inf.ready);
    if (stationLevel('garden') >= 2) giveToStash('b_herbs', inf.ready);
  }
  P.passive[id] = Date.now();
  save();
  return inf.ready;
}

export { STATIONS };
