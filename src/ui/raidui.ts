import Phaser from 'phaser';
import { RaidScene, type RaidInput, type RaidResult, type RaidUIApi, type HudState, type RCont } from '../raid/RaidScene';
import type { LocationDef } from '../data/world';
import { P } from '../core/state';
import type { GearSlot, GridData, Item } from '../core/types';
import { def } from '../data/items';
import { h, toast, fmtTime, confirmBox } from './dom';
import { gridView, slotView, setInvContext, iconHtml } from './inv';
import { itemMenu, type MenuAction } from './menu';
import { quickMove, slotFor, moveItem, type Src } from '../core/move';
import { playerGrids, inventoryWeight, findSpot } from '../core/inv';
import { TS, T } from '../raid/mapgen';
import { unlockAudio } from '../raid/sfx';

let game: Phaser.Game | null = null;
const DPR = () => Math.min(2, window.devicePixelRatio || 1);

export function ensureGame(): Phaser.Game {
  if (game) return game;
  const dpr = DPR();
  game = new Phaser.Game({
    type: Phaser.WEBGL, parent: 'game', backgroundColor: '#000000',
    scale: { mode: Phaser.Scale.NONE, width: innerWidth * dpr, height: innerHeight * dpr, zoom: 1 / dpr },
    render: { antialias: true, powerPreference: 'high-performance' },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    audio: { noAudio: true }, banner: false, fps: { target: 60 },
  });
  if (import.meta.env.DEV) (window as any).__game = game;
  game.events.once('ready', () => { if (!game!.scene.getScene('raid')) game!.loop.sleep(); });
  window.addEventListener('resize', () => {
    const d = DPR();
    game!.scale.resize(innerWidth * d, innerHeight * d);
    game!.scale.setZoom(1 / d);
  });
  return game;
}

export function startRaid(loc: LocationDef, onEnd: (r: RaidResult) => void) {
  unlockAudio();
  const g = ensureGame();
  const root = document.getElementById('raid')!;
  root.innerHTML = '';
  root.classList.add('on');
  document.body.classList.add('inraid');
  document.getElementById('game')!.classList.add('on');
  const input: RaidInput = { mx: 0, my: 0, ax: 0, ay: 0, aiming: false, firing: false, sprint: false, mouse: null };

  // ---------- HUD DOM ----------
  const bar = (cls: string) => { const b = h('div', { class: 'bar ' + cls }, h('i')); return b; };
  const hpBar = bar('hp'), enBar = bar('en'), waBar = bar('wa'), stBar = bar('st');
  const status = h('div', { class: 'status' });
  const timer = h('div', { class: 'timer' }, '00:00');
  const exList = h('div', { class: 'exlist' });
  const weap = h('div', { class: 'weap' });
  const prog = h('div', { class: 'prog' }, h('i'), h('span'));
  const extractBox = h('div', { class: 'extracting' });
  const interactBtn = h('button', { class: 'interact' });
  const vign = h('div', { class: 'vign' });
  const hurt = h('div', { class: 'hurt' });

  const btn = (label: string, cls: string, fn: () => void, title = '') => {
    const b = h('button', { class: 'rbtn ' + cls, title }, label);
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); unlockAudio(); if (scene) fn(); });
    return b;
  };
  let scene!: RaidScene;
  const topRight = h('div', { class: 'topright' },
    btn('🎒', 'small', () => openInventory(), 'Инвентарь (I)'),
    btn('🗺️', 'small', () => openMap(), 'Карта (M)'),
    btn('⏸', 'small', () => openPause(), 'Пауза (Esc)'));
  const reloadB = btn('⟳', 'reload', () => scene.reload(), 'Перезарядка (R)');
  const swapB = btn('⇄', 'swap', () => scene.swapWeapon(), 'Сменить оружие (1/2/3)');
  const meleeB = btn('🔪', 'melee', () => scene.melee(), 'Удар (Q / F)');
  const healB = btn('💊', 'heal', () => scene.quickHeal(), 'Лечение (H)');
  const throwB = btn('💣', 'throw', () => scene.quickThrow(), 'Бросить (G)');
  interactBtn.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); doInteract(); });

  // joysticks
  const leftZone = h('div', { class: 'zone left' });
  const rightZone = h('div', { class: 'zone right' });
  const stickL = h('div', { class: 'stick' }, h('i'));
  const stickR = h('div', { class: 'stick aim' }, h('i'), h('b'));
  root.append(vign, hurt, leftZone, rightZone, stickL, stickR,
    h('div', { class: 'hud-tl' }, hpBar, h('div', { class: 'minibars' }, enBar, waBar, stBar), status),
    h('div', { class: 'hud-tc' }, timer, exList, extractBox),
    topRight, weap, prog, interactBtn, reloadB, swapB, meleeB, healB, throwB);

  const R = 60;
  const stick = (zone: HTMLElement, el: HTMLElement, onMove: (x: number, y: number, mag: number, px: number) => void, onEnd: () => void) => {
    let pid = -1, ox = 0, oy = 0;
    zone.addEventListener('pointerdown', e => {
      if (pid !== -1) return;
      e.preventDefault(); unlockAudio();
      pid = e.pointerId; ox = e.clientX; oy = e.clientY;
      el.style.left = ox + 'px'; el.style.top = oy + 'px'; el.classList.add('on');
      (el.firstChild as HTMLElement).style.transform = 'translate(-50%,-50%)';
      onMove(0, 0, 0, 0);
    });
    window.addEventListener('pointermove', e => {
      if (e.pointerId !== pid) return;
      let dx = e.clientX - ox, dy = e.clientY - oy;
      const d = Math.hypot(dx, dy);
      if (d > R) { // drag the stick origin along
        ox += (dx / d) * (d - R); oy += (dy / d) * (d - R);
        el.style.left = ox + 'px'; el.style.top = oy + 'px';
        dx = e.clientX - ox; dy = e.clientY - oy;
      }
      (el.firstChild as HTMLElement).style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      const m = Math.min(1, Math.hypot(dx, dy) / R);
      onMove(dx / R, dy / R, m, Math.hypot(dx, dy));
    });
    const end = (e: PointerEvent) => { if (e.pointerId !== pid) return; pid = -1; el.classList.remove('on'); onEnd(); };
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  stick(leftZone, stickL, (x, y) => { input.mx = x; input.my = y; input.mouse = null; }, () => { input.mx = 0; input.my = 0; });
  stick(rightZone, stickR, (x, y, _m, px) => {
    input.mouse = null;
    if (px > 10) { input.ax = x; input.ay = y; input.aiming = true; }
    input.firing = px > R * 0.62;
    stickR.classList.toggle('fire', input.firing);
  }, () => { input.aiming = false; input.firing = false; stickR.classList.remove('fire'); });

  // keyboard + mouse
  const keys = new Set<string>();
  const updKeys = () => {
    input.mx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    input.my = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
    input.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  };
  const kd = (e: KeyboardEvent) => {
    if (!scene) return;
    if (document.querySelector('.modal-back')) { if (e.code === 'Escape') { closeAllPanels(); } return; }
    if (panel && (e.code === 'KeyI' || e.code === 'Tab' || e.code === 'Escape' || e.code === 'KeyE')) { e.preventDefault(); closePanel(); return; }
    if (panel) return;
    keys.add(e.code); updKeys();
    switch (e.code) {
      case 'KeyR': scene.reload(); break;
      case 'KeyE': doInteract(); break;
      case 'KeyQ': case 'KeyF': scene.melee(); break;
      case 'KeyH': scene.quickHeal(); break;
      case 'KeyG': scene.quickThrow(); break;
      case 'Digit1': scene.swapWeapon('primary'); break;
      case 'Digit2': scene.swapWeapon('secondary'); break;
      case 'Digit3': scene.swapWeapon('melee'); break;
      case 'KeyI': case 'Tab': e.preventDefault(); openInventory(); break;
      case 'KeyM': openMap(); break;
      case 'Escape': openPause(); break;
    }
  };
  const ku = (e: KeyboardEvent) => { keys.delete(e.code); updKeys(); };
  const canvasEl = () => document.querySelector('#game canvas') as HTMLCanvasElement | null;
  const mm = (e: MouseEvent) => { if ((e as PointerEvent).pointerType === 'touch') return; input.mouse = { x: e.clientX, y: e.clientY }; input.aiming = true; };
  const md = (e: PointerEvent) => { if (e.pointerType !== 'mouse' || !scene) return; if (e.target !== canvasEl() && !(e.target as HTMLElement).classList.contains('zone')) return; input.mouse = { x: e.clientX, y: e.clientY }; unlockAudio(); if (e.button === 0) input.firing = true; if (e.button === 2) scene.melee(); };
  const mu = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; if (e.button === 0) input.firing = false; };
  const ctxm = (e: Event) => e.preventDefault();
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  window.addEventListener('pointermove', mm); window.addEventListener('pointerdown', md, true); window.addEventListener('pointerup', mu);
  window.addEventListener('contextmenu', ctxm);
  // mouse users: zones should not create sticks
  const isMouse = (e: PointerEvent) => e.pointerType === 'mouse';
  leftZone.addEventListener('pointerdown', e => { if (isMouse(e)) e.stopImmediatePropagation(); }, true);
  rightZone.addEventListener('pointerdown', e => { if (isMouse(e)) e.stopImmediatePropagation(); }, true);
  const onBlur = () => { keys.clear(); updKeys(); input.firing = false; };
  window.addEventListener('blur', onBlur);
  const onVis = () => { if (document.hidden) openPause(); };
  document.addEventListener('visibilitychange', onVis);

  // ---------- panels ----------
  let panel: HTMLElement | null = null;
  let panelCont: RCont | null = null;
  const closePanel = () => {
    panel?.remove(); panel = null;
    if (panelCont) { scene.closeCont(); panelCont = null; }
    scene.paused = scene.paused && !!document.querySelector('.pause');
  };
  const closeAllPanels = () => { document.querySelectorAll('.modal-back').forEach(m => m.remove()); };

  const cellSize = () => Math.max(28, Math.min(40, Math.floor(innerHeight / 11)));

  const renderPanel = () => {
    if (!panel) return;
    const cell = cellSize();
    const body = panel.querySelector('.pbody')!;
    body.innerHTML = '';
    const c = panelCont;
    const ro = new Set<GridData>();
    if (c && c.hidden > 0) ro.add(c.grid);
    setInvContext({ gear: P.gear, readonlyGrids: ro }, renderPanel, onTap);
    if (c) {
      const left = h('div', { class: 'pcol' },
        h('div', { class: 'phead' }, `${c.icon} ${c.name}`,
          c.hidden > 0 ? h('span', { class: 'searching' }, ' · обыск…') : h('button', { class: 'btn small', onclick: takeAll }, 'Взять всё')),
        gridView(c.grid, cell, { hidden: c.hidden }));
      body.append(left);
    }
    body.append(playerColumn(cell));
  };
  const playerColumn = (cell: number) => {
    const s = (slot: GearSlot, label: string) => slotView(slot, label, P.gear, cell * 0.9);
    const col = h('div', { class: 'pcol player' },
      h('div', { class: 'phead' }, `Снаряжение · ${inventoryWeight(P).toFixed(1)} кг`),
      h('div', { class: 'slots' }, s('primary', 'Основное'), s('secondary', 'Пистолет'), s('melee', 'Холодное'), s('helmet', 'Шлем'), s('armor', 'Броня'), s('rig', 'Разгрузка'), s('backpack', 'Рюкзак'), s('secure', 'Подсумок')),
      gridView(P.pockets, cell, { title: 'Карманы' }));
    if (P.gear.rig?.grid) col.append(gridView(P.gear.rig.grid, cell, { title: 'Разгрузка' }));
    if (P.gear.backpack?.grid) col.append(gridView(P.gear.backpack.grid, cell, { title: 'Рюкзак' }));
    if (P.gear.secure?.grid) col.append(gridView(P.gear.secure.grid, cell, { title: 'Защищённый подсумок (не теряется)' }));
    return col;
  };
  const takeAll = () => {
    const c = panelCont; if (!c || c.hidden > 0) return;
    let fail = 0;
    for (const p of [...c.grid.items]) { const err = quickMove({ gear: P.gear }, p.item, { kind: 'grid', grid: c.grid }, playerGrids(P).filter(g => g !== P.gear.secure?.grid)); if (err) fail++; }
    if (fail) toast('Не всё поместилось', 'bad');
    renderPanel();
  };
  const ownerGrid = (it: Item, src: Src): GridData | null => src.kind === 'grid' ? src.grid : null;
  const onTap = (it: Item, src: Src) => {
    const d = def(it.id);
    const acts: MenuAction[] = [];
    const inCont = panelCont && src.kind === 'grid' && src.grid === panelCont.grid;
    const ctx = { gear: P.gear };
    if (inCont) {
      acts.push({ label: 'Взять', cls: 'primary', run: () => { const e = quickMove(ctx, it, src, playerGrids(P)); if (e) toast(e, 'bad'); renderPanel(); } });
    }
    if ((d.med || d.food) && !inCont) acts.push({ label: d.med ? 'Использовать' : 'Съесть / выпить', cls: 'primary', run: () => { scene.useItem(it, ownerGrid(it, src) ?? undefined); closePanel(); } });
    if (d.throw && !inCont) acts.push({ label: 'Бросить', run: () => { scene.throwItem(it); closePanel(); } });
    const sl = slotFor(it);
    if (sl && src.kind !== 'slot') acts.push({ label: 'Экипировать', run: () => { const e = moveItem(ctx, it, src, { kind: 'slot', slot: sl }); if (e) toast(e, 'bad'); scene.player.updateGun(); renderPanel(); } });
    if (src.kind === 'slot') acts.push({ label: 'Снять', run: () => { const e = quickMove(ctx, it, src, playerGrids(P)); if (e) toast(e, 'bad'); if (src.slot === scene.player.slot) scene.swapWeapon(); scene.player.updateGun(); renderPanel(); } });
    if (panelCont && !inCont && panelCont.hidden === 0) acts.push({ label: 'Положить в контейнер', run: () => { const e = quickMove(ctx, it, src, [panelCont!.grid]); if (e) toast(e, 'bad'); scene.player.updateGun(); renderPanel(); } });
    if (!inCont && (d.stack ?? 1) > 1 && it.n > 1) acts.push({ label: 'Разделить пополам', run: () => split(it, src) });
    if (!inCont) acts.push({ label: 'Выбросить', cls: 'danger', run: () => { scene.dropItem(it, ownerGrid(it, src), src.kind === 'slot' ? src.slot : undefined); scene.player.updateGun(); renderPanel(); } });
    itemMenu(it, acts);
  };
  const split = (it: Item, src: Src) => {
    if (src.kind !== 'grid') return;
    const half = Math.floor(it.n / 2);
    const copy: Item = { uid: Math.random().toString(36).slice(2), id: it.id, n: half, fir: it.fir };
    const spot = findSpot(src.grid, copy);
    if (!spot) { toast('Нет места', 'bad'); return; }
    it.n -= half; src.grid.items.push({ item: copy, ...spot });
    renderPanel();
  };

  const openPanel = (c: RCont | null) => {
    closePanel();
    panelCont = c;
    panel = h('div', { class: 'rpanel' },
      h('div', { class: 'ptop' }, h('b', {}, c ? 'Обыск' : 'Инвентарь'), h('button', { class: 'btn', onclick: closePanel }, '✕ Закрыть')),
      h('div', { class: 'pbody' }));
    root.append(panel);
    renderPanel();
  };
  const openInventory = () => openPanel(null);
  const doInteract = () => {
    if (panel || !scene) return;
    const c = scene.interact();
    if (c) openPanel(c);
  };

  const openMap = () => {
    const m = scene.map;
    const sc = Math.min((innerWidth - 40) / m.w, (innerHeight - 90) / m.h);
    const cv = h('canvas', { class: 'mapcv' }) as HTMLCanvasElement;
    cv.width = m.w * sc * DPR(); cv.height = m.h * sc * DPR();
    cv.style.width = m.w * sc + 'px'; cv.style.height = m.h * sc + 'px';
    const c = cv.getContext('2d')!;
    c.scale(DPR() * sc, DPR() * sc);
    const col: Record<number, string> = { [T.GRASS]: '#26331f', [T.ASPHALT]: '#1e1f21', [T.LINE]: '#1e1f21', [T.WOOD]: '#4a3a2a', [T.TILEF]: '#55585a', [T.CONCRETE]: '#38393a', [T.DIRT]: '#3a3125', [T.CARPET]: '#4a2a2a', [T.SIDEWALK]: '#444', [T.WALL]: '#a06a55', [T.CWALL]: '#8a8c88', [T.WINDOW]: '#7fa6b8', [T.FENCE]: '#666', [T.TREE]: '#1b3016', [T.LOCKED]: '#c33', [T.BUSH]: '#22381c', [T.HELI]: '#b9973a' };
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { c.fillStyle = col[m.tiles[y * m.w + x]] ?? '#222'; c.fillRect(x, y, 1, 1); }
    for (const e of scene.extracts) {
      c.fillStyle = e.kind === 'closed' ? '#f55' : e.kind === 'flare' ? '#fc4' : '#5f5';
      c.beginPath(); c.arc(e.x + 0.5, e.y + 0.5, 1.6, 0, 7); c.fill();
      c.font = `${Math.max(2, 11 / sc)}px sans-serif`; c.fillStyle = '#fff'; c.textAlign = 'center';
      c.fillText(e.name + (e.kind === 'closed' ? ' ✕' : ''), e.x + 0.5, e.y - 1.5);
    }
    const px = scene.player.x / TS, py = scene.player.y / TS;
    c.fillStyle = '#4af'; c.beginPath(); c.arc(px, py, 1.4, 0, 7); c.fill();
    c.strokeStyle = '#4af'; c.lineWidth = 0.4; c.beginPath(); c.arc(px, py, 3, 0, 7); c.stroke();
    let close = () => {};
    const box = h('div', { class: 'mapbox' }, h('div', { class: 'row between' }, h('b', {}, scene.loc.name), h('button', { class: 'btn', onclick: () => close() }, '✕')), cv,
      h('div', { class: 'legend' }, '🟢 выход · 🟡 нужна ракета · 🔴 закрыт · 🔵 вы'));
    const back = h('div', { class: 'modal-back' }, box);
    close = () => back.remove();
    back.addEventListener('pointerdown', e => { if (e.target === back) close(); });
    document.body.append(back);
  };

  const openPause = () => {
    if (document.querySelector('.pause')) return;
    scene.paused = true;
    const back = h('div', { class: 'modal-back pause' });
    const resume = () => { back.remove(); scene.paused = false; };
    back.append(h('div', { class: 'modal' },
      h('h2', {}, 'Пауза'),
      h('p', { class: 'muted' }, `${scene.loc.name} · осталось ${fmtTime(scene.timeLeft)}`),
      h('div', { class: 'col gap' },
        h('button', { class: 'btn primary', onclick: resume }, 'Продолжить'),
        h('button', { class: 'btn danger', onclick: () => confirmBox('Покинуть рейд? Снаряжение будет потеряно, кроме защищённого подсумка.', 'Покинуть', () => { back.remove(); scene.paused = false; scene.endRaid('dead', 'Покинул рейд'); }) }, 'Сдаться и покинуть рейд'))));
    document.body.append(back);
  };

  // ---------- UI api for the scene ----------
  let lastInteract: string | null = '';
  const ui: RaidUIApi = {
    ready(s) { scene = s; },
    hud(s: HudState) {
      (hpBar.firstChild as HTMLElement).style.width = Math.max(0, (s.hp / s.maxHp) * 100) + '%';
      hpBar.dataset.v = `${Math.max(0, Math.ceil(s.hp))}/${s.maxHp}`;
      (enBar.firstChild as HTMLElement).style.width = s.energy + '%';
      (waBar.firstChild as HTMLElement).style.width = s.water + '%';
      (stBar.firstChild as HTMLElement).style.width = s.stamina + '%';
      const st: string[] = [];
      if (s.bleed) st.push(`<span class="bad">🩸×${s.bleed}</span>`);
      if (s.fracture) st.push(`<span class="${s.pain ? 'muted' : 'bad'}">🦴 перелом</span>`);
      if (s.energy < 15) st.push('<span class="bad">🍞 голод</span>');
      if (s.water < 15) st.push('<span class="bad">💧 жажда</span>');
      if (s.weight > 22) st.push(`<span class="${s.weight > 35 ? 'bad' : 'muted'}">🏋️ ${s.weight.toFixed(0)} кг</span>`);
      st.push(...s.buffs.map(b => `<span class="ok">${b}</span>`));
      status.innerHTML = st.join(' ');
      timer.textContent = fmtTime(s.time);
      timer.classList.toggle('warn', s.time < 120);
      exList.innerHTML = s.extracts.map(e => `<div class="ex ${e.kind}"><span class="arr" style="transform:rotate(${e.ang}rad)">➤</span> ${e.name} <b>${Math.round(e.dist)}м</b>${e.kind === 'closed' ? ' ✕' : e.kind === 'flare' ? ' 🎆' : ''}</div>`).join('');
      weap.innerHTML = `<div class="wn">${s.weapon}</div><div class="wa">${s.ammo}</div>`;
      const pr = s.reload > 0 ? s.reload : s.action;
      prog.style.display = pr > 0 ? 'block' : 'none';
      if (pr > 0) { (prog.firstChild as HTMLElement).style.width = pr * 100 + '%'; (prog.lastChild as HTMLElement).textContent = s.reload > 0 ? 'Перезарядка' : s.actionName; }
      extractBox.style.display = s.extracting > 0 ? 'block' : 'none';
      if (s.extracting > 0) extractBox.innerHTML = `Эвакуация: ${s.extractName}<div class="bar ex"><i style="width:${s.extracting * 100}%"></i></div>`;
      if (panel) { const ph = panel.querySelector('.player .phead'); if (ph) ph.textContent = `Снаряжение · ${s.weight.toFixed(1)} кг · ОЗ ${Math.ceil(s.hp)}`; }
    },
    interact(label) {
      if (label === lastInteract) return;
      lastInteract = label;
      interactBtn.style.display = label ? 'block' : 'none';
      interactBtn.textContent = label ?? '';
    },
    toast: (m, k) => toast(m, k ?? 'info'),
    hurt(n) { hurt.style.opacity = String(Math.min(0.8, 0.25 + n / 40)); setTimeout(() => (hurt.style.opacity = '0'), 120); },
    lootTick() { if (panel) renderPanel(); },
    closeLoot() { if (panel && panelCont) { panel.remove(); panel = null; panelCont = null; } },
    end(r) { cleanup(); onEnd(r); },
  };

  const cleanup = () => {
    window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
    window.removeEventListener('pointermove', mm); window.removeEventListener('pointerdown', md, true); window.removeEventListener('pointerup', mu);
    window.removeEventListener('contextmenu', ctxm); window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVis);
    closeAllPanels();
    root.innerHTML = ''; root.classList.remove('on'); document.body.classList.remove('inraid');
    document.getElementById('game')!.classList.remove('on');
    g.scene.remove('raid');
    g.loop.sleep();
  };

  g.loop.wake();
  if (g.scene.getScene('raid')) g.scene.remove('raid');
  g.scene.add('raid', RaidScene, true, { loc, input, ui, dpr: DPR() });
  void iconHtml;
}
