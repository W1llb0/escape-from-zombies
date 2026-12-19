import Phaser from 'phaser';
import { generateMap, TS, T, F_SOLID, F_OPAQUE, F_BULLET, flagFor, type MapData, type ExtractDef } from './mapgen';
import { makeTextures } from './textures';
import { sfx } from './sfx';
import { CONTAINERS, rollLoot, type ContainerType } from '../data/loot';
import { def } from '../data/items';
import type { LocationDef, ZType } from '../data/world';
import type { GridData, Item, GearSlot, WeaponStats } from '../core/types';
import { makeItem, newGrid, addToGrid, walk, playerGrids, takeFrom, countIn, inventoryWeight, removeFromGrid, findSpot } from '../core/inv';
import { P, maxHp, questSpawns } from '../core/state';

// ---------------- shared types ----------------
export interface RaidInput {
  mx: number; my: number;            // movement -1..1
  ax: number; ay: number;            // aim direction (touch)
  aiming: boolean; firing: boolean; sprint: boolean;
  mouse: { x: number; y: number } | null; // screen px (mouse aim)
}
export interface RaidResult {
  status: 'survived' | 'dead' | 'mia'; loc: string; extractName?: string; cause?: string;
  kills: Record<string, number>; xp: number; time: number; searched: number; lootValue: number;
}
export interface RCont {
  id: number; x: number; y: number; type: string; name: string; icon: string; grid: GridData;
  searched: boolean; hidden: number; spr?: Phaser.GameObjects.Image; locked?: string; tx?: number; ty?: number; search: number;
}
export interface RaidUIApi {
  ready(s: RaidScene): void;
  hud(s: HudState): void;
  interact(label: string | null): void;
  toast(msg: string, kind?: 'ok' | 'bad' | 'info'): void;
  hurt(amount: number): void;
  lootTick(): void;
  closeLoot(): void;
  end(r: RaidResult): void;
}
export interface HudState {
  hp: number; maxHp: number; energy: number; water: number; stamina: number; bleed: number; fracture: boolean; pain: boolean;
  weapon: string; ammo: string; reload: number; action: number; actionName: string; time: number;
  extracts: { name: string; dist: number; ang: number; kind: string }[];
  extracting: number; extractName: string; weight: number; slot: string;
  buffs: string[];
}

type Faction = 'p' | 'z' | 'b';
const ANG = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);

abstract class Actor {
  alive = true; ang = 0; hitFlash = 0; vx = 0; vy = 0;
  spr: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Image;
  gun?: Phaser.GameObjects.Image;
  constructor(public s: RaidScene, public x: number, public y: number, public r: number, public hp: number, public maxHp: number, public faction: Faction, tex: string) {
    this.body = s.add.image(0, 0, tex);
    this.spr = s.add.container(x, y, [this.body]).setDepth(20);
  }
  sync() {
    this.spr.setPosition(this.x, this.y).setRotation(this.ang);
    if (this.hitFlash > 0) { this.body.setTint(0xff7777); } else this.body.clearTint();
  }
  abstract die(src: Actor | null): void;
}

// ---------------- player ----------------
class Player extends Actor {
  energy = 100; water = 100; stamina = 100; bleed = 0; fracture = false; pain = 0; rush = 0; regen = 0;
  slot: GearSlot = 'secondary';
  fireCd = 0; reloadT = 0; reloadTotal = 0; swapT = 0; meleeCd = 0; recoil = 0;
  actionT = 0; actionTotal = 0; actionItem: Item | null = null; actionName = '';
  stepT = 0; staminaLock = 0; burstLock = false;
  constructor(s: RaidScene, x: number, y: number) {
    super(s, x, y, 12, maxHp(), maxHp(), 'p', 'ch_player');
    this.gun = s.add.image(14, 4, 'gun_pistol').setOrigin(0, 0.5);
    this.spr.addAt(this.gun, 0);
    this.slot = P.gear.primary ? 'primary' : P.gear.secondary ? 'secondary' : 'melee';
    this.updateGun();
  }
  weaponItem(): Item | undefined { return this.slot === 'melee' ? undefined : P.gear[this.slot]; }
  wstats(): WeaponStats | undefined { const it = this.weaponItem(); return it ? def(it.id).weapon : undefined; }
  updateGun() {
    const w = this.wstats();
    const kind = w ? w.kind : 'melee';
    this.gun!.setTexture('gun_' + kind).setVisible(!!w || !!P.gear.melee);
    this.gun!.setPosition(w ? 8 : 10, w && (w.kind === 'pistol' || w.kind === 'revolver') ? 2 : 4);
  }
  die(src: Actor | null) {
    if (!this.alive) return;
    this.alive = false;
    this.s.playerDied(src);
  }
}

// ---------------- zombies ----------------
const ZSTATS: Record<ZType, { hp: number; walk: number; run: number; dmg: number; cd: number; sight: number; r: number; xp: number; tex: string }> = {
  walker: { hp: 75, walk: 34, run: 64, dmg: 10, cd: 1.35, sight: 7.5, r: 12, xp: 15, tex: 'ch_z_walker' },
  runner: { hp: 50, walk: 50, run: 150, dmg: 7, cd: 0.9, sight: 9, r: 10, xp: 25, tex: 'ch_z_runner' },
  brute: { hp: 330, walk: 32, run: 74, dmg: 26, cd: 1.8, sight: 7, r: 19, xp: 120, tex: 'ch_z_brute' },
  spitter: { hp: 85, walk: 34, run: 70, dmg: 10, cd: 1.2, sight: 9, r: 12, xp: 50, tex: 'ch_z_spitter' },
};

class Zombie extends Actor {
  st: typeof ZSTATS.walker;
  state: 'idle' | 'wander' | 'chase' | 'invest' = 'idle';
  target: Actor | null = null; tx = 0; ty = 0; lastSeenT = 0;
  senseT = Math.random() * 0.3; atkCd = 0; groanT = 2 + Math.random() * 8; wanderT = Math.random() * 4; spitCd = 2;
  stuckT = 0; lx = 0; ly = 0;
  constructor(s: RaidScene, x: number, y: number, public type: ZType) {
    super(s, x, y, ZSTATS[type].r, ZSTATS[type].hp, ZSTATS[type].hp, 'z', ZSTATS[type].tex);
    this.st = ZSTATS[type];
    this.ang = Math.random() * Math.PI * 2;
    this.spr.setDepth(19);
  }
  die(src: Actor | null) {
    if (!this.alive) return;
    this.alive = false;
    this.s.onKill(this, src);
  }
}

// ---------------- bandits ----------------
const BANDIT_GUNS = [
  ['pistol_hornet', 'shotgun_double', 'pistol_compact', 'smg_wasp', 'pistol_hornet'],
  ['smg_wasp', 'shotgun_farmer', 'rifle_taiga', 'smg_tramp', 'pistol_compact'],
  ['ar_scout', 'ar_ural', 'shotgun_thunder', 'dmr_falcon', 'smg_tramp'],
];
class Bandit extends Actor {
  weapon: Item; w: WeaponStats; ammoId: string; armor?: Item; helmet?: Item;
  state: 'patrol' | 'alert' | 'combat' = 'patrol';
  home: { x: number; y: number }; tx: number; ty: number;
  target: Actor | null = null; react = 0; fireCd = 0; burst = 0; reloadT = 0; senseT = 0; strafeT = 0; strafeDir = 1;
  lastSeenT = 0; lsx = 0; lsy = 0; moveT = 0; stuckT = 0; lx = 0; ly = 0; barkT = 0;
  constructor(s: RaidScene, x: number, y: number, tier: number, public boss = false) {
    super(s, x, y, boss ? 15 : 12, boss ? 520 : 100, boss ? 520 : 100, 'b', boss ? 'ch_boss' : 'ch_bandit');
    const gid = boss ? 'lmg_titan' : BANDIT_GUNS[Math.min(2, tier)][Math.floor(Math.random() * 5)];
    this.weapon = makeItem(gid); this.w = def(gid).weapon!;
    const cal = this.w.caliber;
    const ammoOpts = { '9mm': ['ammo_9_fmj', 'ammo_9_hp', 'ammo_9_ap'], '45': ['ammo_45_fmj', 'ammo_45_hp', 'ammo_45_ap'], '556': ['ammo_556_fmj', 'ammo_556_ap'], '762': ['ammo_762_fmj', 'ammo_762_ap'], '12g': ['ammo_12_buck', 'ammo_12_slug'], '308': ['ammo_308_fmj', 'ammo_308_ap'] }[cal];
    this.ammoId = Math.random() < 0.2 + tier * 0.15 ? ammoOpts[ammoOpts.length - 1] : ammoOpts[0];
    this.weapon.mag = this.w.mag; this.weapon.ammo = this.ammoId;
    const ar = boss ? 'armor_heavy' : Math.random() < 0.25 + tier * 0.22 ? [['armor_tires', 'armor_police'], ['armor_police', 'armor_plate'], ['armor_plate', 'armor_assault']][Math.min(2, tier)][Math.random() < 0.7 ? 0 : 1] : null;
    if (ar) this.armor = makeItem(ar);
    const hm = boss ? 'helmet_tac' : Math.random() < 0.2 + tier * 0.2 ? [['helmet_hard', 'helmet_moto'], ['helmet_moto', 'helmet_army'], ['helmet_army', 'helmet_tac']][Math.min(2, tier)][Math.random() < 0.7 ? 0 : 1] : null;
    if (hm) this.helmet = makeItem(hm);
    this.home = { x, y }; this.tx = x; this.ty = y;
    this.gun = s.add.image(8, 4, 'gun_' + this.w.kind).setOrigin(0, 0.5);
    this.spr.addAt(this.gun, 0);
    this.ang = Math.random() * 6.28;
    if (boss) { this.spr.setScale(1.15); }
  }
  die(src: Actor | null) {
    if (!this.alive) return;
    this.alive = false;
    this.s.onKill(this, src);
  }
}

interface Bullet { x: number; y: number; dx: number; dy: number; speed: number; left: number; dmg: number; pen: number; owner: Actor; tracer: number; px: number; py: number; life: number }
interface Proj { x: number; y: number; vx: number; vy: number; t: number; kind: 'frag' | 'fire' | 'noise' | 'spit'; dmg: number; radius: number; spr: Phaser.GameObjects.Image; owner: Actor; z: number; vz: number; pops?: number }
interface Fire { x: number; y: number; r: number; t: number; dmg: number; parts: Phaser.GameObjects.Image[] }
interface Extract extends ExtractDef { px: number; py: number; ring?: Phaser.GameObjects.Image; label?: Phaser.GameObjects.Text; flareUsed?: boolean }

const NR = 180;

export class RaidScene extends Phaser.Scene {
  loc!: LocationDef; map!: MapData; layer!: Phaser.Tilemaps.TilemapLayer; tmap!: Phaser.Tilemaps.Tilemap;
  input2!: RaidInput; ui!: RaidUIApi;
  player!: Player; zombies: Zombie[] = []; bandits: Bandit[] = [];
  conts: RCont[] = []; bullets: Bullet[] = []; projs: Proj[] = []; fires: Fire[] = []; extracts: Extract[] = [];
  doors: { x: number; y: number; key: string }[] = [];
  flow!: Int16Array; flowQ!: Int32Array; flowT = 0;
  rays = new Float32Array(NR);
  dark!: Phaser.GameObjects.Graphics; visG!: Phaser.GameObjects.Graphics; tracerG!: Phaser.GameObjects.Graphics;
  timeLeft = 0; elapsed = 0; ended = false; paused = false;
  kills: Record<string, number> = {}; xp = 0; searched = 0;
  startUids = new Set<string>();
  extracting = 0; extractAt: Extract | null = null;
  openCont: RCont | null = null; searchT = 0;
  hudT = 0; interactTarget: { kind: 'cont' | 'door'; c?: RCont; d?: { x: number; y: number; key: string } } | null = null;
  decals: Phaser.GameObjects.Image[] = [];
  dmgTexts: Phaser.GameObjects.Text[] = [];
  dpr = 1;
  baseZoom = 1;

  constructor() { super('raid'); }

  init(data: { loc: LocationDef; input: RaidInput; ui: RaidUIApi; dpr: number }) {
    this.loc = data.loc; this.input2 = data.input; this.ui = data.ui; this.dpr = data.dpr;
    this.zombies = []; this.bandits = []; this.conts = []; this.bullets = []; this.projs = []; this.fires = []; this.extracts = [];
    this.kills = {}; this.xp = 0; this.searched = 0; this.ended = false; this.extracting = 0; this.openCont = null; this.decals = []; this.dmgTexts = [];
  }

  create() {
    makeTextures(this);
    const loc = this.loc;
    const m = this.map = generateMap(loc, Date.now());
    this.timeLeft = loc.time;
    // tilemap
    const data: number[][] = [];
    for (let y = 0; y < m.h; y++) { const row: number[] = []; for (let x = 0; x < m.w; x++) row.push(this.tileIndex(x, y)); data.push(row); }
    this.tmap = this.make.tilemap({ data, tileWidth: TS, tileHeight: TS });
    const ts = this.tmap.addTilesetImage('tiles', 'tiles', TS, TS, 0, 0)!;
    this.layer = this.tmap.createLayer(0, ts, 0, 0)!.setDepth(0);
    this.cameras.main.setBounds(0, 0, m.w * TS, m.h * TS);
    this.cameras.main.setBackgroundColor('#000');

    // props
    for (const p of m.props) {
      if (p.kind === 'car') {
        const vert = p.w === 2;
        const img = this.add.image((p.x + p.w / 2) * TS, (p.y + p.h / 2) * TS, 'p_car_v').setDepth(5);
        img.setDisplaySize(64, 96);
        if (!vert) img.setRotation(Math.PI / 2);
        if (Math.random() < 0.5) img.rotation += Math.PI;
        img.setTint(Phaser.Display.Color.GetColor(150 + Math.random() * 105, 150 + Math.random() * 105, 150 + Math.random() * 105));
      } else this.add.image((p.x + 0.5) * TS, (p.y + 0.5) * TS, 'p_' + p.kind).setRotation(p.rot * Math.PI / 2).setDepth(5);
    }
    // containers
    let cid = 0;
    const questIds = questSpawns(loc.id);
    for (const c of m.containers) {
      const ct = CONTAINERS[c.type];
      const g = newGrid(ct.w, ct.h);
      for (const l of rollLoot(ct, loc.tier)) { const it = makeItem(l.id, l.n); it.fir = true; addToGrid(g, it); }
      const rc: RCont = { id: cid++, x: (c.x + 0.5) * TS, y: (c.y + 0.5) * TS, type: c.type, name: ct.name, icon: ct.icon, grid: g, searched: false, hidden: 0, locked: c.locked, tx: c.x, ty: c.y, search: ct.search };
      if (c.type !== 'car') rc.spr = this.add.image(rc.x, rc.y, 'c_' + c.type).setDepth(6);
      this.conts.push(rc);
    }
    // quest items → random indoor containers far from spawn
    for (const qid of questIds) {
      const cands = this.conts.filter(c => !['car', 'dumpster', 'body'].includes(c.type) && dist(c.x, c.y, m.spawn.x * TS, m.spawn.y * TS) > 20 * TS);
      const c = cands[Math.floor(Math.random() * cands.length)] ?? this.conts[0];
      if (!c) continue;
      const it = makeItem(qid); it.fir = true;
      if (addToGrid(c.grid, it) > 0) { c.grid.h += 2; addToGrid(c.grid, it); }
    }
    this.doors = m.doors.map(d => ({ ...d }));

    // extracts
    for (const e of m.extracts) {
      const ex: Extract = { ...e, px: (e.x + 0.5) * TS, py: (e.y + 0.5) * TS };
      if (e.kind === 'flare') this.add.image(ex.px, ex.py, 'p_heli').setDepth(2).setAlpha(0.9);
      if (e.kind !== 'closed') ex.ring = this.add.image(ex.px, ex.py, 'fx_ring').setDepth(3).setDisplaySize(TS * 3.6, TS * 3.6).setAlpha(e.kind === 'flare' ? 0.5 : 0.85);
      ex.label = this.add.text(ex.px, ex.py - TS * 2.2, e.name + (e.kind === 'closed' ? ' (закрыто)' : ''), { fontFamily: 'system-ui, sans-serif', fontSize: '13px', color: e.kind === 'closed' ? '#ff7a7a' : '#9dff9d', stroke: '#000', strokeThickness: 3, resolution: 2 }).setOrigin(0.5).setDepth(40);
      this.extracts.push(ex);
    }

    // actors
    this.player = new Player(this, (m.spawn.x + 0.5) * TS, (m.spawn.y + 0.5) * TS);
    this.player.spr.setDepth(22);
    for (const z of m.zombies) this.zombies.push(new Zombie(this, (z.x + 0.5) * TS, (z.y + 0.5) * TS, z.type));
    for (const b of m.bandits) {
      const bd = new Bandit(this, (b.x + 0.5) * TS, (b.y + 0.5) * TS, this.loc.tier + (b.guard ? 1 : 0), !!b.boss);
      this.bandits.push(bd);
    }
    for (const it of Object.values(P.gear)) if (it) { this.startUids.add(it.uid); if (it.grid) for (const { p } of walk(it.grid)) this.startUids.add(p.item.uid); }
    for (const { p } of walk(P.pockets)) this.startUids.add(p.item.uid);

    // fx layers
    this.tracerG = this.add.graphics().setDepth(30);
    this.dark = this.add.graphics().setDepth(50);
    this.visG = this.make.graphics({}, false);
    const mask = this.visG.createGeometryMask();
    mask.setInvertAlpha(true);
    this.dark.setMask(mask);

    this.flow = new Int16Array(m.w * m.h);
    this.flowQ = new Int32Array(m.w * m.h);

    const cam = this.cameras.main;
    this.resize();
    cam.startFollow(this.player.spr, true, 0.15, 0.15);
    this.scale.on('resize', this.resize, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.resize, this));
    this.ui.toast(`${loc.name}. Найдите точку эвакуации!`, 'info');
    this.ui.ready(this);
  }

  resize() {
    const cssH = this.scale.height / this.dpr;
    this.baseZoom = Phaser.Math.Clamp(cssH / (12.5 * TS), 0.7, 1.5);
    this.cameras.main.setZoom(this.baseZoom * this.dpr);
  }

  tileIndex(x: number, y: number) { return this.map.tiles[y * this.map.w + x] * 4 + ((x * 7 + y * 13 + ((x * y) % 5)) % 4); }
  flagAt(px: number, py: number) { const x = Math.floor(px / TS), y = Math.floor(py / TS); if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return F_SOLID | F_OPAQUE | F_BULLET; return this.map.flags[y * this.map.w + x]; }

  // DDA raycast in tile grid. Returns distance to first cell with mask flags.
  castRay(x0: number, y0: number, ang: number, maxD: number, mask: number): number {
    const W = this.map.w, H = this.map.h, flags = this.map.flags;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    let mx = Math.floor(x0 / TS), my = Math.floor(y0 / TS);
    const ddx = dx === 0 ? 1e9 : Math.abs(TS / dx), ddy = dy === 0 ? 1e9 : Math.abs(TS / dy);
    let sx: number, sy: number, stx: number, sty: number;
    if (dx < 0) { stx = -1; sx = (x0 / TS - mx) * ddx; } else { stx = 1; sx = (mx + 1 - x0 / TS) * ddx; }
    if (dy < 0) { sty = -1; sy = (y0 / TS - my) * ddy; } else { sty = 1; sy = (my + 1 - y0 / TS) * ddy; }
    for (let i = 0; i < 200; i++) {
      let d: number;
      if (sx < sy) { d = sx; sx += ddx; mx += stx; } else { d = sy; sy += ddy; my += sty; }
      if (d > maxD) return maxD;
      if (mx < 0 || my < 0 || mx >= W || my >= H) return d;
      if (flags[my * W + mx] & mask) return d;
    }
    return maxD;
  }
  los(ax: number, ay: number, bx: number, by: number, mask = F_OPAQUE) {
    const d = dist(ax, ay, bx, by);
    return this.castRay(ax, ay, Math.atan2(by - ay, bx - ax), d, mask) >= d - 2;
  }

  // ---------------- main loop ----------------
  update(_t: number, dms: number) {
    if (this.ended || this.paused) return;
    const dt = Math.min(0.05, dms / 1000);
    this.elapsed += dt;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) { this.endRaid('mia', 'Время вышло'); return; }
    this.flowT -= dt;
    if (this.flowT <= 0) { this.computeFlow(); this.flowT = 0.35; }
    this.updatePlayer(dt);
    for (const z of this.zombies) if (z.alive) this.updateZombie(z, dt);
    for (const b of this.bandits) if (b.alive) this.updateBandit(b, dt);
    this.separate();
    this.updateBullets(dt);
    this.updateProjs(dt);
    this.updateFires(dt);
    this.updateVision();
    this.updateExtract(dt);
    this.updateSearch(dt);
    for (const a of [this.player, ...this.zombies, ...this.bandits]) if (a.alive) { a.hitFlash -= dt; a.sync(); }
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.1; this.pushHud(); }
  }

  // ---------------- player ----------------
  playerSpeed(): number {
    const p = this.player;
    let sp = 128;
    const w = inventoryWeight(P);
    const over = Math.max(0, w - 22);
    sp *= 1 - Math.min(0.45, over * 0.015);
    const ar = P.gear.armor ? def(P.gear.armor.id).armor!.speed : 0;
    sp *= 1 - ar;
    if (p.fracture && p.pain <= 0) sp *= 0.62;
    if (p.rush > 0) sp *= 1.25;
    if (p.actionT > 0) sp *= 0.5;
    if (this.input2.aiming || this.input2.firing) sp *= 0.82;
    return sp;
  }

  updatePlayer(dt: number) {
    const p = this.player, inp = this.input2;
    if (!p.alive) return;
    // survival
    p.energy = Math.max(0, p.energy - dt / 7);
    p.water = Math.max(0, p.water - dt / 5);
    if (p.energy <= 0 || p.water <= 0) this.hurtPlayer(dt * 0.6, null, 'Истощение', true);
    if (p.bleed > 0) this.hurtPlayer(dt * 0.9 * p.bleed, null, 'Кровотечение', true);
    if (p.regen > 0) { p.regen -= dt; p.hp = Math.min(p.maxHp, p.hp + 3 * dt); }
    if (p.pain > 0) p.pain -= dt;
    if (p.rush > 0) p.rush -= dt;
    // movement
    let mx = inp.mx, my = inp.my;
    const mag = Math.min(1, Math.hypot(mx, my));
    if (this.openCont) { mx = 0; my = 0; }
    const sprintWanted = (inp.sprint || mag > 0.93) && !inp.aiming && !inp.firing && p.actionT <= 0 && !(p.fracture && p.pain <= 0);
    const sprinting = sprintWanted && mag > 0.3 && p.stamina > 0 && p.staminaLock <= 0;
    if (sprinting) { p.stamina -= dt * 16; if (p.stamina <= 0) { p.stamina = 0; p.staminaLock = 1.5; } }
    else { p.staminaLock -= dt; p.stamina = Math.min(100, p.stamina + dt * (mag > 0.1 ? 9 : 15)); }
    const sp = this.playerSpeed() * (sprinting ? 1.5 : 1);
    if (mag > 0.05) {
      const k = mag > 1 ? 1 / mag : 1;
      this.moveActor(p, mx * k * sp * dt, my * k * sp * dt);
      p.stepT -= dt;
      if (p.stepT <= 0) { p.stepT = 0.45; this.noise(p.x, p.y, sprinting ? 6.5 : mag > 0.6 ? 3.2 : 1.2, p); }
    }
    // aim
    let aimAng: number | null = null;
    if (inp.mouse) {
      const wp = this.cameras.main.getWorldPoint(inp.mouse.x * this.dpr, inp.mouse.y * this.dpr);
      aimAng = Math.atan2(wp.y - p.y, wp.x - p.x);
    } else if (inp.aiming && Math.hypot(inp.ax, inp.ay) > 0.1) {
      aimAng = Math.atan2(inp.ay, inp.ax);
      if (P.settings.aimAssist) aimAng = this.assist(aimAng);
    }
    if (aimAng !== null) p.ang = aimAng;
    else if (mag > 0.1) p.ang = ANG(p.ang + ANG(Math.atan2(my, mx) - p.ang) * Math.min(1, dt * 12));
    const cam = this.cameras.main;
    const look = aimAng !== null ? 70 : 20;
    cam.setFollowOffset(-Math.cos(p.ang) * look, -Math.sin(p.ang) * look);

    // timers
    p.fireCd -= dt; p.meleeCd -= dt; p.swapT -= dt;
    p.recoil = Math.max(0, p.recoil - dt * 14);
    if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) this.finishReload(); }
    if (p.actionT > 0) { p.actionT -= dt; if (p.actionT <= 0) this.finishAction(); }

    // fire
    if (inp.firing && !this.openCont && p.swapT <= 0) {
      if (p.slot === 'melee') this.melee();
      else this.tryFire();
    } else p.burstLock = false;

    // interaction target
    this.findInteract();
  }

  assist(a: number): number {
    const p = this.player;
    const w = p.wstats();
    const range = (w?.range ?? 2) * TS;
    let best: Actor | null = null, bd = 0.26;
    for (const e of [...this.zombies, ...this.bandits]) {
      if (!e.alive || !e.spr.visible) continue;
      const d = dist(p.x, p.y, e.x, e.y);
      if (d > range) continue;
      const da = Math.abs(ANG(Math.atan2(e.y - p.y, e.x - p.x) - a));
      if (da < bd && this.los(p.x, p.y, e.x, e.y, F_BULLET)) { bd = da; best = e; }
    }
    if (!best) return a;
    const ta = Math.atan2(best.y - p.y, best.x - p.x);
    return a + ANG(ta - a) * 0.7;
  }

  tryFire() {
    const p = this.player;
    const it = p.weaponItem(); const w = p.wstats();
    if (!it || !w) return;
    if (p.reloadT > 0) return;
    if (p.actionT > 0) { p.actionT = 0; p.actionItem = null; this.ui.toast('Действие прервано', 'bad'); }
    if (p.fireCd > 0) return;
    if ((it.mag ?? 0) <= 0) {
      if (!p.burstLock) { sfx.empty(); this.reload(); }
      p.burstLock = true; return;
    }
    if (!w.auto && p.burstLock && this.input2.mouse) return; // mouse: semi-auto requires click per shot
    p.burstLock = true;
    it.mag!--;
    p.fireCd = 60 / w.rpm;
    const ammo = def(it.ammo ?? 'ammo_9_fmj').ammo!;
    this.fireWeapon(p, w, ammo.dmg, ammo.pen, p.ang, p.recoil);
    p.recoil = Math.min(w.recoil * 6, p.recoil + w.recoil);
    this.cameras.main.shake(60, 0.0015 * Math.min(3, w.recoil));
    if ((it.mag ?? 0) <= 0 && this.hasAmmo(w.caliber)) setTimeout(() => this.player.alive && this.reload(), 150);
  }

  fireWeapon(owner: Actor, w: WeaponStats, ammoDmg: number, pen: number, ang: number, extraSpread: number) {
    const pellets = w.pellets && ammoDmg < 3 ? w.pellets : 1; // slugs are a single projectile
    const npcMul = owner.faction === 'b' ? 0.55 : 1; // NPCs hit softer, keeps fights fair on mobile
    const muzzleX = owner.x + Math.cos(ang) * 22, muzzleY = owner.y + Math.sin(ang) * 22;
    for (let i = 0; i < pellets; i++) {
      const spread = (w.spread + extraSpread) * (Math.PI / 180);
      const a = ang + (Math.random() - 0.5) * spread * (pellets > 1 ? 1 : 1.2);
      // spawn from owner's center so bullets do not skip walls; tracers start at muzzle
      this.bullets.push({ x: owner.x, y: owner.y, px: muzzleX, py: muzzleY, dx: Math.cos(a), dy: Math.sin(a), speed: 1500 + Math.random() * 200, left: w.range * TS * (pellets > 1 ? 1 : 1.3), dmg: w.dmg * ammoDmg * npcMul * (0.9 + Math.random() * 0.2), pen, owner, tracer: 0, life: 0 });
    }
    const fl = this.add.image(muzzleX, muzzleY, 'fx_flash').setDepth(31).setScale(1.2).setRotation(ang);
    this.tweens.add({ targets: fl, alpha: 0, scale: 0.4, duration: 70, onComplete: () => fl.destroy() });
    sfx.shot(w.kind, dist(owner.x, owner.y, this.player.x, this.player.y));
    this.noise(owner.x, owner.y, w.noise, owner);
  }

  hasAmmo(cal: string) {
    for (const g of playerGrids(P)) for (const { p } of walk(g)) { const a = def(p.item.id).ammo; if (a && a.caliber === cal) return true; }
    return false;
  }

  reload() {
    const p = this.player; const it = p.weaponItem(); const w = p.wstats();
    if (!it || !w || p.reloadT > 0) return;
    if ((it.mag ?? 0) >= w.mag) return;
    if (!this.hasAmmo(w.caliber)) { this.ui.toast('Нет патронов калибра ' + w.caliber, 'bad'); return; }
    p.reloadT = p.reloadTotal = w.reload;
    sfx.reload();
  }
  finishReload() {
    const p = this.player; const it = p.weaponItem(); const w = p.wstats();
    if (!it || !w) return;
    const grids = playerGrids(P);
    // choose ammo: same type if available, else best pen
    let ammoId = it.ammo && countIn(grids, it.ammo) > 0 ? it.ammo : undefined;
    if (!ammoId) {
      let best = -1;
      for (const g of grids) for (const { p: pl } of walk(g)) { const a = def(pl.item.id).ammo; if (a && a.caliber === w.caliber && a.pen > best) { best = a.pen; ammoId = pl.item.id; } }
    }
    if (!ammoId) return;
    if (it.ammo && it.ammo !== ammoId && (it.mag ?? 0) > 0) {
      // unload old rounds back
      const back = makeItem(it.ammo, it.mag!);
      for (const g of grids) { if (addToGrid(g, back) <= 0) break; }
      it.mag = 0;
    }
    const need = w.mag - (it.mag ?? 0);
    const got = takeFrom(grids, ammoId, need);
    it.mag = (it.mag ?? 0) + got; it.ammo = ammoId;
    sfx.click();
  }

  melee() {
    const p = this.player;
    if (p.meleeCd > 0 || p.reloadT > 0) return;
    const mi = P.gear.melee; const ms = mi ? def(mi.id).melee! : { dmg: 12, rate: 2, reach: 30, bleed: 0 };
    p.meleeCd = 1 / ms.rate;
    sfx.swing();
    this.noise(p.x, p.y, 1.5, p);
    // swing anim
    if (p.gun) { this.tweens.add({ targets: p.gun, angle: { from: -50, to: 40 }, duration: 140, yoyo: false, onComplete: () => p.gun && p.gun.setAngle(0) }); }
    let hit = false;
    for (const e of [...this.zombies, ...this.bandits]) {
      if (!e.alive) continue;
      const d = dist(p.x, p.y, e.x, e.y);
      if (d > ms.reach + e.r + 10) continue;
      const da = Math.abs(ANG(Math.atan2(e.y - p.y, e.x - p.x) - p.ang));
      if (da > 0.9) continue;
      this.damage(e, ms.dmg * (0.9 + Math.random() * 0.2), 0, p, 'melee');
      // knockback
      const kb = 10;
      this.moveActor(e, Math.cos(p.ang) * kb, Math.sin(p.ang) * kb);
      hit = true;
    }
    if (hit) sfx.hit();
  }

  swapWeapon(slot?: GearSlot) {
    const p = this.player;
    const order: GearSlot[] = ['primary', 'secondary', 'melee'];
    let next: GearSlot | undefined = slot;
    if (!next) {
      const i = order.indexOf(p.slot);
      for (let k = 1; k <= 3; k++) { const s = order[(i + k) % 3]; if (s === 'melee' || P.gear[s]) { next = s; break; } }
    }
    if (!next || next === p.slot) return;
    if (next !== 'melee' && !P.gear[next]) return;
    p.slot = next; p.swapT = 0.35; p.reloadT = 0;
    p.updateGun(); sfx.click();
  }

  // --- items in raid ---
  useItem(it: Item, grid?: GridData) {
    const p = this.player; const d = def(it.id);
    if (!p.alive) return;
    if (d.med || d.food) {
      if (p.actionT > 0) return;
      p.actionItem = it; p.actionT = p.actionTotal = (d.med?.time ?? d.food!.time);
      p.actionName = d.name;
      void grid;
      return;
    }
    if (d.throw) { this.throwItem(it); return; }
  }
  finishAction() {
    const p = this.player; const it = p.actionItem; p.actionItem = null;
    if (!it) return;
    const d = def(it.id);
    // make sure the item is still with us
    const found = this.findPlayerItem(it.uid);
    if (!found) return;
    if (d.med) {
      const m = d.med;
      if (m.heal) p.hp = Math.min(p.maxHp, p.hp + m.heal);
      if (m.bleed) p.bleed = 0;
      if (m.fracture) p.fracture = false;
      if (m.pain) p.pain = m.pain;
      if (m.speed) p.rush = m.speed;
      if (m.regen) p.regen = m.regen;
      sfx.heal();
      if (it.uses && it.uses > 1) it.uses--; else removeFromGrid(found, it.uid);
    } else if (d.food) {
      p.energy = Math.min(100, p.energy + d.food.energy); p.water = Math.max(0, Math.min(100, p.water + d.food.water));
      if (d.food.heal) p.hp = Math.min(p.maxHp, p.hp + d.food.heal);
      if (it.id === 'drink_energy') p.stamina = 100;
      sfx.pickup();
      if (it.n > 1) it.n--; else removeFromGrid(found, it.uid);
    }
    this.ui.lootTick();
  }
  findPlayerItem(uid: string): GridData | null {
    for (const g of playerGrids(P)) for (const r of walk(g)) if (r.p.item.uid === uid) return r.g;
    return null;
  }
  quickHeal() {
    const p = this.player;
    const grids = playerGrids(P);
    const all: Item[] = [];
    for (const g of grids) for (const { p: pl } of walk(g)) if (def(pl.item.id).med) all.push(pl.item);
    let pickIt: Item | undefined;
    if (p.bleed > 0) pickIt = all.filter(i => def(i.id).med!.bleed).sort((a, b) => def(a.id).med!.heal - def(b.id).med!.heal)[0];
    if (!pickIt && p.fracture) pickIt = all.find(i => def(i.id).med!.fracture) ?? all.find(i => def(i.id).med!.pain);
    if (!pickIt && p.hp < p.maxHp) pickIt = all.filter(i => def(i.id).med!.heal > 0).sort((a, b) => def(b.id).med!.heal - def(a.id).med!.heal)[0];
    if (!pickIt) { this.ui.toast(all.length ? 'Лечение не требуется' : 'Нет медикаментов', 'bad'); return; }
    this.useItem(pickIt);
  }
  quickThrow() {
    for (const g of playerGrids(P)) for (const { p } of walk(g)) if (def(p.item.id).throw) { this.throwItem(p.item); return; }
    this.ui.toast('Нет гранат', 'bad');
  }
  throwItem(it: Item) {
    const p = this.player; const d = def(it.id);
    const g = this.findPlayerItem(it.uid); if (!g) return;
    if (it.n > 1) it.n--; else removeFromGrid(g, it.uid);
    let range = 7 * TS;
    if (this.input2.mouse) { const wp = this.cameras.main.getWorldPoint(this.input2.mouse.x * this.dpr, this.input2.mouse.y * this.dpr); range = Math.min(9 * TS, dist(p.x, p.y, wp.x, wp.y)); }
    const v = range * 1.6;
    const spr = this.add.image(p.x, p.y, d.throw!.kind === 'fire' ? 'fx_fire' : 'fx_grenade').setDepth(25).setScale(d.throw!.kind === 'fire' ? 0.6 : 1);
    this.projs.push({ x: p.x, y: p.y, vx: Math.cos(p.ang) * v, vy: Math.sin(p.ang) * v, t: d.throw!.kind === 'fire' ? 9 : d.throw!.fuse, kind: d.throw!.kind, dmg: d.throw!.dmg, radius: d.throw!.radius * TS, spr, owner: p, z: 0, vz: 260, pops: 3 });
    sfx.swing();
    this.ui.lootTick();
  }
  dropItem(it: Item, from: GridData | null, slot?: GearSlot) {
    const p = this.player;
    if (slot) { if (P.gear[slot]?.uid !== it.uid) return; delete P.gear[slot]; if (slot === p.slot) { p.slot = 'melee'; p.updateGun(); } }
    else if (from) removeFromGrid(from, it.uid);
    // find existing pile nearby
    let pile = this.conts.find(c => c.type === 'pile' && dist(c.x, c.y, p.x, p.y) < 30);
    if (!pile) {
      pile = { id: this.conts.length + 1000, x: p.x, y: p.y, type: 'pile', name: 'Выброшенные вещи', icon: '🧺', grid: newGrid(6, 6), searched: true, hidden: 0, search: 0 };
      pile.spr = this.add.image(p.x, p.y, 'c_pile').setDepth(6);
      this.conts.push(pile);
    }
    if (addToGrid(pile.grid, it) > 0) { pile.grid.h += 4; addToGrid(pile.grid, it); }
  }

  // ---------------- interaction ----------------
  findInteract() {
    const p = this.player;
    let best: RaidScene['interactTarget'] = null, bd = 48;
    for (const c of this.conts) {
      const d = dist(p.x, p.y, c.x, c.y) - (c.type === 'car' ? 24 : 0);
      if (d < bd && this.los(p.x, p.y, c.x, c.y, F_OPAQUE)) {
        bd = d; best = { kind: 'cont', c };
      }
    }
    for (const dr of this.doors) {
      const d = dist(p.x, p.y, (dr.x + 0.5) * TS, (dr.y + 0.5) * TS);
      if (d < bd + 8) { bd = d; best = { kind: 'door', d: dr }; }
    }
    this.interactTarget = best;
    let label: string | null = null;
    if (best?.kind === 'cont') label = `${best.c!.icon} ${best.c!.searched ? 'Открыть' : 'Обыскать'}: ${best.c!.name}`;
    if (best?.kind === 'door') {
      const keyItem = this.findKey(best.d!.key);
      label = keyItem ? `🔓 Открыть (${def(keyItem.id).name})` : `🔒 Заперто — нужен ключ`;
    }
    const ex = this.extracts.find(e => e.kind === 'flare' && !e.flareUsed && dist(p.x, p.y, e.px, e.py) < TS * 1.8);
    if (ex && !best) label = countIn(playerGrids(P), 'flare') > 0 ? '🎆 Запустить сигнальную ракету' : '🎆 Нужна сигнальная ракета';
    this.ui.interact(label);
  }
  findKey(key: string): Item | undefined {
    for (const g of playerGrids(P)) for (const { p } of walk(g)) if (def(p.item.id).keyFor === key) return p.item;
    return undefined;
  }
  interact(): RCont | null {
    const t = this.interactTarget;
    const p = this.player;
    if (!t) {
      const ex = this.extracts.find(e => e.kind === 'flare' && !e.flareUsed && dist(p.x, p.y, e.px, e.py) < TS * 1.8);
      if (ex) {
        if (takeFrom(playerGrids(P), 'flare', 1) > 0) {
          ex.flareUsed = true; ex.ring?.setAlpha(1);
          this.ui.toast('Ракета запущена! Вертолёт будет через 20 секунд — держите площадку.', 'ok');
          this.noise(ex.px, ex.py, 25, p);
          const fl = this.add.image(ex.px, ex.py, 'fx_fire').setDepth(45).setScale(2);
          this.tweens.add({ targets: fl, y: ex.py - 200, alpha: 0, duration: 2500, onComplete: () => fl.destroy() });
        }
      }
      return null;
    }
    if (t.kind === 'door') {
      const k = this.findKey(t.d!.key);
      if (!k) { this.ui.toast('Нужен подходящий ключ', 'bad'); return null; }
      k.uses = (k.uses ?? 5) - 1;
      if (k.uses <= 0) { const g = this.findPlayerItem(k.uid); if (g) removeFromGrid(g, k.uid); this.ui.toast('Ключ сломался', 'info'); }
      // open all doors of this room with the same key that are adjacent
      const open = this.doors.filter(d => d.key === t.d!.key && Math.abs(d.x - t.d!.x) + Math.abs(d.y - t.d!.y) <= 12);
      for (const d of open) this.setTile(d.x, d.y, T.TILEF);
      this.doors = this.doors.filter(d => !open.includes(d));
      sfx.unlock();
      this.ui.toast('Дверь открыта', 'ok');
      return null;
    }
    const c = t.c!;
    this.openCont = c;
    if (!c.searched && c.hidden === 0) { c.hidden = c.grid.items.length; this.searchT = c.search; if (!c.hidden) { c.searched = true; this.markSearched(c); } }
    sfx.open();
    return c;
  }
  setTile(x: number, y: number, t: number) {
    const m = this.map;
    m.tiles[y * m.w + x] = t; m.flags[y * m.w + x] = flagFor(t);
    this.layer.putTileAt(this.tileIndex(x, y), x, y);
  }
  closeCont() { this.openCont = null; }
  updateSearch(dt: number) {
    const c = this.openCont;
    if (!c) return;
    if (dist(this.player.x, this.player.y, c.x, c.y) > 70) { this.openCont = null; this.ui.closeLoot(); return; }
    if (c.hidden > 0) {
      this.searchT -= dt;
      if (this.searchT <= 0) {
        c.hidden--; this.searchT = c.search;
        if (c.hidden <= 0) { c.searched = true; this.markSearched(c); }
        this.ui.lootTick();
      }
    }
  }
  markSearched(c: RCont) {
    this.searched++; this.xp += 6;
    c.spr?.setTint(0x888888);
  }

  // ---------------- zombies ----------------
  updateZombie(z: Zombie, dt: number) {
    const p = this.player;
    const dp = dist(z.x, z.y, p.x, p.y);
    if (dp > TS * 34 && z.state !== 'chase') return; // sleep far away
    z.senseT -= dt; z.atkCd -= dt; z.groanT -= dt; z.spitCd -= dt;
    if (z.senseT <= 0) {
      z.senseT = 0.3;
      // choose target among player & bandits
      let best: Actor | null = null, bd = 1e9;
      for (const t of [p as Actor, ...this.bandits]) {
        if (!t.alive) continue;
        const d = dist(z.x, z.y, t.x, t.y);
        const sight = z.st.sight * TS * (t === p && this.input2.sprint ? 1.1 : 1);
        if (d > sight) continue;
        const ang = Math.abs(ANG(Math.atan2(t.y - z.y, t.x - z.x) - z.ang));
        if (d > TS * 2.5 && ang > 1.3 && z.state !== 'chase') continue;
        if (!this.los(z.x, z.y, t.x, t.y)) continue;
        if (d < bd) { bd = d; best = t; }
      }
      if (best) {
        if (z.state !== 'chase' && best === p) { if (z.type === 'runner') sfx.scream(dp); else sfx.groan(dp, z.type === 'brute' ? 0.6 : 1); }
        z.state = 'chase'; z.target = best; z.lastSeenT = 0; z.tx = best.x; z.ty = best.y;
      } else if (z.state === 'chase') {
        z.lastSeenT += 0.3;
        if (z.lastSeenT > 6) { z.state = 'invest'; }
      }
    }
    if (z.groanT <= 0) { z.groanT = 4 + Math.random() * 9; if (dp < TS * 14) sfx.groan(dp, z.type === 'brute' ? 0.6 : z.type === 'runner' ? 1.3 : 1); }

    let speed = z.st.walk;
    let gx = z.x, gy = z.y;
    if (z.state === 'chase' && z.target) {
      const t = z.target;
      if (!t.alive) { z.state = 'idle'; z.target = null; return; }
      speed = z.st.run;
      const d = dist(z.x, z.y, t.x, t.y);
      // spitter keeps distance & spits
      if (z.type === 'spitter' && d < TS * 7 && d > TS * 2 && this.los(z.x, z.y, t.x, t.y, F_BULLET)) {
        if (z.spitCd <= 0) {
          z.spitCd = 2.6 + Math.random();
          const a = Math.atan2(t.y - z.y, t.x - z.x) + (Math.random() - 0.5) * 0.15;
          const spr = this.add.image(z.x, z.y, 'fx_spit').setDepth(25);
          this.projs.push({ x: z.x, y: z.y, vx: Math.cos(a) * 330, vy: Math.sin(a) * 330, t: 2, kind: 'spit', dmg: 14, radius: 14, spr, owner: z, z: 0, vz: 0 });
          sfx.spit(dp);
        }
        if (d < TS * 4) { gx = z.x - (t.x - z.x); gy = z.y - (t.y - z.y); speed = z.st.walk; }
        else { gx = z.x; gy = z.y; }
      } else if (t === p && !this.los(z.x, z.y, t.x, t.y, F_SOLID)) {
        const n = this.flowNext(z.x, z.y);
        if (n) { gx = n[0]; gy = n[1]; } else { gx = z.tx; gy = z.ty; }
      } else { gx = t.x; gy = t.y; }
      if (z.lastSeenT > 0 && t !== p) { gx = z.tx; gy = z.ty; }
      // attack
      if (d > z.r + t.r + 20 && z.atkCd < 0.35) z.atkCd = 0.35; // wind-up before the first bite
      if (d < z.r + t.r + 8 && z.atkCd <= 0) {
        z.atkCd = z.st.cd;
        this.zombieHit(z, t);
      }
    } else if (z.state === 'invest') {
      speed = z.st.walk * 1.6;
      gx = z.tx; gy = z.ty;
      if (dist(z.x, z.y, z.tx, z.ty) < 20) { z.state = 'wander'; z.wanderT = 3; }
    } else {
      z.wanderT -= dt;
      if (z.wanderT <= 0) {
        z.wanderT = 3 + Math.random() * 6;
        if (Math.random() < 0.6) { z.state = 'wander'; const a = Math.random() * 6.28, r = TS * (1 + Math.random() * 4); z.tx = z.x + Math.cos(a) * r; z.ty = z.y + Math.sin(a) * r; }
        else z.state = 'idle';
      }
      if (z.state === 'wander') { gx = z.tx; gy = z.ty; if (dist(z.x, z.y, z.tx, z.ty) < 10) z.state = 'idle'; }
    }
    const dx = gx - z.x, dy = gy - z.y, dl = Math.hypot(dx, dy);
    if (dl > 3) {
      const ta = Math.atan2(dy, dx);
      z.ang = ANG(z.ang + ANG(ta - z.ang) * Math.min(1, dt * 8));
      const mv = Math.min(dl, speed * dt);
      this.moveActor(z, Math.cos(ta) * mv, Math.sin(ta) * mv);
      // stuck detection
      z.stuckT += dt;
      if (z.stuckT > 1) {
        if (dist(z.x, z.y, z.lx, z.ly) < 6 && z.state !== 'chase') { z.state = 'idle'; z.wanderT = 0.5; }
        z.stuckT = 0; z.lx = z.x; z.ly = z.y;
      }
    }
  }
  zombieHit(z: Zombie, t: Actor) {
    const dmg = z.st.dmg * (0.85 + Math.random() * 0.3);
    if (t === this.player) {
      const p = this.player;
      const ar = P.gear.armor;
      let red = 0;
      if (ar && (ar.dur ?? 0) > 0) { const cls = def(ar.id).armor!.cls; red = Math.min(0.6, cls * 0.12); ar.dur = Math.max(0, (ar.dur ?? 0) - dmg * 0.25); }
      this.hurtPlayer(dmg * (1 - red), z, z.type === 'brute' ? 'Громила' : 'Укус зомби');
      if (Math.random() < 0.15 - red * 0.2) { p.bleed = Math.min(3, p.bleed + 1); this.ui.toast('🩸 Кровотечение!', 'bad'); }
      if (z.type === 'brute' && Math.random() < 0.35 && !p.fracture) { p.fracture = true; this.ui.toast('🦴 Перелом!', 'bad'); }
      if (z.type === 'brute') this.moveActor(p, Math.cos(z.ang) * 26, Math.sin(z.ang) * 26);
    } else this.damage(t, dmg, 0, z, 'melee');
    sfx.hit(dist(z.x, z.y, this.player.x, this.player.y));
  }

  // ---------------- bandits ----------------
  updateBandit(b: Bandit, dt: number) {
    const p = this.player;
    const dp = dist(b.x, b.y, p.x, p.y);
    if (dp > TS * 36 && b.state === 'patrol') return;
    b.senseT -= dt; b.fireCd -= dt; b.react -= dt; b.strafeT -= dt; b.moveT -= dt; b.barkT -= dt;
    if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) b.weapon.mag = b.w.mag; }
    if (b.senseT <= 0) {
      b.senseT = 0.2;
      let best: Actor | null = null, bd = 1e9;
      const sight = TS * (b.boss ? 13 : 11.5);
      for (const t of [p as Actor, ...this.zombies]) {
        if (!t.alive) continue;
        const d = dist(b.x, b.y, t.x, t.y);
        const range = t === p ? sight : sight * 0.75;
        if (d > range) continue;
        const ang = Math.abs(ANG(Math.atan2(t.y - b.y, t.x - b.x) - b.ang));
        if (d > TS * 3 && ang > (b.state === 'combat' ? 2.2 : 1.05)) continue;
        if (!this.los(b.x, b.y, t.x, t.y)) continue;
        const score = d * (t === p ? 0.7 : 1);
        if (score < bd) { bd = score; best = t; }
      }
      if (best) {
        if (b.state !== 'combat' || b.target !== best) { b.react = (b.boss ? 0.35 : 0.55) + Math.random() * 0.4; }
        if (best === p && b.state !== 'combat' && b.barkT <= 0) { b.barkT = 8; this.ui.toast(b.boss ? '«Мясник»: «Свежее мясо!»' : 'Мародёр: «Вон он!»', 'bad'); }
        b.state = 'combat'; b.target = best; b.lastSeenT = 0; b.lsx = best.x; b.lsy = best.y;
      } else if (b.state === 'combat') {
        b.lastSeenT += 0.2;
        if (b.lastSeenT > 7) { b.state = 'alert'; b.tx = b.lsx; b.ty = b.lsy; }
      }
    }
    let gx = b.x, gy = b.y, speed = 70;
    if (b.state === 'combat' && b.target) {
      const t = b.target;
      if (!t.alive) { b.state = 'alert'; b.target = null; return; }
      const d = dist(b.x, b.y, t.x, t.y);
      const vis = b.lastSeenT === 0;
      if (vis) {
        b.ang = ANG(b.ang + ANG(Math.atan2(t.y - b.y, t.x - b.x) - b.ang) * Math.min(1, dt * 10));
        // fire
        if (b.react <= 0 && b.reloadT <= 0 && b.fireCd <= 0 && d < b.w.range * TS * 1.1) {
          if ((b.weapon.mag ?? 0) <= 0) { b.reloadT = b.w.reload * 1.2; }
          else {
            const am = def(b.ammoId).ammo!;
            b.weapon.mag!--;
            const inacc = b.boss ? 3 : 6;
            this.fireWeapon(b, b.w, am.dmg, am.pen, b.ang, inacc);
            b.burst++;
            const maxBurst = b.w.auto ? 3 + Math.floor(Math.random() * 4) : 1;
            if (b.burst >= maxBurst) { b.burst = 0; b.fireCd = (b.w.auto ? 0.5 : 0.35) + Math.random() * 0.6 + 60 / b.w.rpm; }
            else b.fireCd = 60 / b.w.rpm;
          }
        }
        // movement: keep preferred distance, strafe
        const pref = b.w.kind === 'shotgun' || b.w.kind === 'smg' ? TS * 4 : TS * 7;
        if (b.strafeT <= 0) { b.strafeT = 0.8 + Math.random() * 1.2; b.strafeDir = Math.random() < 0.5 ? -1 : 1; }
        const a = Math.atan2(t.y - b.y, t.x - b.x);
        let mx = Math.cos(a + Math.PI / 2) * b.strafeDir * 0.7, my = Math.sin(a + Math.PI / 2) * b.strafeDir * 0.7;
        if (d > pref + TS) { mx += Math.cos(a); my += Math.sin(a); }
        else if (d < pref - TS * 1.5) { mx -= Math.cos(a); my -= Math.sin(a); }
        gx = b.x + mx * 40; gy = b.y + my * 40; speed = 80;
      } else {
        // chase to last seen
        if (t === p && !this.los(b.x, b.y, p.x, p.y, F_SOLID) && dp < TS * 30) { const n = this.flowNext(b.x, b.y); if (n) { gx = n[0]; gy = n[1]; } }
        else { gx = b.lsx; gy = b.lsy; }
        speed = 95;
        if ((b.weapon.mag ?? 0) < b.w.mag * 0.4 && b.reloadT <= 0) b.reloadT = b.w.reload;
      }
    } else if (b.state === 'alert') {
      gx = b.tx; gy = b.ty; speed = 85;
      if (dist(b.x, b.y, b.tx, b.ty) < 20) { b.state = 'patrol'; b.moveT = 2; }
    } else {
      if (b.moveT <= 0) {
        b.moveT = 3 + Math.random() * 5;
        const a = Math.random() * 6.28, r = TS * (1 + Math.random() * 5);
        b.tx = b.home.x + Math.cos(a) * r; b.ty = b.home.y + Math.sin(a) * r;
      }
      gx = b.tx; gy = b.ty; speed = 45;
    }
    const dx = gx - b.x, dy = gy - b.y, dl = Math.hypot(dx, dy);
    if (dl > 3) {
      const ta = Math.atan2(dy, dx);
      if (b.state !== 'combat' || b.lastSeenT > 0) b.ang = ANG(b.ang + ANG(ta - b.ang) * Math.min(1, dt * 6));
      const mv = Math.min(dl, speed * dt);
      this.moveActor(b, Math.cos(ta) * mv, Math.sin(ta) * mv);
      b.stuckT += dt;
      if (b.stuckT > 1.2) { if (dist(b.x, b.y, b.lx, b.ly) < 5) { b.moveT = 0; b.strafeDir *= -1; if (b.state === 'alert') b.state = 'patrol'; } b.stuckT = 0; b.lx = b.x; b.ly = b.y; }
    }
  }

  // ---------------- movement & physics ----------------
  moveActor(a: Actor, dx: number, dy: number) {
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 8) || 1;
    for (let i = 0; i < steps; i++) {
      a.x += dx / steps; this.resolve(a);
      a.y += dy / steps; this.resolve(a);
    }
  }
  resolve(a: Actor) {
    const r = a.r;
    const x0 = Math.floor((a.x - r) / TS), x1 = Math.floor((a.x + r) / TS);
    const y0 = Math.floor((a.y - r) / TS), y1 = Math.floor((a.y + r) / TS);
    const W = this.map.w, H = this.map.h;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const solid = tx < 0 || ty < 0 || tx >= W || ty >= H || (this.map.flags[ty * W + tx] & F_SOLID);
      if (!solid) continue;
      const cx = Math.max(tx * TS, Math.min(a.x, tx * TS + TS));
      const cy = Math.max(ty * TS, Math.min(a.y, ty * TS + TS));
      const ddx = a.x - cx, ddy = a.y - cy;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < r * r) {
        const d = Math.sqrt(d2) || 0.01;
        if (d2 === 0) { a.y -= r; continue; }
        a.x += (ddx / d) * (r - d); a.y += (ddy / d) * (r - d);
      }
    }
  }
  separate() {
    const list: Actor[] = [this.player];
    const p = this.player;
    for (const z of this.zombies) if (z.alive && Math.abs(z.x - p.x) < TS * 30 && Math.abs(z.y - p.y) < TS * 30) list.push(z);
    for (const b of this.bandits) if (b.alive && Math.abs(b.x - p.x) < TS * 30) list.push(b);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
      if (Math.abs(dx) > rr || Math.abs(dy) > rr) continue;
      const d = Math.hypot(dx, dy);
      if (d >= rr || d === 0) continue;
      const push = (rr - d) / 2, nx = dx / d, ny = dy / d;
      const wa = a === p ? 0.3 : 1, wb = b === p ? 0.3 : 1;
      a.x -= nx * push * wa; a.y -= ny * push * wa; b.x += nx * push * wb; b.y += ny * push * wb;
      this.resolve(a); this.resolve(b);
    }
  }

  computeFlow() {
    const m = this.map, W = m.w, H = m.h, f = this.flow, q = this.flowQ;
    f.fill(-1);
    const px = Math.floor(this.player.x / TS), py = Math.floor(this.player.y / TS);
    if (px < 0 || py < 0 || px >= W || py >= H) return;
    let head = 0, tail = 0;
    f[py * W + px] = 0; q[tail++] = py * W + px;
    while (head < tail) {
      const c = q[head++]; const d = f[c];
      if (d > 48) continue;
      const cx = c % W, cy = (c / W) | 0;
      if (cx > 0) { const n = c - 1; if (f[n] < 0 && !(m.flags[n] & F_SOLID)) { f[n] = d + 1; q[tail++] = n; } }
      if (cx < W - 1) { const n = c + 1; if (f[n] < 0 && !(m.flags[n] & F_SOLID)) { f[n] = d + 1; q[tail++] = n; } }
      if (cy > 0) { const n = c - W; if (f[n] < 0 && !(m.flags[n] & F_SOLID)) { f[n] = d + 1; q[tail++] = n; } }
      if (cy < H - 1) { const n = c + W; if (f[n] < 0 && !(m.flags[n] & F_SOLID)) { f[n] = d + 1; q[tail++] = n; } }
    }
  }
  flowNext(x: number, y: number): [number, number] | null {
    const m = this.map, W = m.w, f = this.flow;
    const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
    const cur = f[ty * W + tx];
    let best = cur < 0 ? 9999 : cur, bx = -1, by = -1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = tx + dx, ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= m.h) continue;
      const v = f[ny * W + nx];
      if (v < 0) continue;
      if (dx && dy && ((m.flags[ty * W + nx] & F_SOLID) || (m.flags[ny * W + tx] & F_SOLID))) continue;
      if (v < best) { best = v; bx = nx; by = ny; }
    }
    if (bx < 0) return null;
    return [(bx + 0.5) * TS, (by + 0.5) * TS];
  }

  noise(x: number, y: number, radiusTiles: number, src: Actor) {
    const r = radiusTiles * TS;
    for (const z of this.zombies) {
      if (!z.alive || z === src || z.state === 'chase') continue;
      if (dist(z.x, z.y, x, y) < r) { z.state = 'invest'; z.tx = x + (Math.random() - 0.5) * TS * 2; z.ty = y + (Math.random() - 0.5) * TS * 2; }
    }
    if (src.faction === 'b') return;
    for (const b of this.bandits) {
      if (!b.alive || b.state === 'combat') continue;
      if (dist(b.x, b.y, x, y) < r * 0.9) { b.state = 'alert'; b.tx = x; b.ty = y; }
    }
  }

  // ---------------- bullets & damage ----------------
  updateBullets(dt: number) {
    const g = this.tracerG; g.clear();
    const list = this.bullets;
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      const step = Math.min(b.left, b.speed * dt);
      const ang = Math.atan2(b.dy, b.dx);
      const wallD = this.castRay(b.x, b.y, ang, step, F_BULLET);
      // actor hit
      let hitA: Actor | null = null, hitT = wallD;
      const cands: Actor[] = b.owner.faction === 'p' ? [...this.zombies, ...this.bandits] : b.owner.faction === 'b' ? [this.player, ...this.zombies] : [this.player];
      for (const a of cands) {
        if (!a.alive || a === b.owner) continue;
        const fx = a.x - b.x, fy = a.y - b.y;
        const t = fx * b.dx + fy * b.dy;
        if (t < 0 || t > hitT) continue;
        const px = b.x + b.dx * t - a.x, py = b.y + b.dy * t - a.y;
        if (px * px + py * py <= (a.r + 2) * (a.r + 2)) { hitT = t; hitA = a; }
      }
      const nx = b.x + b.dx * hitT, ny = b.y + b.dy * hitT;
      // tracer
      g.lineStyle(2, b.owner.faction === 'p' ? 0xffe8a0 : 0xffa070, 0.75);
      g.beginPath(); g.moveTo(b.life === 0 ? b.px : b.x, b.life === 0 ? b.py : b.y); g.lineTo(nx, ny); g.strokePath();
      b.life++;
      if (hitA) {
        this.damage(hitA, b.dmg, b.pen, b.owner, 'bullet', b.dx, b.dy);
        list.splice(i, 1); continue;
      }
      if (wallD < step) {
        this.spark(nx - b.dx * 2, ny - b.dy * 2);
        list.splice(i, 1); continue;
      }
      b.x = nx; b.y = ny; b.left -= step;
      if (b.left <= 0) list.splice(i, 1);
    }
  }
  spark(x: number, y: number) {
    for (let i = 0; i < 3; i++) {
      const s = this.add.image(x, y, 'fx_spark').setDepth(32);
      const a = Math.random() * 6.28;
      this.tweens.add({ targets: s, x: x + Math.cos(a) * 14, y: y + Math.sin(a) * 14, alpha: 0, duration: 180, onComplete: () => s.destroy() });
    }
  }
  blood(x: number, y: number, big = false) {
    const img = this.add.image(x + (Math.random() - 0.5) * 10, y + (Math.random() - 0.5) * 10, 'blood' + Math.floor(Math.random() * 4)).setDepth(4).setRotation(Math.random() * 6.28).setScale(big ? 1.1 : 0.5 + Math.random() * 0.4);
    this.decals.push(img);
    if (this.decals.length > 160) this.decals.shift()!.destroy();
  }
  showDmg(x: number, y: number, n: number, col = '#ffe066') {
    if (!P.settings.damageNumbers) return;
    const t = this.add.text(x, y - 14, String(Math.round(n)), { fontFamily: 'system-ui', fontSize: '13px', fontStyle: 'bold', color: col, stroke: '#000', strokeThickness: 3, resolution: 2 }).setOrigin(0.5).setDepth(60);
    this.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 650, onComplete: () => t.destroy() });
  }

  /** Armor model: returns damage multiplier and mutates durability. */
  armorCalc(armor: Item | undefined, dmg: number, pen: number): number {
    if (!armor || (armor.dur ?? 0) <= 0) return 1;
    const cls = def(armor.id).armor!.cls;
    const diff = cls - pen;
    const blockChance = diff >= 2 ? 0.95 : diff === 1 ? 0.65 : diff === 0 ? 0.35 : diff === -1 ? 0.12 : 0;
    const blocked = Math.random() < blockChance;
    armor.dur = Math.max(0, (armor.dur ?? 0) - dmg * (blocked ? 0.35 : 0.15));
    return blocked ? 0.18 : 0.85;
  }

  damage(a: Actor, dmg: number, pen: number, src: Actor | null, kind: 'bullet' | 'melee' | 'blast' | 'fire' | 'acid', dx = 0, dy = 0) {
    if (!a.alive) return;
    if (a === this.player) {
      const p = this.player;
      let mul = 1;
      if (kind === 'bullet') {
        const head = Math.random() < 0.15;
        mul = this.armorCalc(head ? P.gear.helmet : P.gear.armor, dmg, pen) * (head ? 1.4 : 1);
        if (mul > 0.5 && dmg * mul > 12 && Math.random() < 0.22) { p.bleed = Math.min(3, p.bleed + 1); this.ui.toast('🩸 Кровотечение!', 'bad'); }
      }
      if (kind === 'blast' && Math.random() < 0.4 && !p.fracture) { p.fracture = true; this.ui.toast('🦴 Перелом!', 'bad'); }
      this.hurtPlayer(dmg * mul, src, src instanceof Bandit ? (src.boss ? 'Мясник' : 'Мародёр') : kind === 'blast' ? 'Взрыв' : kind === 'fire' ? 'Огонь' : kind === 'acid' ? 'Кислота' : 'Ранение');
      this.blood(p.x, p.y);
      return;
    }
    let mul = 1;
    if (a instanceof Bandit && kind === 'bullet') {
      const head = Math.random() < 0.15;
      mul = this.armorCalc(head ? a.helmet : a.armor, dmg, pen) * (head ? 1.4 : 1);
      if (src === this.player && a.state !== 'combat') { a.state = 'combat'; a.target = src; a.react = 0.3; a.lastSeenT = 0; a.lsx = src.x; a.lsy = src.y; }
    }
    if (a instanceof Zombie) {
      if (src && src !== a && a.state !== 'chase' && (src.faction !== 'z')) { a.state = 'chase'; a.target = src; a.lastSeenT = 0; }
      if (kind === 'bullet' && Math.random() < 0.12) mul *= 1.8; // headshot
    }
    const d = dmg * mul;
    a.hp -= d; a.hitFlash = 0.08;
    if (src === this.player) this.showDmg(a.x, a.y, d, mul > 1.5 ? '#ff6b6b' : mul < 0.5 ? '#9ab' : '#ffe066');
    if (kind === 'bullet' || kind === 'melee') { this.blood(a.x + dx * 10, a.y + dy * 10); if (dx || dy) this.moveActor(a, dx * 3, dy * 3); }
    if (a.hp <= 0) a.die(src);
  }
  hurtPlayer(n: number, src: Actor | null, cause: string, silent = false) {
    const p = this.player;
    if (!p.alive || n <= 0) return;
    p.hp -= n;
    p.hitFlash = silent ? p.hitFlash : 0.12;
    if (!silent) { sfx.hurt(); this.ui.hurt(n); this.cameras.main.shake(90, 0.004); if (this.openCont) { this.openCont = null; this.ui.closeLoot(); } }
    if (p.hp <= 0) { this.deathCause = cause; p.die(src); }
  }
  deathCause = '';

  onKill(a: Zombie | Bandit, src: Actor | null) {
    const x = a.x, y = a.y;
    // corpse
    const corpse = this.add.image(x, y, a.body.texture.key).setDepth(3).setRotation(a.ang + (Math.random() - 0.5)).setTint(0x777777).setAlpha(0.9);
    if (a instanceof Bandit && a.boss) corpse.setScale(1.15);
    this.blood(x, y, true);
    a.spr.destroy();
    const byPlayer = src === this.player;
    if (a instanceof Zombie) {
      if (byPlayer) { this.kills[a.type] = (this.kills[a.type] ?? 0) + 1; this.xp += a.st.xp; }
      if (Math.random() < 0.28) {
        const ct: ContainerType = { id: 'zbody', name: 'Тело зомби', icon: '🧟', w: 3, h: 3, count: [1, 2], search: 0.5, cats: { barter: 3, money: 2, food: 1, med: 1, ammo: 0.5, valuable: 0.4, key: 0.05 } };
        const g = newGrid(3, 3);
        for (const l of rollLoot(ct, this.loc.tier)) { const it = makeItem(l.id, l.n); it.fir = true; addToGrid(g, it); }
        this.conts.push({ id: this.conts.length + 5000, x, y, type: 'zbody', name: 'Тело зомби', icon: '🧟', grid: g, searched: false, hidden: 0, search: 0.5 });
      }
    } else {
      if (byPlayer) { const k = a.boss ? 'boss' : 'bandit'; this.kills[k] = (this.kills[k] ?? 0) + 1; this.xp += a.boss ? 800 : 120; }
      const g = newGrid(6, 6);
      const w = a.weapon; w.fir = true; w.mag = Math.max(0, Math.floor((w.mag ?? 0) * Math.random()));
      addToGrid(g, w);
      addToGrid(g, Object.assign(makeItem(a.ammoId, 10 + Math.floor(Math.random() * 30)), { fir: true }));
      if (a.armor) { a.armor.fir = true; addToGrid(g, a.armor); }
      if (a.helmet) { a.helmet.fir = true; addToGrid(g, a.helmet); }
      const extra = rollLoot({ id: 'b', name: '', icon: '', w: 1, h: 1, count: [1, 3], search: 0, cats: { med: 2, food: 1, barter: 2, money: 2, valuable: 1, throw: 0.6, key: 0.15 } }, this.loc.tier + (a.boss ? 2 : 0));
      for (const l of extra) addToGrid(g, Object.assign(makeItem(l.id, l.n), { fir: true }));
      if (a.boss) { addToGrid(g, Object.assign(makeItem('v_goldbar'), { fir: true })); addToGrid(g, Object.assign(makeItem('key_lab'), { fir: true })); addToGrid(g, Object.assign(makeItem('coupons', 15000), { fir: true })); }
      this.conts.push({ id: this.conts.length + 5000, x, y, type: 'body', name: a.boss ? 'Тело Мясника' : 'Тело мародёра', icon: '💀', grid: g, searched: false, hidden: 0, search: 0.7 });
    }
    if (byPlayer) this.questKill(a);
  }
  questKill(a: Zombie | Bandit) {
    // collected and applied at the end of the raid
    const k = a instanceof Zombie ? a.type : a.boss ? 'boss' : 'bandit';
    this.killLog.push(k);
  }
  killLog: string[] = [];

  // ---------------- projectiles / fire ----------------
  updateProjs(dt: number) {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i];
      if (pr.kind === 'spit') {
        const nx = pr.x + pr.vx * dt, ny = pr.y + pr.vy * dt;
        pr.t -= dt;
        if ((this.flagAt(nx, ny) & F_BULLET) || pr.t <= 0) { this.acidSplash(pr.x, pr.y); pr.spr.destroy(); this.projs.splice(i, 1); continue; }
        pr.x = nx; pr.y = ny; pr.spr.setPosition(nx, ny);
        const p = this.player;
        if (p.alive && dist(nx, ny, p.x, p.y) < p.r + 6) { this.damage(p, pr.dmg, 0, pr.owner, 'acid'); this.acidSplash(nx, ny); pr.spr.destroy(); this.projs.splice(i, 1); }
        continue;
      }
      // thrown items: move with friction, bounce off walls
      pr.vz -= 700 * dt; pr.z = Math.max(0, pr.z + pr.vz * dt);
      const fr = pr.z > 0 ? 0.995 : 0.9;
      pr.vx *= fr; pr.vy *= fr;
      let nx = pr.x + pr.vx * dt, ny = pr.y + pr.vy * dt;
      if (this.flagAt(nx, pr.y) & F_SOLID) { pr.vx *= -0.4; nx = pr.x; }
      if (this.flagAt(pr.x, ny) & F_SOLID) { pr.vy *= -0.4; ny = pr.y; }
      pr.x = nx; pr.y = ny;
      pr.spr.setPosition(nx, ny - pr.z * 0.3).setScale((pr.kind === 'fire' ? 0.6 : 1) * (1 + pr.z / 300));
      if (pr.kind === 'fire') {
        if (pr.z <= 0 && pr.vz < 0) { this.ignite(pr.x, pr.y, pr.radius, pr.dmg); pr.spr.destroy(); this.projs.splice(i, 1); }
        continue;
      }
      pr.t -= dt;
      if (pr.t <= 0) {
        if (pr.kind === 'frag') { this.explode(pr.x, pr.y, pr.radius, pr.dmg, pr.owner); pr.spr.destroy(); this.projs.splice(i, 1); }
        else if (pr.kind === 'noise') {
          sfx.pop(dist(pr.x, pr.y, this.player.x, this.player.y));
          this.noise(pr.x, pr.y, 16, pr.owner);
          const fl = this.add.image(pr.x, pr.y, 'fx_flash').setDepth(31);
          this.tweens.add({ targets: fl, alpha: 0, duration: 200, onComplete: () => fl.destroy() });
          pr.pops = (pr.pops ?? 1) - 1; pr.t = 0.7;
          if (pr.pops <= 0) { pr.spr.destroy(); this.projs.splice(i, 1); }
        }
      }
    }
  }
  acidSplash(x: number, y: number) {
    const a = this.add.image(x, y, 'acidpool').setDepth(4).setScale(0.6);
    this.tweens.add({ targets: a, alpha: 0, duration: 3000, onComplete: () => a.destroy() });
  }
  explode(x: number, y: number, r: number, dmg: number, owner: Actor) {
    sfx.boom(dist(x, y, this.player.x, this.player.y));
    this.cameras.main.shake(300, 0.012 * Math.max(0.2, 1 - dist(x, y, this.player.x, this.player.y) / (TS * 20)));
    const fl = this.add.image(x, y, 'fx_flash').setDepth(45).setScale(r / 10);
    this.tweens.add({ targets: fl, alpha: 0, scale: r / 6, duration: 350, onComplete: () => fl.destroy() });
    for (let i = 0; i < 8; i++) {
      const s = this.add.image(x, y, 'fx_smoke').setDepth(44).setScale(1.5);
      const a = Math.random() * 6.28;
      this.tweens.add({ targets: s, x: x + Math.cos(a) * r * 0.7, y: y + Math.sin(a) * r * 0.7, alpha: 0, scale: 3, duration: 900 + Math.random() * 600, onComplete: () => s.destroy() });
    }
    for (const a of [this.player as Actor, ...this.zombies, ...this.bandits]) {
      if (!a.alive) continue;
      const d = dist(x, y, a.x, a.y);
      if (d > r || !this.los(x, y, a.x, a.y, F_BULLET)) continue;
      this.damage(a, dmg * (1 - d / r * 0.7), 2, owner, 'blast');
    }
    this.noise(x, y, 25, owner);
  }
  ignite(x: number, y: number, r: number, dmg: number) {
    sfx.boom(dist(x, y, this.player.x, this.player.y) + 400);
    const parts: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * 6.28, rr = Math.random() * r * 0.8;
      parts.push(this.add.image(x + Math.cos(a) * rr, y + Math.sin(a) * rr, 'fx_fire').setDepth(26).setScale(1 + Math.random()));
    }
    this.fires.push({ x, y, r, t: 6, dmg, parts });
    this.noise(x, y, 10, this.player);
  }
  updateFires(dt: number) {
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t -= dt;
      for (const p of f.parts) { p.setAlpha(0.6 + Math.random() * 0.4).setScale(0.8 + Math.random() * 0.8); }
      for (const a of [this.player as Actor, ...this.zombies, ...this.bandits]) {
        if (a.alive && dist(f.x, f.y, a.x, a.y) < f.r) this.damage(a, f.dmg * dt, 0, this.player, 'fire');
      }
      if (f.t <= 0) { f.parts.forEach(p => p.destroy()); this.fires.splice(i, 1); }
    }
  }

  // ---------------- vision ----------------
  updateVision() {
    const p = this.player, cam = this.cameras.main;
    const far = TS * 12.5, near = TS * 3.2, cone = 0.95;
    const px = p.x, py = p.y;
    const g = this.visG; g.clear(); g.fillStyle(0xffffff, 1); g.beginPath();
    for (let i = 0; i < NR; i++) {
      const a = (i / NR) * Math.PI * 2;
      const da = Math.abs(ANG(a - p.ang));
      const R = da < cone ? far : da < cone + 0.25 ? near + (far - near) * (1 - (da - cone) / 0.25) : near;
      const d = this.castRay(px, py, a, R, F_OPAQUE) + 6;
      this.rays[i] = d;
      const x = px + Math.cos(a) * d, y = py + Math.sin(a) * d;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath(); g.fillPath();
    const v = cam.worldView;
    this.dark.clear(); this.dark.fillStyle(0x04060a, this.loc.dark); this.dark.fillRect(v.x - 64, v.y - 64, v.width + 128, v.height + 128);
    // hide enemies outside vision
    for (const a of [...this.zombies, ...this.bandits]) {
      if (!a.alive) continue;
      const d = dist(px, py, a.x, a.y);
      let ang = Math.atan2(a.y - py, a.x - px); if (ang < 0) ang += Math.PI * 2;
      const ri = Math.floor((ang / (Math.PI * 2)) * NR) % NR;
      a.spr.setVisible(d < this.rays[ri] + a.r * 0.5 || d < TS * 1.2);
    }
  }

  // ---------------- extraction ----------------
  updateExtract(dt: number) {
    const p = this.player;
    let inZone: Extract | null = null;
    for (const e of this.extracts) {
      if (e.kind === 'closed') continue;
      if (e.kind === 'flare' && !e.flareUsed) continue;
      if (dist(p.x, p.y, e.px, e.py) < TS * 1.8) inZone = e;
    }
    if (inZone !== this.extractAt) { this.extracting = 0; this.extractAt = inZone; }
    if (inZone) {
      this.extracting += dt;
      const need = inZone.kind === 'flare' ? 20 : 7;
      if (this.extracting >= need) this.endRaid('survived', undefined, inZone.name);
    }
    for (const e of this.extracts) if (e.ring) e.ring.rotation += dt * 0.4;
  }

  pushHud() {
    const p = this.player;
    const it = p.weaponItem(); const w = p.wstats();
    let ammoStr = '';
    if (w && it) { let reserve = 0; for (const g of playerGrids(P)) for (const { p: pl } of walk(g)) { const a = def(pl.item.id).ammo; if (a && a.caliber === w.caliber) reserve += pl.item.n; } ammoStr = `${it.mag ?? 0}/${reserve}`; }
    const buffs: string[] = [];
    if (p.pain > 0) buffs.push(`💊 ${Math.ceil(p.pain)}с`);
    if (p.rush > 0) buffs.push(`⚡ ${Math.ceil(p.rush)}с`);
    if (p.regen > 0) buffs.push(`❤️‍🩹 ${Math.ceil(p.regen)}с`);
    this.ui.hud({
      hp: p.hp, maxHp: p.maxHp, energy: p.energy, water: p.water, stamina: p.stamina, bleed: p.bleed, fracture: p.fracture, pain: p.pain > 0,
      weapon: it ? def(it.id).name : P.gear.melee ? def(P.gear.melee.id).name : 'Кулаки', ammo: ammoStr,
      reload: p.reloadT > 0 ? 1 - p.reloadT / p.reloadTotal : 0, action: p.actionT > 0 ? 1 - p.actionT / p.actionTotal : 0, actionName: p.actionName,
      time: this.timeLeft, slot: p.slot,
      extracts: this.extracts.map(e => ({ name: e.name, dist: dist(p.x, p.y, e.px, e.py) / TS, ang: Math.atan2(e.py - p.y, e.px - p.x), kind: e.kind === 'flare' && e.flareUsed ? 'normal' : e.kind })),
      extracting: this.extractAt ? this.extracting / (this.extractAt.kind === 'flare' ? 20 : 7) : 0, extractName: this.extractAt?.name ?? '',
      weight: inventoryWeight(P), buffs,
    });
  }

  playerDied(_src: Actor | null) {
    sfx.death();
    this.player.spr.setAlpha(0.5);
    this.endRaid('dead', this.deathCause);
  }

  endRaid(status: RaidResult['status'], cause?: string, extractName?: string) {
    if (this.ended) return;
    this.ended = true;
    if (status === 'survived') { sfx.extract(); this.xp += 250 * (this.loc.tier + 1) + Math.floor(this.elapsed / 6); }
    // mark found-in-raid items
    let lootValue = 0;
    const markAll = (it: Item) => { if (!this.startUids.has(it.uid)) { it.fir = true; lootValue += def(it.id).price * it.n; } };
    for (const it of Object.values(P.gear)) if (it) { markAll(it); if (it.grid) for (const { p } of walk(it.grid)) markAll(p.item); }
    for (const { p } of walk(P.pockets)) markAll(p.item);
    const res: RaidResult = { status, loc: this.loc.id, cause, extractName, kills: { ...this.kills }, xp: this.xp, time: this.elapsed, searched: this.searched, lootValue };
    (res as any).killLog = this.killLog;
    this.time.delayedCall(status === 'dead' ? 1600 : 600, () => this.ui.end(res));
  }

  // helpers for UI
  findSpotInPlayer(it: Item) { for (const g of playerGrids(P)) { const s = findSpot(g, it); if (s) return g; } return null; }
}
