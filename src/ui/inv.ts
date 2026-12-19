import type { GearSlot, GridData, Item } from '../core/types';
import { def, RARITY_COLORS, RARITY_NAMES, CAT_NAMES, CAL_NAMES } from '../data/items';
import { itemSize } from '../core/inv';
import { moveItem, type MoveCtx, type Src, slotAccepts } from '../core/move';
import { h, toast, fmt } from './dom';
import { icon3d } from '../gfx/icons';

// ---------- icons ----------
const GUN_SVG: Record<string, string> = {
  pistol: '<path d="M8 20h34l4-4h8v8H44l-2 3H30l-3 10h-9l3-10H8z"/>',
  revolver: '<path d="M6 20h40l4-3h8v7H46l-6 3H30l-3 10h-9l3-10H6zM20 16h12v10H20z"/>',
  smg: '<path d="M4 22h50v-4h10v8H54l-2 2H40l-2 10h-6l2-10H22l-4 8h-6l2-8H4z"/>',
  rifle: '<path d="M2 24l14-4h50v-3h12v7H66l-4 3H48l-3 9h-6l2-9H24l-8 8H6l6-9z"/>',
  shotgun: '<path d="M2 24l16-5h40v-1h22v6H58l-4 3H40v3H26l-10 6H6l8-8z"/>',
  sniper: '<path d="M2 25l16-5h28v-6h14v6h30v5H58l-6 3H40l-3 9h-6l2-9H22l-8 8H4l6-9z"/>',
  lmg: '<path d="M2 25l16-6h52v-3h16v8H70l-6 3H54v8H40v-8H24l-8 8H6l6-9z"/>',
};
const EMOJI: Record<string, string> = {
  vest: '🦺', jacket: '🧥', hardhat: '⛑️', mask: '🎭', moto: '🪖', army: '🪖', tac: '🪖', rig: '🎽', bag: '🛍️', backpack: '🎒',
  duffel: '👜', pouch: '👝', case: '💼', knife: '🔪', crowbar: '🔧', bat: '🏏', machete: '🗡️', shovel: '⛏️', axe: '🪓',
  grenade: '💣', pipebomb: '🧨', molotov: '🍾', firecracker: '🎇',
};

export function iconHtml(id: string, px: number): string {
  const d = def(id);
  const src = icon3d(id);
  if (src) { const k = px * 1.7 / Math.max(d.w, d.h); return `<img class="i3d" src="${src}" style="width:${Math.round(d.w * k)}px;height:${Math.round(d.h * k)}px">`; }
  if (d.weapon) {
    const vb = d.weapon.kind === 'pistol' || d.weapon.kind === 'revolver' ? '0 0 64 40' : d.weapon.kind === 'smg' ? '0 0 68 40' : '0 0 92 40';
    return `<svg class="gun" viewBox="${vb}" preserveAspectRatio="xMidYMid meet"><g fill="#c8ccc2">${GUN_SVG[d.weapon.kind]}</g></svg>`;
  }
  if (d.cat === 'ammo') {
    const col = d.ammo!.caliber === '12g' ? '#b33' : d.ammo!.pen >= 4 ? '#7aa' : d.ammo!.pen >= 3 ? '#ca6' : '#c94';
    return `<svg viewBox="0 0 40 40" style="width:${px}px;height:${px}px"><rect x="8" y="14" width="8" height="20" fill="${col}"/><path d="M8 14q4-10 8 0z" fill="#d8c27a"/><rect x="18" y="12" width="8" height="22" fill="${col}"/><path d="M18 12q4-11 8 0z" fill="#d8c27a"/><rect x="28" y="16" width="8" height="18" fill="${col}"/><path d="M28 16q4-9 8 0z" fill="#d8c27a"/></svg>`;
  }
  const e = EMOJI[d.icon] ?? d.icon;
  return `<span class="emo" style="font-size:${px}px">${e}</span>`;
}

// ---------- registry for drag & drop ----------
interface GridReg { grid: GridData; cell: number }
const grids = new WeakMap<HTMLElement, GridReg>();
let current: { ctx: MoveCtx; onChange: () => void; onTap: (it: Item, src: Src) => void } | null = null;
export function setInvContext(ctx: MoveCtx, onChange: () => void, onTap: (it: Item, src: Src) => void) {
  current = { ctx, onChange, onTap };
}

export function gridView(grid: GridData, cell: number, opts: { title?: string; cls?: string; hidden?: number } = {}): HTMLElement {
  const el = h('div', { class: 'grid ' + (opts.cls ?? '') });
  el.style.width = grid.w * cell + 'px';
  el.style.height = grid.h * cell + 'px';
  el.style.setProperty('--cell', cell + 'px');
  grids.set(el, { grid, cell });
  const hidden = opts.hidden ?? 0; // number of not-yet-searched items (show at the end)
  grid.items.forEach((p, i) => {
    const isHidden = hidden > 0 && i >= grid.items.length - hidden;
    el.append(itemEl(p.item, cell, p.r, p.x, p.y, { kind: 'grid', grid }, isHidden));
  });
  if (!opts.title) return el;
  return h('div', { class: 'gridwrap' }, h('div', { class: 'gtitle' }, opts.title), el);
}

export function itemEl(it: Item, cell: number, r: boolean, x: number, y: number, src: Src, hidden = false): HTMLElement {
  const d = def(it.id);
  const [w, hh] = itemSize(it, r);
  const el = h('div', { class: 'item' + (hidden ? ' hidden' : '') + (it.fir ? ' fir' : '') });
  el.style.left = x * cell + 'px'; el.style.top = y * cell + 'px';
  el.style.width = w * cell + 'px'; el.style.height = hh * cell + 'px';
  const rc = RARITY_COLORS[d.rarity];
  el.style.background = `radial-gradient(120% 100% at 50% 100%, ${rc}66 0%, ${rc}22 55%, #1a1e24 100%)`;
  el.style.borderColor = rc + 'aa';
  el.style.setProperty('--rc', rc);
  if (hidden) { el.innerHTML = '<span class="q">?</span>'; return el; }
  const ip = Math.min(w, hh) * cell * 0.58;
  const i3 = icon3d(it.id);
  const icon = i3 ? `<img class="i3d" src="${i3}" style="width:${d.w * cell - 4}px;height:${d.h * cell - 4}px;${r ? 'transform:rotate(-90deg)' : ''}">` : iconHtml(it.id, ip);
  el.innerHTML = `<div class="ic ${r && d.weapon && !i3 ? 'rot' : ''}${i3 ? ' has3d' : ''}">${icon}</div><div class="nm">${short(d.name)}</div>`;
  if ((d.stack ?? 1) > 1 && it.n > 1) el.append(h('div', { class: 'cnt' }, fmt(it.n)));
  if (d.weapon) el.append(h('div', { class: 'cnt' }, `${it.mag ?? 0}/${d.weapon.mag}`));
  if (d.armor && it.dur !== undefined) {
    const bar = h('div', { class: 'dur' }); bar.style.width = Math.round(100 * it.dur / d.armor.dur) + '%'; el.append(bar);
  }
  if (it.uses !== undefined && (d.med || d.cat === 'key')) el.append(h('div', { class: 'cnt' }, `${it.uses}×`));
  if (it.grid && it.grid.items.length) el.append(h('div', { class: 'badge' }, String(it.grid.items.length)));
  attachDrag(el, it, src, cell);
  return el;
}
function short(n: string) { return n.replace(/«|»/g, '').replace(/^(Пистолет|Винтовка|Автомат|Пулемёт|Револьвер|Карабин|Автопистолет|Автодробовик|Помповое ружьё) /, ''); }

export function slotView(slot: GearSlot, label: string, gear: Partial<Record<GearSlot, Item>>, cell: number): HTMLElement {
  const it = gear[slot];
  const box = h('div', { class: 'slot', 'data-slot': slot }, h('div', { class: 'slabel' }, label));
  const sz: Record<GearSlot, [number, number]> = { primary: [4, 2], secondary: [2, 2], melee: [2, 2], helmet: [2, 2], armor: [2, 2], rig: [2, 2], backpack: [2, 2], secure: [2, 2] };
  const [sw, sh] = sz[slot];
  box.style.width = sw * cell + 'px'; box.style.height = sh * cell + 'px';
  if (it) {
    const el = itemEl(it, cell, false, 0, 0, { kind: 'slot', slot });
    el.style.width = '100%'; el.style.height = '100%'; el.style.left = '0'; el.style.top = '0';
    const ic = el.querySelector('.ic') as HTMLElement | null;
    if (ic) ic.innerHTML = iconHtml(it.id, Math.min(sw, sh) * cell * 0.55);
    box.append(el);
  }
  return box;
}

// ---------- drag & drop ----------
let drag: null | {
  it: Item; src: Src; ghost: HTMLElement; cell: number; offX: number; offY: number; r: boolean; pid: number; origin: HTMLElement; preview: HTMLElement; rotBtn: HTMLElement;
} = null;

function attachDrag(el: HTMLElement, it: Item, src: Src, cell: number) {
  el.addEventListener('pointerdown', (e: PointerEvent) => {
    if (drag || e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, pid = e.pointerId;
    const rect = el.getBoundingClientRect();
    let started = false;
    const isSlot = src.kind === 'slot';
    const startR = src.kind === 'grid' ? !!src.grid.items.find(p => p.item.uid === it.uid)?.r : false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) {
        started = true;
        const [w0, h0] = itemSize(it, startR);
        const offX = isSlot ? Math.min(ev.clientX - rect.left, cell * 0.5) : Math.min(ev.clientX - rect.left, w0 * cell - 4);
        const offY = isSlot ? Math.min(ev.clientY - rect.top, cell * 0.5) : Math.min(ev.clientY - rect.top, h0 * cell - 4);
        const ghost = itemEl(it, cell, startR, 0, 0, src);
        ghost.classList.add('ghost');
        document.body.append(ghost);
        const preview = h('div', { class: 'preview' }); document.body.append(preview);
        const rotBtn = h('button', { class: 'rotbtn' }, '⟳ Повернуть');
        rotBtn.addEventListener('pointerdown', ev2 => { ev2.stopPropagation(); ev2.preventDefault(); if (drag) { drag.r = !drag.r; refreshGhost(); } });
        document.body.append(rotBtn);
        el.classList.add('dragging');
        drag = { it, src, ghost, cell, offX, offY, r: startR, pid, origin: el, preview, rotBtn };
      }
      if (started && drag) { positionGhost(ev.clientX, ev.clientY); }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', key);
      if (!started) { current?.onTap(it, src); return; }
      finishDrop(ev.clientX, ev.clientY);
    };
    const key = (ev: KeyboardEvent) => { if (drag && (ev.key === 'r' || ev.key === 'R' || ev.key === 'к' || ev.key === 'К')) { drag.r = !drag.r; refreshGhost(); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('keydown', key);
  });
}

let lastXY = [0, 0];
function refreshGhost() {
  if (!drag) return;
  const [w, hh] = itemSize(drag.it, drag.r);
  const g = itemEl(drag.it, drag.cell, drag.r, 0, 0, drag.src);
  g.classList.add('ghost');
  drag.ghost.replaceWith(g); drag.ghost = g;
  [drag.offX, drag.offY] = [Math.min(drag.offY, w * drag.cell - 4), Math.min(drag.offX, hh * drag.cell - 4)];
  positionGhost(lastXY[0], lastXY[1]);
}

function targetAt(x: number, y: number): { el: HTMLElement; reg?: GridReg; slot?: GearSlot } | null {
  const hit = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!hit) return null;
  const slotEl = hit.closest('.slot') as HTMLElement | null;
  if (slotEl) return { el: slotEl, slot: slotEl.dataset.slot as GearSlot };
  let g = hit.closest('.grid') as HTMLElement | null;
  if (!g && hit.closest('.gridwrap')) g = hit.closest('.gridwrap')!.querySelector('.grid');
  if (g && grids.has(g)) return { el: g, reg: grids.get(g)! };
  return null;
}

function positionGhost(x: number, y: number) {
  if (!drag) return;
  lastXY = [x, y];
  drag.ghost.style.left = x - drag.offX + 'px';
  drag.ghost.style.top = y - drag.offY + 'px';
  const t = targetAt(x, y);
  const pv = drag.preview;
  pv.style.display = 'none';
  if (t?.reg) {
    const rect = t.el.getBoundingClientRect();
    const [w, hh] = itemSize(drag.it, drag.r);
    const cx = Math.round((x - drag.offX - rect.left) / t.reg.cell);
    const cy = Math.round((y - drag.offY - rect.top) / t.reg.cell);
    const gx = Math.max(0, Math.min(t.reg.grid.w - w, cx)), gy = Math.max(0, Math.min(t.reg.grid.h - hh, cy));
    pv.style.display = 'block';
    pv.style.left = rect.left + gx * t.reg.cell + 'px'; pv.style.top = rect.top + gy * t.reg.cell + 'px';
    pv.style.width = w * t.reg.cell + 'px'; pv.style.height = hh * t.reg.cell + 'px';
    pv.className = 'preview ' + (okPlace(t.reg.grid, gx, gy) ? 'ok' : 'bad');
  } else if (t?.slot) {
    const rect = t.el.getBoundingClientRect();
    pv.style.display = 'block';
    pv.style.left = rect.left + 'px'; pv.style.top = rect.top + 'px'; pv.style.width = rect.width + 'px'; pv.style.height = rect.height + 'px';
    pv.className = 'preview ' + (slotAccepts(t.slot, drag.it) ? 'ok' : 'bad');
  }
}
function okPlace(g: GridData, x: number, y: number): boolean {
  if (!drag) return false;
  const [w, hh] = itemSize(drag.it, drag.r);
  if (x + w > g.w || y + hh > g.h) return false;
  for (const p of g.items) {
    if (p.item.uid === drag.it.uid) continue;
    const [pw, ph] = itemSize(p.item, p.r);
    if (x < p.x + pw && x + w > p.x && y < p.y + ph && y + hh > p.y) {
      // stacking / ammo loading allowed visually
      if (p.item.id === drag.it.id && (def(p.item.id).stack ?? 1) > 1) return true;
      if (def(drag.it.id).ammo && def(p.item.id).weapon) return true;
      return false;
    }
  }
  return true;
}

function finishDrop(x: number, y: number) {
  if (!drag || !current) return;
  const d = drag; drag = null;
  d.ghost.remove(); d.preview.remove(); d.rotBtn.remove(); d.origin.classList.remove('dragging');
  const t = targetAt(x, y);
  if (!t) return;
  let err: string | null = null;
  if (t.reg) {
    const rect = t.el.getBoundingClientRect();
    const [w, hh] = itemSize(d.it, d.r);
    const gx = Math.max(0, Math.min(t.reg.grid.w - w, Math.round((x - d.offX - rect.left) / t.reg.cell)));
    const gy = Math.max(0, Math.min(t.reg.grid.h - hh, Math.round((y - d.offY - rect.top) / t.reg.cell)));
    err = moveItem(current.ctx, d.it, d.src, { kind: 'grid', grid: t.reg.grid, x: gx, y: gy, r: d.r });
  } else if (t.slot) {
    err = moveItem(current.ctx, d.it, d.src, { kind: 'slot', slot: t.slot });
  }
  if (err) toast(err, 'bad', 1500);
  current.onChange();
}

// ---------- item info ----------
export function itemInfo(it: Item): HTMLElement {
  const d = def(it.id);
  const rows: [string, string][] = [];
  if (d.weapon) {
    const w = d.weapon;
    rows.push(['Калибр', CAL_NAMES[w.caliber]], ['Урон', w.pellets ? `${w.dmg}×${w.pellets}` : String(w.dmg)], ['Темп', `${w.rpm} выстр/мин`],
      ['Магазин', `${it.mag ?? 0}/${w.mag}`], ['Режим', w.auto ? 'Автоматический' : 'Одиночный'], ['Дальность', `${w.range} м`], ['Перезарядка', `${w.reload} с`]);
    if (it.ammo) rows.push(['Заряжено', def(it.ammo).name]);
  }
  if (d.melee) rows.push(['Урон', String(d.melee.dmg)], ['Скорость', `${d.melee.rate} уд/с`]);
  if (d.ammo) rows.push(['Калибр', CAL_NAMES[d.ammo.caliber]], ['Урон', `×${d.ammo.dmg}`], ['Пробитие', `${d.ammo.pen} класс`]);
  if (d.armor) rows.push(['Класс защиты', String(d.armor.cls)], ['Прочность', `${Math.round(it.dur ?? d.armor.dur)}/${d.armor.dur}`], ['Штраф скорости', `${Math.round(d.armor.speed * 100)}%`]);
  if (d.container) rows.push(['Вместимость', `${d.container.w}×${d.container.h}`]);
  if (d.med) {
    if (d.med.heal) rows.push(['Лечение', `${d.med.heal} ОЗ`]);
    if (d.med.bleed) rows.push(['Кровотечение', 'останавливает']);
    if (d.med.fracture) rows.push(['Перелом', 'лечит']);
    rows.push(['Применение', `${d.med.time} с`]);
    if (it.uses !== undefined) rows.push(['Осталось', `${it.uses}`]);
  }
  if (d.food) rows.push(['Энергия', `${d.food.energy > 0 ? '+' : ''}${d.food.energy}`], ['Вода', `${d.food.water > 0 ? '+' : ''}${d.food.water}`]);
  if (d.throw) rows.push(['Урон', String(d.throw.dmg)], ['Радиус', `${d.throw.radius} м`]);
  if (d.cat === 'key' && it.uses !== undefined) rows.push(['Применений', String(it.uses)]);
  rows.push(['Размер', `${d.w}×${d.h}`], ['Вес', `${d.kg} кг`], ['Цена', `${fmt(d.price)} 🎫`]);
  return h('div', { class: 'info' },
    h('div', { class: 'info-head' },
      h('div', { class: 'info-ic', html: iconHtml(it.id, 48), style: { borderColor: RARITY_COLORS[d.rarity] } }),
      h('div', {}, h('div', { class: 'info-name' }, d.name), h('div', { class: 'info-cat', style: { color: RARITY_COLORS[d.rarity] } }, `${CAT_NAMES[d.cat]} · ${RARITY_NAMES[d.rarity]}${it.fir ? ' · найдено в рейде' : ''}`))),
    h('p', { class: 'info-desc' }, d.desc),
    h('table', { class: 'stats' }, ...rows.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b)))));
}
