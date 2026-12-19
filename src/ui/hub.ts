import type { GearSlot, GridData, Item } from '../core/types';
import {
  P, save, addXp, stat, log, maxHp, traderLevel, sellPrice, buyPrice, giveToStash, cashInCoupons, applyStashSize,
  questAvailable, acceptQuest, handOver, claimQuest, questEvent, objTarget, objProgress, checkQuests,
  stationLevel, canUpgrade, upgrade, startCraft, collectCraft, passiveInfo, collectPassive, craftSpeed,
  exportSave, importSave, resetSave, have,
} from '../core/state';
import { ITEMS, def, CAT_NAMES, CAL_NAMES } from '../data/items';
import { LOCATIONS, TRADERS, QUESTS, STATIONS, RECIPES, TRADER_LEVELS, xpForLevel, questById, traderById, type LocationDef } from '../data/world';
import { h, toast, modal, confirmBox, fmt, money, fmtTime } from './dom';
import { gridView, slotView, setInvContext, iconHtml } from './inv';
import { itemMenu, type MenuAction } from './menu';
import { quickMove, slotFor, moveItem, type Src } from '../core/move';
import { makeItem, addToGrid, sortGrid, findSpot, removeFromGrid, walk, playerGrids, gridValue } from '../core/inv';
import { startRaid } from './raidui';
import { hubScene, showHubScene } from '../gfx/hubscene';
import { gunMesh } from '../raid/RaidScene';
import type { RaidResult } from '../raid/RaidScene';
import { setSound } from '../raid/sfx';

type Tab = 'gear' | 'traders' | 'quests' | 'hideout' | 'raid' | 'profile';
let tab: Tab = 'gear';
let traderId = 'old';
let traderMode: 'buy' | 'sell' = 'buy';
const root = () => document.getElementById('hub')!;
const cellSz = () => Math.max(28, Math.min(44, Math.floor(Math.min(innerWidth / 28, innerHeight / 11))));

export function showHub() {
  root().classList.add('on');
  showHubScene();
  setSound(P.settings.sound);
  applyStashSize();
  const cash = cashInCoupons();
  if (cash) toast(`Талоны зачислены на счёт: +${fmt(cash)} 🎫`, 'ok');
  checkQuests();
  render();
  if (!P.seenIntro) intro();
}

function render() {
  const r = root();
  const scrollers = [...r.querySelectorAll('.scroll')].map(e => e.scrollTop);
  r.innerHTML = '';
  const need = xpForLevel(P.level);
  const tabs: [Tab, string, string][] = [['gear', '🎒', 'Снаряжение'], ['traders', '🛒', 'Торговцы'], ['quests', '📜', 'Задания'], ['hideout', '🏚️', 'Убежище'], ['profile', '👤', 'Профиль'], ['raid', '☣️', 'В РЕЙД']];
  const doneQuests = Object.values(P.quests).filter(q => q.state === 'done').length;
  const crafted = P.crafts.filter(c => c.endsAt <= Date.now()).length + (passiveInfo('water').ready ? 1 : 0) + (passiveInfo('garden').ready ? 1 : 0);
  r.append(
    h('header', { class: 'top' },
      h('div', { class: 'logo' }, 'МЁРТВАЯ ЗОНА'),
      h('div', { class: 'lvl' }, h('span', {}, `Ур. ${P.level}`), h('div', { class: 'bar xp' }, h('i', { style: { width: (P.xp / need) * 100 + '%' } })), h('small', {}, `${fmt(P.xp)}/${fmt(need)}`)),
      h('div', { class: 'money' }, money(P.money)),
    ),
    h('nav', { class: 'tabs' }, ...tabs.map(([id, ic, name]) => h('button', {
      class: 'tab' + (tab === id ? ' on' : '') + (id === 'raid' ? ' raid' : ''), onclick: () => { tab = id; render(); },
    }, ic, h('span', {}, ' ' + name), id === 'quests' && doneQuests ? h('em', {}, String(doneQuests)) : null, id === 'hideout' && crafted ? h('em', {}, String(crafted)) : null))),
    h('main', { class: 'content' }, page()));
  if (tab !== 'gear') hubScene().setDoll(null);
  const sc = [...r.querySelectorAll('.scroll')];
  sc.forEach((e, i) => { if (scrollers[i] !== undefined) e.scrollTop = scrollers[i]; });
}
function page(): HTMLElement {
  switch (tab) {
    case 'gear': return gearPage();
    case 'traders': return tradersPage();
    case 'quests': return questsPage();
    case 'hideout': return hideoutPage();
    case 'raid': return raidPage();
    case 'profile': return profilePage();
  }
}

// ---------------- Gear & stash ----------------
function gearColumn(cell: number): HTMLElement {
  const s = (slot: GearSlot, label: string) => slotView(slot, label, P.gear, cell);
  const col = h('div', { class: 'pcol scroll gearcol' },
    h('div', { class: 'phead' }, 'Снаряжение'),
    h('div', { class: 'slots', style: { maxWidth: cell * 10 + 26 + 'px' } }, s('primary', 'Основное'), s('secondary', 'Пистолет'), s('melee', 'Холодное'), s('helmet', 'Шлем'), s('armor', 'Броня'), s('rig', 'Разгрузка'), s('backpack', 'Рюкзак'), s('secure', 'Подсумок')),
    gridView(P.pockets, cell, { title: 'Карманы' }));
  if (P.gear.rig?.grid) col.append(gridView(P.gear.rig.grid, cell, { title: 'Разгрузка' }));
  if (P.gear.backpack?.grid) col.append(gridView(P.gear.backpack.grid, cell, { title: 'Рюкзак' }));
  if (P.gear.secure?.grid) col.append(gridView(P.gear.secure.grid, cell, { title: 'Защищённый подсумок' }));
  return col;
}
function stashColumn(cell: number, title = 'Схрон'): HTMLElement {
  return h('div', { class: 'pcol scroll stashcol' },
    h('div', { class: 'phead' }, `${title} · ${P.stash.w}×${P.stash.h}`,
      h('button', { class: 'btn small', onclick: () => { sortGrid(P.stash); save(); render(); } }, 'Сортировать'),
      h('span', { class: 'muted small' }, ` стоимость ${fmt(gridValue(P.stash))}`)),
    gridView(P.stash, cell));
}

function gearPage(): HTMLElement {
  const cell = cellSz();
  setInvContext({ gear: P.gear }, () => { save(); render(); }, gearTap);
  const doll = h('div', { class: 'doll' }, h('div', { class: 'dollname' }, `Выживший · ур. ${P.level}`), h('div', { class: 'dollhint' }, '⟲ покрутить'));
  const hs = hubScene(); hs.setDoll(doll);
  hs.setGun(gunMesh(P.gear.primary?.id ?? P.gear.secondary?.id ?? P.gear.melee?.id));
  return h('div', { class: 'split' }, gearColumn(cell), doll, stashColumn(cell));
}

function bestSale(it: Item): { t: string; p: number } {
  let best = { t: TRADERS[0].id, p: 0 };
  for (const t of TRADERS) { const p = sellPrice(it, t.id); if (p > best.p) best = { t: t.id, p }; }
  return best;
}
function gearTap(it: Item, src: Src) {
  const d = def(it.id);
  const acts: MenuAction[] = [];
  const ctx = { gear: P.gear };
  const after = () => { save(); render(); };
  const sl = slotFor(it);
  if (sl && src.kind !== 'slot') acts.push({ label: 'Экипировать', cls: 'primary', run: () => { const e = moveItem(ctx, it, src, { kind: 'slot', slot: sl }); if (e) toast(e, 'bad'); after(); } });
  if (src.kind === 'slot') acts.push({ label: 'Снять в схрон', run: () => { const e = quickMove(ctx, it, src, [P.stash]); if (e) toast(e, 'bad'); after(); } });
  if (src.kind === 'grid' && src.grid === P.stash) acts.push({ label: 'В снаряжение', run: () => { const e = quickMove(ctx, it, src, playerGrids(P).filter(g => !it.grid || g !== P.gear.secure?.grid)); if (e) toast(e, 'bad'); after(); } });
  else if (src.kind === 'grid') acts.push({ label: 'В схрон', run: () => { const e = quickMove(ctx, it, src, [P.stash]); if (e) toast(e, 'bad'); after(); } });
  if (d.weapon) {
    acts.push({ label: 'Зарядить', run: () => { loadWeapon(it); after(); } });
    if (it.mag) acts.push({ label: 'Разрядить', run: () => { const n = it.mag!; const a = makeItem(it.ammo!, n); it.mag = 0; if (addToGrid(P.stash, a) > 0) giveToStash(a.id, a.n); after(); } });
  }
  if ((d.stack ?? 1) > 1 && it.n > 1 && src.kind === 'grid') acts.push({ label: 'Разделить пополам', run: () => {
    const half = Math.floor(it.n / 2); const copy = makeItem(it.id, half); copy.fir = it.fir;
    const spot = findSpot(src.grid, copy); if (!spot) { toast('Нет места', 'bad'); return; }
    it.n -= half; src.grid.items.push({ item: copy, ...spot }); after();
  } });
  if (it.grid && it.grid.items.length) acts.push({ label: 'Выгрузить содержимое в схрон', run: () => {
    for (const p of [...it.grid!.items]) { const e = quickMove(ctx, p.item, { kind: 'grid', grid: it.grid! }, [P.stash]); if (e) { toast(e, 'bad'); break; } }
    after();
  } });
  if (d.cat !== 'quest' || true) {
    const b = bestSale(it);
    acts.push({ label: `Продать · ${money(b.p)} (${traderById(b.t).name})`, run: () => { sellItem(it, src, b.t); after(); } });
  }
  acts.push({ label: 'Выбросить', cls: 'danger', run: () => confirmBox(`Выбросить «${d.name}»${it.grid?.items.length ? ' вместе с содержимым' : ''}?`, 'Выбросить', () => { detach(it, src); after(); }) });
  itemMenu(it, acts);
}
function detach(it: Item, src: Src) {
  if (src.kind === 'slot') delete P.gear[src.slot];
  else removeFromGrid(src.grid, it.uid);
}
function sellItem(it: Item, src: Src, traderId: string) {
  const p = sellPrice(it, traderId);
  detach(it, src);
  P.money += p;
  P.traders[traderId].spent += p * 0.2;
  stat('sold', p);
  toast(`Продано: ${def(it.id).name} · +${money(p)}`, 'ok');
}
function loadWeapon(it: Item) {
  const w = def(it.id).weapon!;
  const grids = [P.stash, ...playerGrids(P)];
  let ammoId = it.ammo && have(it.ammo) > 0 ? it.ammo : undefined;
  if (!ammoId) {
    let best = -1;
    for (const g of grids) for (const { p } of walk(g)) { const a = def(p.item.id).ammo; if (a && a.caliber === w.caliber && a.pen > best) { best = a.pen; ammoId = p.item.id; } }
  }
  if (!ammoId) { toast(`Нет патронов калибра ${CAL_NAMES[w.caliber]}`, 'bad'); return; }
  if (it.ammo && it.ammo !== ammoId && it.mag) { giveToStash(it.ammo, it.mag); it.mag = 0; }
  const need = w.mag - (it.mag ?? 0);
  if (need <= 0) { toast('Магазин полон'); return; }
  let got = 0;
  for (const g of grids) {
    const stack: GridData[] = [g];
    while (stack.length && got < need) {
      const cur = stack.pop()!;
      for (const p of [...cur.items]) {
        if (got >= need) break;
        if (p.item.id === ammoId) { const t = Math.min(need - got, p.item.n); p.item.n -= t; got += t; if (p.item.n <= 0) removeFromGrid(cur, p.item.uid); }
        else if (p.item.grid) stack.push(p.item.grid);
      }
    }
  }
  it.mag = (it.mag ?? 0) + got; it.ammo = ammoId;
  toast(`Заряжено: ${def(ammoId).name} ×${got}`, 'ok');
}

// ---------------- Traders ----------------
function tradersPage(): HTMLElement {
  const t = traderById(traderId);
  const lv = traderLevel(t.id);
  const next = TRADER_LEVELS[lv];
  const tr = P.traders[t.id];
  const cards = h('div', { class: 'traders' }, ...TRADERS.map(x => h('button', { class: 'tcard' + (x.id === traderId ? ' on' : ''), onclick: () => { traderId = x.id; render(); } },
    h('div', { class: 'tava' }, x.icon), h('div', {}, h('b', {}, x.name), h('small', {}, `${x.title} · ур. ${traderLevel(x.id)}`)))));
  const info = h('div', { class: 'tinfo' },
    h('p', { class: 'muted' }, t.desc),
    h('div', { class: 'small' }, `Репутация: ${tr.rep.toFixed(2)} · Уровень ${lv}/3`, next ? h('span', { class: 'muted' }, ` · след. уровень: реп. ${next.rep}, ур. игрока ${next.plv}`) : null),
    h('div', { class: 'row gap' },
      h('button', { class: 'btn' + (traderMode === 'buy' ? ' primary' : ''), onclick: () => { traderMode = 'buy'; render(); } }, 'Купить'),
      h('button', { class: 'btn' + (traderMode === 'sell' ? ' primary' : ''), onclick: () => { traderMode = 'sell'; render(); } }, 'Продать'),
      t.id === 'old' ? h('button', { class: 'btn', onclick: askHelp }, '🙏 Попросить помощи') : null));
  let body: HTMLElement;
  if (traderMode === 'buy') {
    body = h('div', { class: 'shop scroll' }, ...t.stock.map(s => {
      const d = def(s.id); const locked = s.lvl > lv; const price = buyPrice(s.id, t.id);
      const stackN = Math.min(d.stack ?? 1, d.cat === 'ammo' ? 30 : 10);
      return h('div', { class: 'srow' + (locked ? ' locked' : '') },
        h('div', { class: 'sic', html: iconHtml(s.id, 30) }),
        h('div', { class: 'sname' }, h('b', {}, d.name), h('small', {}, `${CAT_NAMES[d.cat]}${d.weapon ? ' · ' + CAL_NAMES[d.weapon.caliber] : d.ammo ? ' · пробитие ' + d.ammo.pen : d.armor ? ' · класс ' + d.armor.cls : ''}`)),
        locked ? h('div', { class: 'muted small' }, `🔒 ур. ${s.lvl}`) : h('div', { class: 'row gap' },
          h('button', { class: 'btn small', onclick: () => buy(s.id, 1, t.id), title: d.desc }, money(price)),
          (d.stack ?? 1) > 1 ? h('button', { class: 'btn small', onclick: () => buy(s.id, stackN, t.id) }, `×${stackN} · ${money(price * stackN)}`) : null),
        h('button', { class: 'btn small ghost', onclick: () => itemMenu(makeItem(s.id), []) }, 'ℹ︎'));
    }));
  } else {
    const cell = cellSz();
    setInvContext({ gear: P.gear }, () => { save(); render(); }, (it, src) => {
      const p = sellPrice(it, t.id);
      itemMenu(it, [{ label: `Продать за ${money(p)}`, cls: 'primary', run: () => { sellItem(it, src, t.id); save(); render(); } }]);
    });
    body = h('div', { class: 'split' }, stashColumn(cell, 'Нажмите на предмет, чтобы продать'));
  }
  return h('div', { class: 'tpage' }, h('div', { class: 'tleft' }, cards, info), body);
}
function buy(id: string, n: number, tid: string) {
  const price = buyPrice(id, tid) * n;
  if (P.money < price) { toast('Не хватает талонов', 'bad'); return; }
  const d = def(id);
  const it = makeItem(id, n);
  if (d.weapon) { it.mag = 0; }
  if (addToGrid(P.stash, it) > 0) { toast('Нет места в схроне', 'bad'); return; }
  P.money -= price;
  P.traders[tid].spent += price;
  P.traders[tid].rep += price / 400000;
  stat('bought', price);
  toast(`Куплено: ${d.name}${n > 1 ? ' ×' + n : ''}`, 'ok');
  save(); render();
}
function askHelp() {
  const hasWeapon = !!(P.gear.primary || P.gear.secondary) || ITEMS.some(i => i.weapon && have(i.id) > 0);
  if (hasWeapon || P.money > 4000) { toast('«Ты ещё не на мели, сынок. Справишься сам».', 'info', 3000); return; }
  if (Date.now() - P.helpAt < 15 * 60000) { toast(`«Приходи через ${fmtTime((15 * 60000 - (Date.now() - P.helpAt)) / 1000)}»`, 'info'); return; }
  P.helpAt = Date.now();
  const pistol = makeItem('pistol_hornet'); pistol.mag = 12; pistol.ammo = 'ammo_9_fmj';
  addToGrid(P.stash, pistol); giveToStash('ammo_9_fmj', 36); giveToStash('med_bandage', 2); giveToStash('bag_plastic', 1); giveToStash('drink_water', 1);
  toast('Дед Митяй дал вам старый пистолет и немного припасов.', 'ok', 3500);
  save(); render();
}

// ---------------- Quests ----------------
function questsPage(): HTMLElement {
  const list = h('div', { class: 'quests scroll' });
  const sections: [string, string[]][] = [
    ['✅ Выполнены — заберите награду', QUESTS.filter(q => P.quests[q.id]?.state === 'done').map(q => q.id)],
    ['⏳ Активные', QUESTS.filter(q => P.quests[q.id]?.state === 'active').map(q => q.id)],
    ['📬 Доступные', QUESTS.filter(q => questAvailable(q.id)).map(q => q.id)],
  ];
  for (const [title, ids] of sections) {
    if (!ids.length) continue;
    list.append(h('h3', {}, title));
    for (const id of ids) list.append(questCard(id));
  }
  const lockedN = QUESTS.filter(q => !P.quests[q.id] && !questAvailable(q.id)).length;
  const claimedN = QUESTS.filter(q => P.quests[q.id]?.state === 'claimed').length;
  list.append(h('p', { class: 'muted small' }, `Завершено: ${claimedN}/${QUESTS.length} · ещё ${lockedN} заданий откроются по мере прогресса.`));
  return list;
}
function questCard(id: string): HTMLElement {
  const q = questById(id); const st = P.quests[id]; const t = traderById(q.trader);
  const rw = q.reward;
  const rewardStr = [rw.money ? money(rw.money) : '', rw.xp ? `${rw.xp} опыта` : '', ...(rw.items ?? []).map(i => `${def(i.id).name}${i.n > 1 ? ' ×' + i.n : ''}`)].filter(Boolean).join(' · ');
  const objs = h('ul', { class: 'objs' }, ...q.obj.map((o, i) => {
    const prog = st ? objProgress(o, st.progress[i]) : 0, target = objTarget(o);
    const done = prog >= target;
    const canHand = st?.state === 'active' && (o.t === 'hand' || o.t === 'find') && !done && have(o.id) > 0;
    return h('li', { class: done ? 'done' : '' },
      `${done ? '✔' : '•'} ${o.text}${(o.t === 'hand' || o.t === 'find') ? ` (${def(o.id).name})` : ''}`,
      st ? h('span', { class: 'muted' }, ` ${Math.min(prog, target)}/${target}`) : null,
      (o.t === 'hand' || o.t === 'find') && st?.state === 'active' && !done ? h('span', { class: 'muted small' }, ` · в схроне: ${have(o.id)}`) : null,
      canHand ? h('button', { class: 'btn small primary', onclick: () => { const n = handOver(id, i); toast(`Сдано: ${n}`, 'ok'); render(); } }, 'Сдать') : null);
  }));
  return h('div', { class: 'qcard ' + (st?.state ?? 'avail') },
    h('div', { class: 'qhead' }, h('span', { class: 'tava small' }, t.icon), h('div', {}, h('b', {}, q.name), h('small', { class: 'muted' }, ` — ${t.name}`))),
    h('p', { class: 'qdesc' }, q.desc), objs,
    h('div', { class: 'qreward' }, '🎁 ', rewardStr),
    !st ? h('button', { class: 'btn primary', onclick: () => { acceptQuest(id); toast('Задание принято', 'ok'); render(); } }, 'Принять') : null,
    st?.state === 'done' ? h('button', { class: 'btn primary', onclick: () => { const r = claimQuest(id); toast('Награда: ' + r.join(', '), 'ok', 4000); render(); } }, 'Забрать награду') : null);
}

// ---------------- Hideout ----------------
function hideoutPage(): HTMLElement {
  const wrap = h('div', { class: 'hideout scroll' });
  for (const s of STATIONS) {
    const lv = stationLevel(s.id); const next = s.levels[lv];
    const can = canUpgrade(s.id);
    const card = h('div', { class: 'station' },
      h('div', { class: 'sthead' }, h('span', { class: 'stic' }, s.icon), h('div', {}, h('b', {}, s.name), h('small', { class: 'muted' }, ` · ур. ${lv}/${s.levels.length}`), h('div', { class: 'muted small' }, lv ? s.levels[lv - 1].effect : s.desc))));
    if (next) {
      card.append(h('div', { class: 'req' },
        h('span', { class: 'small' }, `Улучшение → ${next.effect}: `),
        h('span', { class: P.money >= next.money ? 'ok' : 'bad' }, money(next.money)),
        ...next.items.map(i => h('span', { class: have(i.id) >= i.n ? 'ok' : 'bad' }, ` · ${def(i.id).name} ${have(i.id)}/${i.n}`)),
        ...Object.entries(next.req ?? {}).map(([r, l]) => h('span', { class: stationLevel(r) >= l ? 'ok' : 'bad' }, ` · ${STATIONS.find(x => x.id === r)!.name} ур.${l}`)),
        next.plv ? h('span', { class: P.level >= next.plv ? 'ok' : 'bad' }, ` · ур. игрока ${next.plv}`) : null),
        h('button', { class: 'btn ' + (can.ok ? 'primary' : ''), disabled: can.ok ? undefined : 'disabled', onclick: () => { if (upgrade(s.id)) { toast(`${s.name}: уровень ${stationLevel(s.id)}`, 'ok'); addXp(100 * stationLevel(s.id)); save(); render(); } } }, can.ok ? (lv ? 'Улучшить' : 'Построить') : can.why!));
    }
    // passive
    if ((s.id === 'water' || s.id === 'garden') && lv) {
      const inf = passiveInfo(s.id);
      card.append(h('div', { class: 'row gap' }, h('span', { class: 'small' }, `Готово: ${inf.ready}/${inf.max}${inf.ready < inf.max ? ` · следующее через ${fmtTime(inf.next / 1000)}` : ''}`),
        inf.ready ? h('button', { class: 'btn small primary', onclick: () => { const n = collectPassive(s.id as 'water'); toast(`Собрано: ${n}`, 'ok'); render(); } }, 'Собрать') : null));
    }
    // crafting
    const recs = RECIPES.filter(r => r.station === s.id);
    if (recs.length) {
      const job = P.crafts.find(c => c.station === s.id);
      if (job) {
        const r = RECIPES.find(x => x.id === job.recipe)!;
        const left = (job.endsAt - Date.now()) / 1000;
        card.append(h('div', { class: 'craftjob' }, h('span', { html: iconHtml(r.out.id, 22) }), ` ${def(r.out.id).name} ×${r.out.n} · `,
          left > 0 ? h('span', { class: 'tick', 'data-ends': String(job.endsAt) }, fmtTime(left)) : h('button', { class: 'btn small primary', onclick: () => { const m = collectCraft(s.id); if (m) toast('Готово: ' + m, 'ok'); render(); } }, 'Забрать')));
      }
      const rl = h('div', { class: 'recipes' });
      for (const r of recs) {
        const ok = lv >= r.lvl; const hasAll = r.in.every(i => have(i.id) >= i.n);
        rl.append(h('div', { class: 'recipe' + (ok ? '' : ' locked') },
          h('div', { class: 'sic', html: iconHtml(r.out.id, 26) }),
          h('div', { class: 'rbody' }, h('b', {}, `${def(r.out.id).name} ×${r.out.n}`),
            h('div', { class: 'small' }, ...r.in.map((i, k) => h('span', { class: have(i.id) >= i.n ? 'ok' : 'bad' }, `${k ? ' + ' : ''}${def(i.id).name} ${have(i.id)}/${i.n}`)), h('span', { class: 'muted' }, ` · ${fmtTime(r.time / craftSpeed())}`))),
          ok ? h('button', { class: 'btn small ' + (hasAll && !job ? 'primary' : ''), disabled: hasAll && !job ? undefined : 'disabled', onclick: () => { if (startCraft(r.id)) { toast('Крафт начат', 'ok'); render(); } } }, job ? 'Занято' : 'Создать') : h('span', { class: 'muted small' }, `🔒 ур. ${r.lvl}`)));
      }
      if (lv) card.append(h('details', {}, h('summary', {}, `Рецепты (${recs.filter(r => r.lvl <= lv).length}/${recs.length})`), rl));
    }
    wrap.append(card);
  }
  return wrap;
}

// ---------------- Raid ----------------
function raidPage(): HTMLElement {
  const warn: string[] = [];
  if (!P.gear.primary && !P.gear.secondary) warn.push('нет огнестрельного оружия');
  const meds = playerGrids(P).reduce((n, g) => { for (const { p } of walk(g)) if (def(p.item.id).med) n++; return n; }, 0);
  if (!meds) warn.push('нет медикаментов');
  const w = P.gear.primary ?? P.gear.secondary;
  if (w && !w.mag) warn.push('оружие не заряжено');
  if (w) { const cal = def(w.id).weapon!.caliber; let spare = 0; for (const g of playerGrids(P)) for (const { p } of walk(g)) if (def(p.item.id).ammo?.caliber === cal) spare += p.item.n; if (!spare) warn.push('нет запасных патронов в разгрузке/карманах'); }
  if (!P.gear.backpack) warn.push('нет рюкзака — мало места для лута');
  return h('div', { class: 'raidsel scroll' },
    h('div', { class: 'locs' }, ...LOCATIONS.map(l => locCard(l, warn))),
    warn.length ? h('p', { class: 'warnline' }, '⚠️ ', warn.join(' · ')) : h('p', { class: 'ok' }, '✔ Снаряжение в порядке'),
    h('p', { class: 'muted small' }, 'При смерти вы теряете всё снаряжение, кроме защищённого подсумка. Выживите и доберитесь до точки эвакуации.'));
}
function locCard(l: LocationDef, warn: string[]): HTMLElement {
  const locked = P.level < l.minLevel;
  const threats = Object.entries(l.zmix).map(([k]) => ({ walker: 'ходячие', runner: 'бегуны', brute: 'громилы', spitter: 'плевуны' } as Record<string, string>)[k]).join(', ');
  return h('div', { class: 'loc' + (locked ? ' locked' : ''), style: { borderColor: l.color } },
    h('h3', {}, l.name), h('p', { class: 'small' }, l.desc),
    h('div', { class: 'small muted' }, `⏱ ${Math.round(l.time / 60)} мин · ☣ ${threats} · 🔫 мародёров: ${l.bandits}${l.boss ? ' + босс' : ''} · уровень лута: ${'★'.repeat(l.tier + 1)}`),
    locked ? h('div', { class: 'bad' }, `🔒 Нужен уровень ${l.minLevel}`) :
      h('button', { class: 'btn primary big', onclick: () => {
        const go = () => launch(l);
        if (warn.length) confirmBox(`Внимание: ${warn.join(', ')}. Всё равно идти?`, 'В рейд', go); else go();
      } }, '☣ Начать рейд'));
}
function launch(l: LocationDef) {
  save(true);
  root().classList.remove('on');
  stat('raids');
  startRaid(l, res => afterRaid(res));
}

function afterRaid(r: RaidResult) {
  const killLog: string[] = (r as any).killLog ?? [];
  for (const k of killLog) questEvent({ t: 'kill', target: k, boss: k === 'boss', loc: r.loc });
  const lvBefore = P.level;
  if (r.status === 'survived') {
    questEvent({ t: 'extract', loc: r.loc });
    stat('survived');
  } else {
    // lose all gear except secure container
    const secure = P.gear.secure;
    P.gear = secure ? { secure } : {};
    P.pockets.items = [];
    stat(r.status === 'dead' ? 'deaths' : 'mia');
  }
  const kills = Object.values(r.kills).reduce((a, b) => a + b, 0);
  stat('kills', kills);
  stat('zkills', (r.kills.walker ?? 0) + (r.kills.runner ?? 0) + (r.kills.brute ?? 0) + (r.kills.spitter ?? 0));
  stat('bkills', (r.kills.bandit ?? 0) + (r.kills.boss ?? 0));
  addXp(r.xp);
  checkQuests();
  log(`${r.status === 'survived' ? '✔' : '✖'} ${LOCATIONS.find(l => l.id === r.loc)!.name}: убийств ${kills}, опыт ${r.xp}`);
  save(true);
  tab = r.status === 'survived' ? 'gear' : 'raid';
  showHub();
  const title = r.status === 'survived' ? '✔ ВЫ ВЫЖИЛИ' : r.status === 'dead' ? '✖ ВЫ ПОГИБЛИ' : '✖ ПРОПАЛ БЕЗ ВЕСТИ';
  const kl = Object.entries(r.kills).map(([k, n]) => `${({ walker: 'Ходячие', runner: 'Бегуны', brute: 'Громилы', spitter: 'Плевуны', bandit: 'Мародёры', boss: 'Босс' } as Record<string, string>)[k]}: ${n}`).join(' · ');
  let close = () => {};
  close = modal(h('div', { class: 'result ' + r.status },
    h('h2', {}, title),
    h('p', {}, r.status === 'survived' ? `Эвакуация: ${r.extractName}` : `Причина: ${r.cause ?? 'неизвестно'}. Снаряжение потеряно${P.gear.secure ? ', подсумок сохранён' : ''}.`),
    h('table', { class: 'stats' },
      h('tr', {}, h('td', {}, 'Время в рейде'), h('td', {}, fmtTime(r.time))),
      h('tr', {}, h('td', {}, 'Убито'), h('td', {}, kl || '—')),
      h('tr', {}, h('td', {}, 'Обыскано'), h('td', {}, String(r.searched))),
      h('tr', {}, h('td', {}, 'Опыт'), h('td', {}, `+${fmt(r.xp)}`)),
      r.status === 'survived' ? h('tr', {}, h('td', {}, 'Вынесено добычи'), h('td', {}, money(r.lootValue))) : null),
    P.level > lvBefore ? h('p', { class: 'ok big' }, `⭐ Новый уровень: ${P.level}!`) : null,
    h('button', { class: 'btn primary', onclick: () => close() }, 'В убежище')));
}

// ---------------- Profile ----------------
function profilePage(): HTMLElement {
  const s = P.stats;
  const toggle = (k: keyof typeof P.settings, label: string) => h('label', { class: 'toggle' },
    h('input', { type: 'checkbox', checked: P.settings[k] ? 'checked' : undefined, onchange: (e: Event) => { P.settings[k] = (e.target as HTMLInputElement).checked; setSound(P.settings.sound); save(); } }), ' ', label);
  return h('div', { class: 'profile scroll' },
    h('div', { class: 'pgrid' },
      h('div', { class: 'card' }, h('h3', {}, 'Статистика'),
        h('table', { class: 'stats' }, ...[
          ['Уровень', String(P.level)], ['Макс. ОЗ', String(maxHp())], ['Рейдов', String(s.raids ?? 0)], ['Выжил', String(s.survived ?? 0)], ['Погиб', String((s.deaths ?? 0) + (s.mia ?? 0))],
          ['Убито зомби', String(s.zkills ?? 0)], ['Убито мародёров', String(s.bkills ?? 0)], ['Заданий выполнено', String(s.quests ?? 0)], ['Создано предметов', String(s.crafts ?? 0)],
        ].map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b))))),
      h('div', { class: 'card' }, h('h3', {}, 'Настройки'),
        toggle('sound', 'Звук'), toggle('aimAssist', 'Помощь в прицеливании (тач)'), toggle('damageNumbers', 'Цифры урона'),
        h('h3', {}, 'Сохранение'),
        h('p', { class: 'small muted' }, 'Прогресс хранится на этом устройстве. Сделайте резервную копию, чтобы перенести его.'),
        h('div', { class: 'row gap wrap' },
          h('button', { class: 'btn', onclick: () => { const code = exportSave(); navigator.clipboard?.writeText(code).then(() => toast('Код сохранения скопирован', 'ok'), () => showCode(code)); } }, 'Экспорт'),
          h('button', { class: 'btn', onclick: importDialog }, 'Импорт'),
          h('button', { class: 'btn danger', onclick: () => confirmBox('Стереть весь прогресс и начать заново?', 'Стереть', () => { resetSave(); render(); }) }, 'Сбросить'))),
      h('div', { class: 'card' }, h('h3', {}, 'Как играть'),
        h('ul', { class: 'small help' },
          h('li', {}, 'Левый стик — движение (до упора — бег). Правый стик — прицел, оттяните дальше — огонь.'),
          h('li', {}, 'Обыскивайте контейнеры кнопкой взаимодействия. Обыск занимает время — следите за округой.'),
          h('li', {}, 'Выстрелы и бег шумят: зомби идут на звук. Петарда отвлекает их.'),
          h('li', {}, 'Кровотечение лечится бинтом/жгутом, перелом — шиной. 💊 выбирает лекарство сам.'),
          h('li', {}, 'Доберитесь до зелёной точки эвакуации и простойте в ней 7 секунд.'),
          h('li', {}, 'ПК: WASD, мышь, R — перезарядка, E — взаимодействие, Q — удар, H — лечение, G — граната, I — инвентарь, M — карта.')),
        h('h3', {}, 'Журнал'),
        h('div', { class: 'small muted' }, ...P.log.slice(0, 8).map(l => h('div', {}, l))))));
}
function showCode(code: string) {
  modal(h('div', {}, h('p', {}, 'Скопируйте код:'), h('textarea', { class: 'code', readonly: 'readonly' }, code)));
}
function importDialog() {
  const ta = h('textarea', { class: 'code', placeholder: 'Вставьте код сохранения' }) as HTMLTextAreaElement;
  let close = () => {};
  close = modal(h('div', {}, h('p', {}, 'Импорт сохранения (текущий прогресс будет заменён):'), ta,
    h('button', { class: 'btn primary', onclick: () => { if (importSave(ta.value)) { toast('Сохранение загружено', 'ok'); close(); render(); } else toast('Неверный код', 'bad'); } }, 'Загрузить')));
}

function intro() {
  let close = () => {};
  close = modal(h('div', { class: 'intro' },
    h('h2', {}, 'Мёртвая Зона'),
    h('p', {}, 'Прошло два года после Вспышки. Вы — один из выживших в подземном убежище. Чтобы жить дальше, нужно выходить на поверхность: искать еду, медикаменты, оружие и всё, что можно обменять.'),
    h('p', {}, 'Каждая вылазка — риск. Погибнете — потеряете всё, что взяли с собой. Выберетесь — станете сильнее.'),
    h('p', { class: 'muted small' }, 'Совет: начните с задания Деда Митяя «Первая вылазка». Возьмите дробовик из схрона, зарядите его и отправляйтесь в «Тихие Сосны».'),
    h('button', { class: 'btn primary', onclick: () => { P.seenIntro = true; save(); close(); } }, 'Начать')));
}

// live timers in hideout
setInterval(() => {
  if (!root().classList.contains('on')) return;
  let needRender = false;
  document.querySelectorAll<HTMLElement>('.tick').forEach(el => {
    const left = (Number(el.dataset.ends) - Date.now()) / 1000;
    if (left <= 0) needRender = true; else el.textContent = fmtTime(left);
  });
  if (needRender && !document.querySelector('.modal-back') && !document.querySelector('.ghost')) render();
}, 1000);

export { render as renderHub };
void giveToStash; void ITEMS; void moveItem;
