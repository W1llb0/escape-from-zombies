import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TS, T, F_SOLID, type MapData } from './mapgen';
import type { LocationDef } from '../data/world';
import { prop, makeChar, attachWeapon, isShared, type CharInst, type CharId, type Fit } from '../gfx/assets';
import { FOW, VisMask, patchMaterial } from '../gfx/fow';
import { GROUND, WALLTEX, softDot, smokeTex, flashTex, bloodTex, ringTex, beamTex, markTex, heliTex, scorchTex, lineTex } from '../gfx/tex';
import { Particles } from '../gfx/particles';
import { QUALITY } from '../gfx/renderer';

export const WALL_H = 2.2;
const W = (px: number) => px / TS; // sim px -> world units (1 tile = 1 unit)

function hash(x: number, y: number, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const mtx = (x: number, z: number, ry = 0, s = 1, y = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s));
const CHUNK = 14;
const lambert = (o: THREE.MeshLambertMaterialParameters, cut = true) => { const m = new THREE.MeshLambertMaterial(o); patchMaterial(m, { cut }); return m; };

// ---------------- instanced static models ----------------
interface BatchEntry { make: () => THREE.Object3D; mats: THREE.Matrix4[]; cols: (THREE.Color | null)[]; meshes: { im: THREE.InstancedMesh; rel: THREE.Matrix4 }[]; shadow: boolean }
class Batch {
  map = new Map<string, BatchEntry>();
  add(key: string, make: () => THREE.Object3D, m: THREE.Matrix4, col: THREE.Color | null = null, shadow = true) {
    key += '@' + Math.floor(m.elements[12] / CHUNK) + ',' + Math.floor(m.elements[14] / CHUNK);
    let e = this.map.get(key);
    if (!e) { e = { make, mats: [], cols: [], meshes: [], shadow }; this.map.set(key, e); }
    e.mats.push(m); e.cols.push(col);
    return { key, i: e.mats.length - 1 };
  }
  tpls = new Map<THREE.Object3D | string, THREE.Object3D>();
  build(parent: THREE.Object3D) {
    const tplCache = new Map<string, THREE.Object3D>();
    for (const [key, e] of this.map) {
      const base = key.split('@')[0];
      let tpl = tplCache.get(base);
      if (!tpl) { tpl = e.make(); tpl.updateMatrixWorld(true); tplCache.set(base, tpl); }
      tpl.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, e.mats.length);
        const rel = mesh.matrixWorld.clone();
        const tmp = new THREE.Matrix4();
        e.mats.forEach((m, i) => { im.setMatrixAt(i, tmp.multiplyMatrices(m, rel)); const c = e.cols[i]; if (c) im.setColorAt(i, c); });
        if (e.cols.some(c => c) && im.instanceColor) for (let i = 0; i < e.mats.length; i++) if (!e.cols[i]) im.setColorAt(i, new THREE.Color(1, 1, 1));
        im.castShadow = e.shadow; im.receiveShadow = true;
        im.computeBoundingSphere();
        parent.add(im);
        e.meshes.push({ im, rel });
      });
    }
  }
  hide(h: { key: string; i: number }) {
    const e = this.map.get(h.key); if (!e) return;
    const z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const { im } of e.meshes) { im.setMatrixAt(h.i, z); im.instanceMatrix.needsUpdate = true; }
  }
}

// ---------------- actor visuals ----------------
export type ActorKind = 'player' | 'zombie' | 'bandit';
export class ActorView {
  inst: CharInst;
  hitT = 0; dead = false; shown = true; atkT = 0; lastX = 0; lastZ = 0; speed = 0;
  gun: string | null = null;
  constructor(public w: World3D, public kind: ActorKind, char: CharId, height: number, tint?: number) {
    this.inst = makeChar(char, height, tint, char === 'soldier' || char === 'hazmat' ? 'bandit' : undefined);
    w.scene.add(this.inst.root);
    this.inst.play('Idle');
    this.inst.mixer.update(Math.random());
  }
  setGun(name: string | null) { this.gun = name; attachWeapon(this.inst, name); }
  attack(kind: 'melee' | 'zombie') {
    this.atkT = kind === 'zombie' ? 0.55 : 0.32;
    const a = this.kind === 'zombie' ? (this.inst.actions.has('Run_Attack') && this.speed > 1 ? 'Run_Attack' : this.inst.actions.has('Idle_Attack') ? 'Idle_Attack' : 'Punch') : 'Punch';
    this.inst.play(a, { once: true, restart: true, fade: 0.06, speed: kind === 'zombie' ? 1.3 : 1.8 });
  }
  hit() { this.hitT = 0.1; }
  die() {
    if (this.dead) return;
    this.dead = true;
    this.inst.play('Death', { once: true, fade: 0.1 });
    for (const m of this.inst.mats) m.emissive.setRGB(0, 0, 0);
  }
  /** x, y: sim px; ang: sim angle; opts.sprint etc. */
  sync(dt: number, x: number, y: number, ang: number, o: { aim?: boolean; sprint?: boolean; chase?: boolean } = {}) {
    const r = this.inst.root;
    const wx = W(x), wz = W(y);
    const sp = Math.hypot(wx - this.lastX, wz - this.lastZ) / Math.max(dt, 1e-3);
    this.speed += (sp - this.speed) * Math.min(1, dt * 10);
    const mdx = wx - this.lastX, mdz = wz - this.lastZ;
    this.lastX = wx; this.lastZ = wz;
    r.position.set(wx, 0, wz);
    const ry = Math.PI / 2 - ang;
    r.rotation.y = ry;
    if (this.hitT > 0) { this.hitT -= dt; const on = this.hitT > 0; for (const m of this.inst.mats) m.emissive.setRGB(on ? 0.6 : 0, on ? 0.08 : 0, on ? 0.05 : 0); }
    if (this.dead) { this.inst.mixer.update(dt); return; }
    if (this.atkT > 0) { this.atkT -= dt; this.inst.mixer.update(dt); return; }
    const s = this.speed;
    const gun = !!this.gun && this.kind !== 'zombie';
    let name: string, ts = 1;
    if (this.kind === 'zombie') {
      if (s < 0.15) name = o.chase ? 'Idle_Attack' : 'Idle';
      else if (s > 2.6) { name = this.inst.actions.has('Run_Arms') && o.chase ? 'Run_Arms' : 'Run'; ts = s / 3.6; }
      else { name = 'Walk'; ts = s / 1.05; }
      if (name === 'Idle_Attack' && !this.inst.actions.has(name)) name = 'Idle';
    } else {
      if (s < 0.25) name = gun ? 'Idle_Shoot' : 'Idle';
      else if (o.sprint) { name = gun ? 'Run_Gun' : 'Run'; ts = s / 5.2; }
      else if (s > 2.3) { name = gun ? 'Run_Shoot' : 'Run'; ts = s / 4.2; }
      else { name = gun ? 'Walk_Shoot' : 'Walk'; ts = s / 1.6; }
      // walking backwards while aiming
      if (s > 0.25 && !o.sprint) { const fx = Math.cos(ang), fz = Math.sin(ang); if ((mdx * fx + mdz * fz) / (Math.hypot(mdx, mdz) || 1) < -0.35) ts = -ts; }
    }
    ts = Math.sign(ts) * Math.min(1.8, Math.max(0.5, Math.abs(ts)));
    this.inst.play(name, { speed: ts });
    this.inst.mixer.update(dt);
  }
  setShown(v: boolean) { if (this.shown !== v) { this.shown = v; this.inst.root.visible = v; } }
  dispose() {
    this.inst.root.removeFromParent(); this.inst.mixer.stopAllAction();
    this.inst.root.traverse(o => { const sk = (o as THREE.SkinnedMesh).skeleton; if (sk) sk.dispose(); });
    for (const m of this.inst.mats) m.dispose();
  }
}

// ---------------- the world ----------------
interface Tracer { m: THREE.Mesh; t: number }
interface Decal { im: THREE.InstancedMesh; n: number }
interface Label { el: HTMLElement; x: number; y: number; h: number; t: number; vy: number; life: number }

export class World3D {
  scene = new THREE.Scene();
  cam: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight; fill: THREE.DirectionalLight;
  flash: THREE.PointLight;
  torch: THREE.SpotLight | null = null; glow: THREE.PointLight | null = null;
  vis: VisMask;
  batch = new Batch();
  doors = new Map<string, { key: string; i: number }>();
  markers = new Map<number, THREE.Sprite>();
  focus: THREE.Mesh;
  add: Particles; norm: Particles;
  tracers: Tracer[] = [];
  decals: Decal[] = [];
  decalRing = 0;
  extractFx: { ring: THREE.Mesh; beam: THREE.Mesh | null; kind: string; x: number; z: number }[] = [];
  labels: Label[] = [];
  overlay: HTMLElement;
  camT = new THREE.Vector3(); camLook = new THREE.Vector3(); shakeT = 0; shakeA = 0;
  dist = 13; fov = 40;
  time = 0;
  flashT = 0;
  night: boolean;
  bodies: CharInst[] = [];

  constructor(public map: MapData, public loc: LocationDef, overlay: HTMLElement, nRays: number) {
    this.overlay = overlay;
    const sc = this.scene;
    const st = loc.style;
    this.night = st === 'city';
    const sky = st === 'suburb' ? 0x2e3a36 : st === 'industrial' ? 0x3a3128 : 0x070a12;
    sc.background = new THREE.Color(sky);
    sc.fog = new THREE.Fog(sky, this.night ? 18 : 24, this.night ? 34 : 44);
    const hemi = new THREE.HemisphereLight(st === 'suburb' ? 0xcfe3ff : st === 'industrial' ? 0xd8c0a0 : 0x4a5a90, st === 'suburb' ? 0x5c4a30 : st === 'industrial' ? 0x3a2a18 : 0x202030, this.night ? 1.5 : 1.25);
    sc.add(hemi);
    this.sun = new THREE.DirectionalLight(st === 'suburb' ? 0xffe6bc : st === 'industrial' ? 0xffb070 : 0x9fb4ff, this.night ? 1.3 : st === 'industrial' ? 2.2 : 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(QUALITY.shadow, QUALITY.shadow);
    const sh = this.sun.shadow.camera; sh.left = -20; sh.right = 20; sh.top = 20; sh.bottom = -20; sh.near = 1; sh.far = 60;
    this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.03;
    sc.add(this.sun, this.sun.target);
    // soft fill from the camera side keeps characters readable inside shadows
    this.fill = new THREE.DirectionalLight(st === 'city' ? 0x8a9ad0 : 0xfff0e0, this.night ? 0.7 : 0.55);
    sc.add(this.fill, this.fill.target);
    this.flash = new THREE.PointLight(0xffc070, 0, 9, 1.6);
    sc.add(this.flash);
    if (this.night) {
      this.torch = new THREE.SpotLight(0xfff0d0, 0, 18, 0.62, 0.55, 1.2);
      sc.add(this.torch, this.torch.target);
      this.glow = new THREE.PointLight(0xc0c8ff, 5, 6, 1.4);
      sc.add(this.glow);
    }
    FOW.uFowDark.value = this.night ? 0.3 : 1 - loc.dark * 0.85;
    FOW.uFowOn.value = 1;
    this.cam = new THREE.PerspectiveCamera(this.fov, innerWidth / innerHeight, 0.5, 120);
    this.vis = new VisMask(nRays, 44);

    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(map.w + 80, map.h + 80).rotateX(-Math.PI / 2), lambert({ color: st === 'suburb' ? 0x2c3a22 : st === 'industrial' ? 0x3a3020 : 0x1a1c20 }, false));
    skirt.position.set(map.w / 2, -0.02, map.h / 2); skirt.receiveShadow = true; sc.add(skirt);
    this.buildGround();
    this.buildWalls();
    this.buildNature();
    this.buildProps();
    this.buildExtracts();

    // fx
    this.add = new Particles(700, softDot(), true);
    this.norm = new Particles(500, smokeTex(), false);
    sc.add(this.add.points, this.norm.points);
    for (let v = 0; v < 4; v++) {
      const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: bloodTex(v), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 60);
      patchMaterial(im.material as THREE.Material, { cut: false });
      im.count = 0; im.renderOrder = 2; im.frustumCulled = false; im.receiveShadow = true;
      sc.add(im); this.decals.push({ im, n: 0 });
    }
    const fg = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.8, depthWrite: false }));
    fg.position.y = 0.03; fg.visible = false; fg.renderOrder = 3; sc.add(fg); this.focus = fg;
  }

  // ---------- map building ----------
  tile(x: number, y: number) { const m = this.map; return x < 0 || y < 0 || x >= m.w || y >= m.h ? T.WALL : m.tiles[y * m.w + x]; }
  isWallT(t: number) { return t === T.WALL || t === T.CWALL || t === T.WINDOW || t === T.LOCKED; }

  buildGround() {
    const m = this.map, st = this.loc.style;
    const def = st === 'suburb' ? 'grass' : st === 'industrial' ? 'dirt' : 'concrete';
    const typeOf = (t: number): [string, number] | null => {
      switch (t) {
        case T.GRASS: return ['grass', 0.22];
        case T.ASPHALT: case T.LINE: return ['asphalt', 0.2];
        case T.WOOD: return ['wood', 0.5];
        case T.TILEF: case T.LOCKED: return ['tile', 0.5];
        case T.CONCRETE: case T.HELI: return ['concrete', 0.25];
        case T.DIRT: return ['dirt', 0.22];
        case T.CARPET: return ['carpet', 0.5];
        case T.SIDEWALK: return ['sidewalk', 1];
        case T.TREE: case T.BUSH: case T.FENCE: return [def, def === 'concrete' ? 0.25 : 0.22];
        default: return null; // walls cover the floor
      }
    };
    const groups = new Map<string, { scale: number; pos: number[]; uv: number[]; col: number[]; idx: number[] }>();
    const solidAt = (x: number, y: number) => this.isWallT(this.tile(x, y));
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const t = m.tiles[y * m.w + x];
      const ty = typeOf(t); if (!ty) continue;
      let g = groups.get(ty[0]);
      if (!g) { g = { scale: ty[1], pos: [], uv: [], col: [], idx: [] }; groups.set(ty[0], g); }
      const b = g.pos.length / 3;
      const corners: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (const [cx, cy] of corners) {
        const px = x + cx, pz = y + cy;
        g.pos.push(px, 0, pz); g.uv.push(px * g.scale, -pz * g.scale);
        // ambient occlusion from adjacent walls
        const hx = cx ? x + 1 : x - 1, vy = cy ? y + 1 : y - 1;
        const n = (solidAt(hx, y) ? 1 : 0) + (solidAt(x, vy) ? 1 : 0) + (solidAt(hx, vy) ? 0.6 : 0);
        const ao = 1 - Math.min(0.5, n * 0.14);
        const v = 0.92 + hash(x, y, 3) * 0.12;
        g.col.push(ao * v, ao * v, ao * v);
      }
      g.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    for (const [name, g] of groups) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(g.pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geo.setIndex(g.idx);
      const mesh = new THREE.Mesh(geo, lambert({ map: GROUND[name](), vertexColors: true }, false));
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    // road markings
    const lines: THREE.Matrix4[] = [];
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.tiles[y * m.w + x] === T.LINE) {
      const vert = this.tile(x, y - 3) === T.LINE || this.tile(x, y + 3) === T.LINE;
      const mm = new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, 0.012, y + 0.5), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), vert ? 0 : Math.PI / 2), new THREE.Vector3(0.14, 1, 1.3));
      lines.push(mm);
    }
    if (lines.length) {
      const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lambert({ map: lineTex() }, false), lines.length);
      lines.forEach((l, i) => im.setMatrixAt(i, l)); im.receiveShadow = true; this.scene.add(im);
    }
    // helipad
    const heli: [number, number][] = [];
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.tiles[y * m.w + x] === T.HELI) heli.push([x, y]);
    if (heli.length) {
      const cx = heli.reduce((a, b) => a + b[0], 0) / heli.length + 0.5, cy = heli.reduce((a, b) => a + b[1], 0) / heli.length + 0.5;
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2).rotateX(-Math.PI / 2), lambert({ map: heliTex(), transparent: true, depthWrite: false }, false));
      pad.position.set(cx, 0.015, cy); pad.receiveShadow = true; this.scene.add(pad);
    }
  }

  buildWalls() {
    const m = this.map, st = this.loc.style;
    // group wall tiles into buildings (flood fill) to give each building its own facade
    const comp = new Int32Array(m.w * m.h).fill(-1);
    let nComp = 0;
    const isW = (x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && this.isWallT(m.tiles[y * m.w + x]);
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      if (!isW(x, y) || comp[y * m.w + x] >= 0) continue;
      const q = [y * m.w + x]; comp[q[0]] = nComp;
      while (q.length) { const c = q.pop()!; const cx = c % m.w, cy = (c / m.w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy; if (isW(nx, ny) && comp[ny * m.w + nx] < 0) { comp[ny * m.w + nx] = nComp; q.push(ny * m.w + nx); } } }
      nComp++;
    }
    const top = lambert({ map: WALLTEX.top() });
    const facades = {
      brick: lambert({ map: WALLTEX.brick() }), plaster: lambert({ map: WALLTEX.plaster() }), concrete: lambert({ map: WALLTEX.concrete() }),
      plasterB: lambert({ map: WALLTEX.plaster(), color: 0xc9d2d8 }), plasterY: lambert({ map: WALLTEX.plaster(), color: 0xe6d3a6 }),
    };
    const pickFacade = (t: number, c: number): keyof typeof facades => {
      if (t === T.CWALL) return 'concrete';
      const r = hash(c, 7);
      if (st === 'suburb') return r < 0.45 ? 'brick' : r < 0.7 ? 'plasterY' : r < 0.85 ? 'plasterB' : 'plaster';
      if (st === 'city') return r < 0.5 ? 'plaster' : r < 0.75 ? 'brick' : 'plasterB';
      return r < 0.6 ? 'brick' : 'plaster';
    };
    const box = (h: number, y0: number) => {
      const g = new THREE.BoxGeometry(1, h, 1);
      g.translate(0, y0 + h / 2, 0);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      // side faces: v spans wall height in tiles (texture repeats per tile)
      for (let i = 0; i < uv.count; i++) { const face = Math.floor(i / 4); if (face !== 2 && face !== 3) uv.setY(i, uv.getY(i) * h + y0); }
      return g;
    };
    const full = box(WALL_H, 0), sill = box(0.9, 0), lintel = box(WALL_H - 1.85, 1.85), dlintel = box(WALL_H - 1.95, 1.95);
    const lists = new Map<string, THREE.Matrix4[]>();
    const push = (key: string, mm: THREE.Matrix4) => { key += '|' + Math.floor(mm.elements[12] / CHUNK) + ',' + Math.floor(mm.elements[14] / CHUNK); let l = lists.get(key); if (!l) { l = []; lists.set(key, l); } l.push(mm); };
    const glass: THREE.Matrix4[] = [];
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const t = m.tiles[y * m.w + x];
      if (t === T.WALL || t === T.CWALL) push('full|' + pickFacade(t, comp[y * m.w + x]), mtx(x + 0.5, y + 0.5));
      else if (t === T.WINDOW) {
        const f = pickFacade(T.WALL, comp[y * m.w + x]);
        push('sill|' + f, mtx(x + 0.5, y + 0.5)); push('lintel|' + f, mtx(x + 0.5, y + 0.5));
        const alongX = isW(x - 1, y) && isW(x + 1, y);
        glass.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, 1.37, y + 0.5), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), alongX ? 0 : Math.PI / 2), new THREE.Vector3(1, 0.95, 0.08)));
      } else if (t === T.LOCKED) {
        const f = pickFacade(T.WALL, Math.max(0, comp[y * m.w + x]));
        push('dlintel|' + f, mtx(x + 0.5, y + 0.5));
        const alongX = isW(x - 1, y) || isW(x + 1, y);
        const h = this.batch.add('door', () => prop('door', { h: 1.95, ry: 0 }), mtx(x + 0.5, y + 0.5, alongX ? 0 : Math.PI / 2, 1), new THREE.Color(0.9, 0.45, 0.4));
        this.doors.set(x + ',' + y, h);
      } else if (!(m.flags[y * m.w + x] & F_SOLID)) {
        // lintel above regular doorways keeps the wall line continuous
        const h2 = isW(x - 1, y) && isW(x + 1, y) && !isW(x, y - 1) && !isW(x, y + 1);
        const v2 = isW(x, y - 1) && isW(x, y + 1) && !isW(x - 1, y) && !isW(x + 1, y);
        if ((h2 || v2) && (m.tiles[y * m.w + x] === T.WOOD || m.tiles[y * m.w + x] === T.TILEF || m.tiles[y * m.w + x] === T.CARPET || m.tiles[y * m.w + x] === T.CONCRETE)) {
          const c = h2 ? comp[y * m.w + x - 1] : comp[(y - 1) * m.w + x];
          push('dlintel|' + pickFacade(this.tile(h2 ? x - 1 : x, h2 ? y : y - 1), c), mtx(x + 0.5, y + 0.5));
        }
      }
    }
    const geos: Record<string, THREE.BufferGeometry> = { full, sill, lintel, dlintel };
    for (const [key, list] of lists) {
      const [g, f] = key.split('|');
      const side = facades[f as keyof typeof facades];
      const im = new THREE.InstancedMesh(geos[g], [side, side, top, top, side, side], list.length);
      list.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
      this.scene.add(im);
    }
    if (glass.length) {
      const gm = new THREE.MeshLambertMaterial({ color: 0x9cc8dc, transparent: true, opacity: 0.38, emissive: 0x18303a });
      patchMaterial(gm, { cut: true });
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), gm, glass.length);
      glass.forEach((mm, i) => im.setMatrixAt(i, mm)); this.scene.add(im);
    }
    // fences: wooden pickets for yards, a tall concrete barrier along the map border
    const wood = lambert({ color: 0x8a6a48 });
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) parts.push(new THREE.BoxGeometry(0.12, 1.05, 0.06).translate(-0.375 + i * 0.25, 0.52, 0));
    parts.push(new THREE.BoxGeometry(1, 0.08, 0.05).translate(0, 0.3, -0.04), new THREE.BoxGeometry(1, 0.08, 0.05).translate(0, 0.8, -0.04));
    const picket = mergeGeometries(parts)!;
    const border = new THREE.BoxGeometry(1, 1.7, 0.5).translate(0, 0.85, 0);
    const bmat = lambert({ map: WALLTEX.concrete(), color: 0x9a9890 });
    const pick: THREE.Matrix4[] = [], bord: THREE.Matrix4[] = [];
    const isF = (x: number, y: number) => this.tile(x, y) === T.FENCE;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      if (m.tiles[y * m.w + x] !== T.FENCE) continue;
      const edge = x === 0 || y === 0 || x === m.w - 1 || y === m.h - 1;
      const alongX = isF(x - 1, y) || isF(x + 1, y);
      (edge ? bord : pick).push(mtx(x + 0.5, y + 0.5, alongX ? 0 : Math.PI / 2));
    }
    const mk = (g: THREE.BufferGeometry, mat: THREE.Material, l: THREE.Matrix4[]) => { if (!l.length) return; const im = new THREE.InstancedMesh(g, mat, l.length); l.forEach((mm, i) => im.setMatrixAt(i, mm)); im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); this.scene.add(im); };
    mk(picket, wood, pick); mk(border, bmat, bord);
  }

  buildNature() {
    const m = this.map, st = this.loc.style;
    const treeSet: [string, number, number][] = st === 'suburb' ? [['pine', 3.6, 0.45], ['tree', 3.3, 0.85], ['deadtree', 3.0, 1]] : st === 'industrial' ? [['deadtree', 3.2, 0.5], ['twisted', 3.4, 0.75], ['pine', 3.4, 1]] : [['tree', 3.2, 0.5], ['deadtree', 3.0, 1]];
    const grassPos: THREE.Matrix4[] = [];
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const t = m.tiles[y * m.w + x];
      const r = hash(x, y, 11);
      if (t === T.TREE) {
        const [id, hgt] = treeSet.find(s => r <= s[2]) ?? treeSet[0];
        const s = 0.8 + hash(x, y, 12) * 0.45;
        this.batch.add('tree_' + id, () => prop(id, { h: hgt }), mtx(x + 0.5, y + 0.5, hash(x, y, 13) * 6.28, s));
      } else if (t === T.BUSH) {
        const k = 0.75 + hash(x, y, 15) * 0.35;
        this.batch.add('bush', () => prop('bush', { h: 1.0 }), mtx(x + 0.5, y + 0.5, r * 6.28, 0.8 + hash(x, y, 14) * 0.5), new THREE.Color(k, k * (0.95 + r * 0.1), k * 0.85));
      } else if (t === T.GRASS && !(m.flags[y * m.w + x] & F_SOLID)) {
        const n = r < 0.2 ? 0 : r < 0.6 ? 2 : 3;
        for (let i = 0; i < n; i++) grassPos.push(mtx(x + hash(x, y, 20 + i), y + hash(x, y, 30 + i), hash(x, y, 40 + i) * 6.28, 0.6 + hash(x, y, 50 + i) * 0.7));
        const d = hash(x, y, 60);
        if (d < 0.012) this.batch.add('rock', () => prop('rock', { max: 0.8 }), mtx(x + 0.5, y + 0.5, d * 500, 0.6 + d * 30));
        else if (d < 0.025) this.batch.add('flowers', () => prop('flowers', { h: 0.45 }), mtx(x + 0.5, y + 0.5, d * 500), null, false);
        else if (d < 0.032) this.batch.add('fern', () => prop('fern', { h: 0.5 }), mtx(x + 0.5, y + 0.5, d * 500), null, false);
        else if (d < 0.036) this.batch.add('mushroom', () => prop('mushroom', { h: 0.3 }), mtx(x + 0.5, y + 0.5, d * 500), null, false);
      } else if ((t === T.DIRT || t === T.CONCRETE) && !(m.flags[y * m.w + x] & F_SOLID) && hash(x, y, 61) < 0.03 && st !== 'suburb') {
        const d = hash(x, y, 62);
        const id = d < 0.3 ? 'papers' : d < 0.55 ? 'debris' : d < 0.75 ? 'cinder' : d < 0.9 ? 'planks' : 'pebble';
        this.batch.add('dec_' + id, () => prop(id, { max: id === 'debris' ? 1.0 : 0.7 }), mtx(x + 0.5, y + 0.5, d * 40), null, id !== 'papers');
      } else if ((t === T.ASPHALT || t === T.SIDEWALK) && hash(x, y, 63) < 0.018) {
        const d = hash(x, y, 64);
        const id = d < 0.4 ? 'papers' : d < 0.6 ? 'trashbag' : d < 0.75 ? 'cone' : d < 0.88 ? 'tires' : 'trashbags';
        this.batch.add('dec_' + id, () => prop(id, { max: id === 'cone' ? 0.35 : 0.7 }), mtx(x + 0.5, y + 0.5, d * 40), null, id !== 'papers');
      }
    }
    // grass tufts: a few crossed blades, no shadows
    if (grassPos.length) {
      const blades: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2, r = 0.06 + (i % 2) * 0.05, hgt = 0.22 + (i % 3) * 0.08;
        const g = new THREE.BufferGeometry();
        const cx = Math.cos(a) * r, cz = Math.sin(a) * r, tx = Math.cos(a + 1.57) * 0.035, tz = Math.sin(a + 1.57) * 0.035;
        g.setAttribute('position', new THREE.Float32BufferAttribute([cx - tx, 0, cz - tz, cx + tx, 0, cz + tz, cx * 1.8, hgt, cz * 1.8], 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
        blades.push(g);
      }
      const g = mergeGeometries(blades)!;
      const col = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < g.attributes.position.count; i++) { const yv = g.attributes.position.getY(i); const k = 0.5 + yv * 2.2; col[i * 3] = 0.27 * k; col[i * 3 + 1] = 0.4 * k; col[i * 3 + 2] = 0.16 * k; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = lambert({ vertexColors: true, side: THREE.DoubleSide }, false);
      // chunked so the GPU only draws what is near the camera
      const byChunk = new Map<string, THREE.Matrix4[]>();
      for (const mm of grassPos) { const k = Math.floor(mm.elements[12] / CHUNK) + ',' + Math.floor(mm.elements[14] / CHUNK); let l = byChunk.get(k); if (!l) { l = []; byChunk.set(k, l); } l.push(mm); }
      for (const l of byChunk.values()) {
        const im = new THREE.InstancedMesh(g, mat, l.length);
        l.forEach((mm, i) => im.setMatrixAt(i, mm));
        im.receiveShadow = true; im.computeBoundingSphere(); this.scene.add(im);
      }
    }
    // street lights along the roads
    const lampMat = new THREE.MeshBasicMaterial({ color: this.night ? 0xffe2a0 : 0x99907a });
    const glows: THREE.Vector3[] = [];
    for (let y = 2; y < m.h - 2; y += 9) for (let x = 2; x < m.w - 2; x += 9) {
      // find a sidewalk/grass tile next to asphalt
      let ok = -1;
      for (let k = 0; k < 9 && ok < 0; k++) { const xx = x + (k % 3), yy = y + Math.floor(k / 3); const t = this.tile(xx, yy); if ((t === T.GRASS || t === T.SIDEWALK || t === T.DIRT || t === T.CONCRETE) && !(m.flags[yy * m.w + xx] & F_SOLID) && (this.tile(xx + 1, yy) === T.ASPHALT || this.tile(xx - 1, yy) === T.ASPHALT || this.tile(xx, yy + 1) === T.ASPHALT || this.tile(xx, yy - 1) === T.ASPHALT)) ok = k; }
      if (ok < 0 || hash(x, y, 70) < 0.35) continue;
      const xx = x + (ok % 3), yy = y + Math.floor(ok / 3);
      const ry = this.tile(xx + 1, yy) === T.ASPHALT ? Math.PI / 2 : this.tile(xx - 1, yy) === T.ASPHALT ? -Math.PI / 2 : this.tile(xx, yy + 1) === T.ASPHALT ? 0 : Math.PI;
      this.batch.add('streetlight', () => prop('streetlight', { h: 3.4 }), mtx(xx + 0.5, yy + 0.5, ry));
      glows.push(new THREE.Vector3(xx + 0.5 + Math.sin(ry) * 0.9, 3.2, yy + 0.5 + Math.cos(ry) * 0.9));
    }
    if (this.night && glows.length) {
      const sm = new THREE.SpriteMaterial({ map: softDot(), color: 0xffcf80, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 });
      const pool = new THREE.MeshBasicMaterial({ map: softDot(), color: 0xffb860, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.32 });
      for (const p of glows) {
        const s = new THREE.Sprite(sm); s.position.copy(p); s.scale.setScalar(1.2); this.scene.add(s);
        const g = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), pool); g.position.set(p.x, 0.02, p.z); g.renderOrder = 4; this.scene.add(g);
      }
    }
    void lampMat;
  }

  /** direction (radians, model facing) away from an adjacent wall, and offset toward that wall */
  wallFacing(x: number, y: number): { ry: number; ox: number; oz: number } {
    const s = (a: number, b: number) => this.isWallT(this.tile(a, b)) || this.tile(a, b) === T.FENCE;
    if (s(x, y - 1)) return { ry: 0, ox: 0, oz: -1 };
    if (s(x, y + 1)) return { ry: Math.PI, ox: 0, oz: 1 };
    if (s(x - 1, y)) return { ry: Math.PI / 2, ox: -1, oz: 0 };
    if (s(x + 1, y)) return { ry: -Math.PI / 2, ox: 1, oz: 0 };
    return { ry: hash(x, y, 80) * 6.28, ox: 0, oz: 0 };
  }

  buildProps() {
    const m = this.map;
    const place = (key: string, id: string, fit: Fit, x: number, y: number, against = true, depth = 0.8, col: THREE.Color | null = null) => {
      const f = against ? this.wallFacing(x, y) : { ry: hash(x, y, 81) * 6.28, ox: 0, oz: 0 };
      const off = (1 - depth) / 2;
      return this.batch.add(key, () => prop(id, fit), mtx(x + 0.5 + f.ox * off, y + 0.5 + f.oz * off, f.ry), col);
    };
    for (const p of m.props) {
      const r = hash(p.x, p.y, 90);
      switch (p.kind) {
        case 'car': {
          const ids = ['brokencar', 'car', 'suv', 'taxi', 'sportscar', 'brokencar', 'policecar'];
          const id = ids[Math.floor(r * ids.length)];
          const vert = p.w === 2;
          const ry = (vert ? 0 : Math.PI / 2) + (hash(p.x, p.y, 91) < 0.5 ? Math.PI : 0) + (hash(p.x, p.y, 92) - 0.5) * 0.25;
          const k = 0.55 + hash(p.x, p.y, 93) * 0.35;
          const tint = id === 'policecar' || id === 'taxi' ? new THREE.Color(k + 0.15, k + 0.15, k + 0.15) : new THREE.Color().setHSL(hash(p.x, p.y, 94), 0.25, k * 0.6);
          this.batch.add('car_' + id, () => prop(id, id === 'brokencar' ? { max: 3.0 } : { d: 3.0 }), mtx(p.x + p.w / 2, p.y + p.h / 2, ry), id === 'brokencar' ? new THREE.Color(1, 1, 1) : tint);
          break;
        }
        case 'bed': place('bed', r < 0.6 ? 'bed' : 'bed2', { max: 1.15 }, p.x, p.y, true, 0.9); break;
        case 'table': place('table', 'table', { max: 1.0 }, p.x, p.y, false); break;
        case 'sofa': place('sofa_' + (r < 0.6), r < 0.6 ? 'couch' : 'couch_d', { max: 1.15 }, p.x, p.y, true, 0.6); break;
        case 'shelf': place('shelf_' + (r < 0.5), r < 0.5 ? 'shelf' : 'bookcase', { max: 1.0 }, p.x, p.y, true, 0.4); break;
        case 'pallet': place('pallet', r < 0.7 ? 'pallet' : 'palletb', { max: 0.95 }, p.x, p.y, false); break;
        case 'barrel': place('barrel_' + (r < 0.7), r < 0.7 ? 'pa_barrel' : 'barrel_x', { h: 0.95 }, p.x, p.y, false); break;
        case 'desk': place('desk', 'desk', { max: 1.05 }, p.x, p.y, true, 0.6); break;
        case 'tires': place('tires', r < 0.6 ? 'tires' : 'wheels', { max: 0.9 }, p.x, p.y, false); break;
        case 'sandbag': place('sandbag', 'sandbag', { max: 1.1 }, p.x, p.y, false); break;
        default: place('crate', 'crate', { max: 0.8 }, p.x, p.y, false);
      }
    }
  }

  /** Container models; called by the raid with its container list (ids map to markers). */
  addContainer(id: number, type: string, tx: number, ty: number, locked: boolean) {
    const x = tx, y = ty;
    const r = hash(x, y, 100);
    const wallP = (key: string, pid: string, fit: Fit, depth: number, col: THREE.Color | null = null) => {
      const f = this.wallFacing(x, y); const off = (1 - depth) / 2;
      this.batch.add(key, () => prop(pid, fit), mtx(x + 0.5 + f.ox * off, y + 0.5 + f.oz * off, f.ry), col);
    };
    switch (type) {
      case 'crate': wallP('c_crate', 'crate', { max: 0.82 }, 0.82, null); break;
      case 'cabinet': wallP('c_drawer' + (r < 0.5), r < 0.5 ? 'drawer' : 'closet_s', { max: 0.95 }, 0.5); break;
      case 'fridge': wallP('c_fridge', 'fridge', { max: 0.85 }, 0.7); break;
      case 'medbox': wallP('c_medbox', 'nightstand', { max: 0.7 }, 0.6); wallP('c_medbox2', 'firstaid', { max: 0.42, y: 0.55 }, 0.6); break;
      case 'toolbox': wallP('c_toolbox', 'chest', { max: 0.85 }, 0.8); break;
      case 'weaponbox': wallP('c_weaponbox', 'contsmall', { max: 0.95 }, 0.7, new THREE.Color(0.55, 0.65, 0.45)); break;
      case 'ammobox': wallP('c_ammobox', 'contsmall', { max: 0.75 }, 0.7, new THREE.Color(0.75, 0.62, 0.4)); break;
      case 'safe': wallP('c_safe', 'closet_s', { max: 0.85 }, 0.5, new THREE.Color(0.35, 0.37, 0.4)); break;
      case 'pc': wallP('c_pc', 'desk', { max: 1.0 }, 0.6); wallP('c_pc2', 'desklamp', { h: 0.35, y: 0.78 }, 0.6); break;
      case 'register': wallP('c_register', 'shelf_s', { max: 0.95 }, 0.5); break;
      case 'lab': wallP('c_lab', 'shelf_s', { max: 0.95 }, 0.5, new THREE.Color(0.75, 0.95, 0.85)); break;
      case 'jacket': wallP('c_jacket', 'closet', { max: 0.95 }, 0.55); break;
      case 'dumpster': this.batch.add('c_dumpster' + (r < 0.6), () => prop(r < 0.6 ? 'dumpster' : 'trashopen', { max: 1.25 }), mtx(x + 0.5, y + 0.5, Math.floor(r * 4) * Math.PI / 2)); break;
      case 'body': this.addBody(x + 0.5, y + 0.5, r); break;
      case 'car': break;
      default: this.batch.add('c_crate', () => prop('crate', { max: 0.82 }), mtx(x + 0.5, y + 0.5, r * 6.28));
    }
    void id; void locked;
  }

  addBody(wx: number, wz: number, r: number) {
    const ids: CharId[] = ['matt', 'shaun', 'lis', 'sam'];
    const c = makeChar(ids[Math.floor(r * 4)], 1.5, 0x9a9a9a);
    c.root.position.set(wx, 0, wz); c.root.rotation.y = r * 50;
    const a = c.actions.get('Death');
    if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); c.mixer.update(a.getClip().duration - 0.01); }
    for (const w of c.weapons.values()) w.visible = false;
    this.scene.add(c.root); this.bodies.push(c);
    this.blood(wx * TS, wz * TS, true);
  }

  buildExtracts() {
    const m = this.map;
    for (const e of m.extracts) {
      const x = e.x + 0.5, z = e.y + 0.5;
      const col = e.kind === 'closed' ? 0xff4a3a : e.kind === 'flare' ? 0xffb030 : 0x5dff7a;
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ringTex(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: e.kind === 'flare' ? 0.25 : 0.9 }));
      ring.position.set(x, 0.04, z); ring.renderOrder = 5; this.scene.add(ring);
      let beam: THREE.Mesh | null = null;
      if (e.kind !== 'closed') {
        beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 4, 24, 1, true).translate(0, 2, 0), new THREE.MeshBasicMaterial({ map: beamTex(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: e.kind === 'flare' ? 0 : 0.55 }));
        beam.position.set(x, 0, z); beam.renderOrder = 6; this.scene.add(beam);
      } else {
        this.batch.add('trafficbar', () => prop('trafficbar', { max: 1.6 }), mtx(x, z, 0));
      }
      this.extractFx.push({ ring, beam, kind: e.kind, x, z });
      this.label(e.name + (e.kind === 'closed' ? ' (закрыто)' : ''), e.x * TS + TS / 2, e.y * TS + TS / 2, 2.6, 'xlabel ' + e.kind, Infinity);
    }
  }
  flareLit(i: number) {
    const f = this.extractFx[i]; if (!f) return;
    (f.ring.material as THREE.MeshBasicMaterial).opacity = 1;
    if (f.beam) (f.beam.material as THREE.MeshBasicMaterial).opacity = 0.7;
    for (let k = 0; k < 40; k++) this.add.spawn({ x: f.x, y: 0.5, z: f.z, vx: (Math.random() - 0.5) * 1.5, vy: 6 + Math.random() * 4, vz: (Math.random() - 0.5) * 1.5, life: 2.5, size: 0.5, size1: 0.1, color: 0xff6030, alpha: 1, grav: 1 });
  }

  // ---------- dynamic api (sim coordinates in px) ----------
  openDoor(x: number, y: number) { const h = this.doors.get(x + ',' + y); if (h) { this.batch.hide(h); this.doors.delete(x + ',' + y); } }
  setMarker(id: number, x: number, y: number, on: boolean, kind: 'loot' | 'lock' | 'search' = 'loot') {
    let s = this.markers.get(id);
    if (!on) { if (s) s.visible = false; return; }
    if (!s) { s = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTex(kind), depthTest: false, transparent: true })); s.scale.setScalar(0.42); s.renderOrder = 30; this.scene.add(s); this.markers.set(id, s); }
    s.visible = true;
    s.position.set(W(x), 1.35 + Math.sin(this.time * 3 + id) * 0.07, W(y));
  }
  setFocus(x: number | null, y = 0, r = 0.7) {
    if (x === null) { this.focus.visible = false; return; }
    this.focus.visible = true; this.focus.position.set(W(x), 0.03, W(y)); this.focus.scale.setScalar(r / 0.7);
    (this.focus.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(this.time * 6) * 0.25;
  }
  muzzle(x: number, y: number, ang: number, big: boolean) {
    const wx = W(x), wz = W(y);
    const fx = wx + Math.cos(ang) * 0.7, fz = wz + Math.sin(ang) * 0.7;
    this.add.spawn({ x: fx, y: 1.0, z: fz, life: 0.06, size: big ? 1.3 : 0.9, size1: 0.4, color: 0xffd890, alpha: 1, alpha1: 0.2 });
    this.add.spawn({ x: fx + Math.cos(ang) * 0.25, y: 1.0, z: fz + Math.sin(ang) * 0.25, life: 0.05, size: big ? 0.8 : 0.5, color: 0xffffff, alpha: 1, alpha1: 0 });
    this.norm.spawn({ x: fx, y: 1.0, z: fz, vx: Math.cos(ang) * 0.8 + (Math.random() - 0.5) * 0.4, vy: 0.5, vz: Math.sin(ang) * 0.8, life: 0.6, size: 0.25, size1: 0.8, color: 0xbbbbbb, alpha: 0.35, drag: 2 });
    this.flash.position.set(fx, 1.3, fz); this.flash.intensity = big ? 14 : 9; this.flashT = 0.06;
  }
  tracer(x0: number, y0: number, x1: number, y1: number, friendly: boolean) {
    let t = this.tracers.find(q => q.t <= 0);
    if (!t) {
      if (this.tracers.length > 60) return;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.renderOrder = 21; this.scene.add(m); t = { m, t: 0 }; this.tracers.push(t);
    }
    const ax = W(x0), az = W(y0), bx = W(x1), bz = W(y1);
    const len = Math.hypot(bx - ax, bz - az);
    t.m.position.set((ax + bx) / 2, 1.0, (az + bz) / 2);
    t.m.rotation.set(0, -Math.atan2(bz - az, bx - ax), 0);
    t.m.scale.set(Math.max(0.05, len), 1, 0.05);
    (t.m.material as THREE.MeshBasicMaterial).color.set(friendly ? 0xffe6a0 : 0xff9a60);
    (t.m.material as THREE.MeshBasicMaterial).opacity = 0.9;
    t.m.visible = true; t.t = 0.05;
  }
  spark(x: number, y: number) {
    for (let i = 0; i < 5; i++) this.add.spawn({ x: W(x), y: 1.0, z: W(y), vx: (Math.random() - 0.5) * 6, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 6, life: 0.25, size: 0.12, size1: 0.02, color: 0xffd070, grav: 9 });
    this.norm.spawn({ x: W(x), y: 1.0, z: W(y), vy: 0.3, life: 0.5, size: 0.2, size1: 0.6, color: 0x9a9080, alpha: 0.4 });
  }
  bloodHit(x: number, y: number, dx: number, dy: number, green = false) {
    for (let i = 0; i < 6; i++) this.norm.spawn({ x: W(x), y: 0.9 + Math.random() * 0.3, z: W(y), vx: dx * 2.5 + (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 1.5, vz: dy * 2.5 + (Math.random() - 0.5) * 2, life: 0.45, size: 0.18, size1: 0.08, color: green ? 0x4f7a20 : 0x8a0a0a, alpha: 0.95, alpha1: 0.6, grav: 9 });
  }
  blood(x: number, y: number, big = false) {
    const d = this.decals[this.decalRing++ % 4];
    const i = d.n % 60; d.n++;
    d.im.count = Math.min(60, d.n);
    const s = big ? 1.4 + Math.random() * 0.5 : 0.5 + Math.random() * 0.5;
    d.im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(W(x) + (Math.random() - 0.5) * 0.3, 0.02 + Math.random() * 0.005, W(y) + (Math.random() - 0.5) * 0.3), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28), new THREE.Vector3(s, 1, s)));
    d.im.instanceMatrix.needsUpdate = true;
  }
  scorch(x: number, y: number, r: number) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: scorchTex(), transparent: true, depthWrite: false }));
    m.position.set(W(x), 0.025, W(y)); m.renderOrder = 2; this.scene.add(m);
  }
  explode(x: number, y: number, r: number) {
    const wx = W(x), wz = W(y), wr = W(r);
    this.add.spawn({ x: wx, y: 0.8, z: wz, life: 0.25, size: wr * 3.2, size1: wr * 4, color: 0xffe0a0, alpha: 1, alpha1: 0 });
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, v = 2 + Math.random() * 6; this.add.spawn({ x: wx, y: 0.6, z: wz, vx: Math.cos(a) * v, vy: 1 + Math.random() * 5, vz: Math.sin(a) * v, life: 0.5 + Math.random() * 0.4, size: 0.6, size1: 0.1, color: Math.random() < 0.5 ? 0xff8a30 : 0xffc060, drag: 2.5, grav: 6 }); }
    for (let i = 0; i < 18; i++) { const a = Math.random() * 6.28, v = 0.5 + Math.random() * 2.5; this.norm.spawn({ x: wx + Math.cos(a) * 0.3, y: 0.5, z: wz + Math.sin(a) * 0.3, vx: Math.cos(a) * v, vy: 0.6 + Math.random() * 1.2, vz: Math.sin(a) * v, life: 1.6 + Math.random() * 1.2, size: 1.0, size1: 2.6, color: 0x4a4440, alpha: 0.7, drag: 1.5 }); }
    this.flash.position.set(wx, 1.5, wz); this.flash.intensity = 40; this.flash.distance = wr * 5; this.flashT = 0.25;
    this.scorch(x, y, wr * 1.1);
  }
  fireTick(x: number, y: number, r: number, dt: number) {
    const n = Math.ceil(dt * 50);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, d = Math.random() * W(r) * 0.9;
      this.add.spawn({ x: W(x) + Math.cos(a) * d, y: 0.1, z: W(y) + Math.sin(a) * d, vy: 1.2 + Math.random() * 1.5, life: 0.5 + Math.random() * 0.4, size: 0.55, size1: 0.1, color: Math.random() < 0.6 ? 0xff7a20 : 0xffc040, alpha: 0.9 });
      if (Math.random() < 0.2) this.norm.spawn({ x: W(x) + Math.cos(a) * d, y: 0.8, z: W(y) + Math.sin(a) * d, vy: 1, life: 1.5, size: 0.6, size1: 1.6, color: 0x333030, alpha: 0.45 });
    }
    if (this.flashT <= 0) { this.flash.position.set(W(x), 1, W(y)); this.flash.intensity = 6 + Math.random() * 3; this.flash.distance = 7; }
  }
  acid(x: number, y: number) {
    for (let i = 0; i < 10; i++) this.norm.spawn({ x: W(x), y: 0.3, z: W(y), vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2, vz: (Math.random() - 0.5) * 3, life: 0.6, size: 0.25, size1: 0.1, color: 0x8acc30, alpha: 0.9, grav: 6 });
    for (let i = 0; i < 6; i++) this.add.spawn({ x: W(x) + (Math.random() - 0.5) * 0.8, y: 0.05, z: W(y) + (Math.random() - 0.5) * 0.8, life: 2.5, size: 0.9, size1: 0.6, color: 0x4a8a10, alpha: 0.5, alpha1: 0 });
  }
  /** visual for a thrown object; returns a handle the raid moves every frame */
  projectile(kind: 'frag' | 'fire' | 'noise' | 'spit'): THREE.Object3D {
    let o: THREE.Object3D;
    if (kind === 'spit') { o = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: 0x9adf30, blending: THREE.AdditiveBlending, depthWrite: false })); o.scale.setScalar(0.45); }
    else o = prop(kind === 'fire' ? 'bottle' : kind === 'frag' ? 'grenade' : 'firegrenade', { max: kind === 'fire' ? 0.18 : 0.28 });
    this.scene.add(o);
    return o;
  }
  moveProjectile(o: THREE.Object3D, x: number, y: number, z: number, spin = 0) {
    o.position.set(W(x), 0.15 + W(z) * 0.9, W(y));
    if (spin) { o.rotation.x += spin; o.rotation.z += spin * 0.7; }
    if ((o as THREE.Sprite).isSprite && Math.random() < 0.5) this.add.spawn({ x: o.position.x, y: o.position.y, z: o.position.z, life: 0.3, size: 0.25, size1: 0.05, color: 0x8acc30, alpha: 0.7 });
  }
  removeObj(o: THREE.Object3D) { o.removeFromParent(); }
  dynProp(id: string, size: number, x: number, y: number): THREE.Object3D {
    const o = prop(id, { max: size }); o.position.set(W(x), 0, W(y)); o.rotation.y = Math.random() * 6.28; this.scene.add(o); return o;
  }
  shake(a: number) { this.shakeA = Math.max(this.shakeA, a); this.shakeT = 0.25; }

  label(text: string, x: number, y: number, h: number, cls: string, life = 0.8, vy = 0): Label {
    const el = document.createElement('div');
    el.className = 'wlabel ' + cls; el.textContent = text;
    this.overlay.append(el);
    const l: Label = { el, x: W(x), y: W(y), h, t: 0, vy, life };
    this.labels.push(l);
    return l;
  }
  dmgNumber(x: number, y: number, n: number, col: string) {
    const l = this.label(String(Math.round(n)), x + (Math.random() - 0.5) * 10, y, 1.7, 'dmg', 0.7, 1.4);
    l.el.style.color = col;
  }

  // ---------- per-frame ----------
  vision(px: number, py: number, rays: Float32Array, renderer: THREE.WebGLRenderer) {
    const wr = this.tmpRays ?? (this.tmpRays = new Float32Array(rays.length));
    for (let i = 0; i < rays.length; i++) wr[i] = rays[i] / TS;
    this.vis.update(renderer, W(px), W(py), wr);
  }
  tmpRays: Float32Array | null = null;

  screenToWorld(cx: number, cy: number): { x: number; y: number } {
    const ndc = new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.cam);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.0);
    const p = new THREE.Vector3();
    if (!rc.ray.intersectPlane(plane, p)) return { x: 0, y: 0 };
    return { x: p.x * TS, y: p.z * TS };
  }

  resize(w: number, h: number) {
    this.cam.aspect = w / h;
    // keep a similar amount of world visible on phones and tablets in portrait or landscape
    const portrait = h > w;
    this.cam.fov = portrait ? 52 : this.fov;
    this.dist = portrait ? 16 : h < 500 ? 12.5 : 14;
    this.cam.updateProjectionMatrix();
    this.add.setScale(h * QUALITY.dpr, this.cam.fov); this.norm.setScale(h * QUALITY.dpr, this.cam.fov);
  }

  frame(dt: number, r: THREE.WebGLRenderer, px: number, py: number, ang: number, aiming: boolean, torchOn: boolean) {
    this.time += dt;
    FOW.uTime.value = this.time;
    const wx = W(px), wz = W(py);
    const look = aiming ? 2.6 : 0.9;
    const tx = wx + Math.cos(ang) * look, tz = wz + Math.sin(ang) * look * 0.8;
    const k = 1 - Math.exp(-dt * 6);
    this.camLook.x += (tx - this.camLook.x) * k; this.camLook.z += (tz - this.camLook.z) * k;
    if (!this.camT.y) { this.camLook.set(tx, 0, tz); this.camT.y = 1; }
    let sx = 0, sz = 0;
    if (this.shakeT > 0) { this.shakeT -= dt; const a = this.shakeA * (this.shakeT / 0.25); sx = (Math.random() - 0.5) * a; sz = (Math.random() - 0.5) * a; if (this.shakeT <= 0) this.shakeA = 0; }
    const pitch = 0.95; // ~54°
    this.cam.position.set(this.camLook.x + sx, Math.sin(pitch) * this.dist, this.camLook.z + Math.cos(pitch) * this.dist + sz);
    this.cam.lookAt(this.camLook.x + sx, 0, this.camLook.z + sz);
    // shadows follow the player (snapped to texels to avoid shimmering)
    const snap = 40 / QUALITY.shadow;
    const sxp = Math.round(wx / snap) * snap, szp = Math.round(wz / snap) * snap;
    this.sun.position.set(sxp - 9, 22, szp + 12); this.sun.target.position.set(sxp, 0, szp);
    this.fill.position.set(wx, 10, wz + 12); this.fill.target.position.set(wx, 0, wz);
    if (this.torch) {
      this.torch.intensity = torchOn ? 60 : 0;
      this.torch.position.set(wx, 1.6, wz);
      this.glow?.position.set(wx, 2.2, wz + 0.6);
      this.torch.target.position.set(wx + Math.cos(ang) * 6, 0, wz + Math.sin(ang) * 6);
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flash.intensity = 0; this.flash.distance = 9; } }
    // see-through cut-out around the player
    const v = new THREE.Vector3(wx, 0.9, wz).project(this.cam);
    const depth = this.cam.position.distanceTo(new THREE.Vector3(wx, 0.9, wz));
    const hpx = r.domElement.height;
    FOW.uCut.value.set((v.x + 1) / 2 * r.domElement.width, (v.y + 1) / 2 * hpx, hpx * 0.17, depth - 0.8);
    for (const t of this.tracers) if (t.t > 0) { t.t -= dt; (t.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, t.t / 0.05) * 0.9; if (t.t <= 0) t.m.visible = false; }
    for (const e of this.extractFx) { e.ring.rotation.y += dt * 0.5; if (e.beam) e.beam.rotation.y -= dt * 0.3; }
    this.add.update(dt); this.norm.update(dt);
    r.render(this.scene, this.cam);
    // html labels
    const vv = new THREE.Vector3();
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i];
      l.t += dt;
      if (l.t > l.life) { l.el.remove(); this.labels.splice(i, 1); continue; }
      vv.set(l.x, l.h + l.vy * l.t, l.y).project(this.cam);
      const on = vv.z < 1 && Math.abs(vv.x) < 1.1 && Math.abs(vv.y) < 1.1;
      l.el.style.display = on ? '' : 'none';
      if (on) { l.el.style.transform = `translate(${((vv.x + 1) / 2) * innerWidth}px, ${((1 - vv.y) / 2) * innerHeight}px) translate(-50%, -50%)`; if (l.life < 5) l.el.style.opacity = String(Math.min(1, (l.life - l.t) * 3)); }
    }
  }

  dispose() {
    for (const l of this.labels) l.el.remove();
    this.labels = [];
    const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
    this.scene.traverse(o => {
      if ((o as THREE.Light).isLight) (o as THREE.Light).dispose();
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      const m = o as THREE.Mesh;
      if (m.geometry && !isShared(m.geometry)) geos.add(m.geometry);
      if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (!isShared(x)) mats.add(x);
    });
    // prop templates kept in the fitted cache share geometry with the library; only per-raid resources go
    for (const g of geos) g.dispose();
    for (const x of mats) x.dispose();
    this.vis.rt.dispose();
    FOW.uFowOn.value = 0; FOW.uCut.value.set(0, 0, 0, 0);
  }
}
