import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { patchMaterial } from './fow';

const BASE = import.meta.env.BASE_URL + 'models/';
export const CHAR_IDS = ['matt', 'shaun', 'lis', 'sam', 'bandit', 'soldier', 'hazmat', 'zombie', 'brute', 'crawler'] as const;
export type CharId = typeof CHAR_IDS[number];

interface CharTpl { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip>; height: number }

const chars = new Map<CharId, CharTpl>();
const props = new Map<string, THREE.Object3D>();
let loading: Promise<void> | null = null;
let progressCb: ((p: number) => void) | null = null;

/** Convert GLTF materials to cheaper Lambert ones and hook the fog-of-war shader. */
function convertMaterials(root: THREE.Object3D, skinned: boolean) {
  const cache = new Map<THREE.Material, THREE.Material>();
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true;
    const conv = (src: THREE.Material) => {
      let c = cache.get(src);
      if (c) return c;
      const s = src as THREE.MeshStandardMaterial;
      const l = new THREE.MeshLambertMaterial({
        color: s.color?.clone() ?? new THREE.Color(1, 1, 1), map: s.map ?? null, transparent: s.transparent, opacity: s.opacity,
        alphaTest: s.alphaTest || (s.map && s.transparent ? 0.5 : 0), side: s.side, emissive: s.emissive?.clone() ?? new THREE.Color(0), emissiveMap: s.emissiveMap ?? null,
        emissiveIntensity: s.emissiveIntensity ?? 1,
      });
      if (l.alphaTest > 0) l.transparent = false;
      l.name = s.name;
      patchMaterial(l, { cut: !skinned });
      cache.set(src, l); c = l;
      return c;
    };
    m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
  });
}

export function loadAssets(onProgress?: (p: number) => void): Promise<void> {
  if (loading) return loading;
  progressCb = onProgress ?? null;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const files = [...CHAR_IDS.map(id => `chars/${id}.glb`), 'props.glb'];
  const got = new Map<string, number>(), tot = new Map<string, number>();
  const report = () => {
    let g = 0, t = 0;
    for (const f of files) { const T = tot.get(f) ?? est(f); t += T; g += Math.min(T, got.get(f) ?? 0); }
    progressCb?.(g / t);
  };
  const est = (f: string) => (f === 'props.glb' ? 3e6 : 3e5);
  const one = (f: string) => new Promise<GLTF>((res, rej) => loader.load(BASE + f, g => { const T = tot.get(f) ?? est(f); tot.set(f, T); got.set(f, T); report(); res(g); },
    e => { if (e.total) tot.set(f, e.total); got.set(f, e.loaded); report(); }, rej));
  loading = Promise.all(files.map(one)).then(list => {
    CHAR_IDS.forEach((id, i) => {
      const g = list[i];
      convertMaterials(g.scene, true);
      g.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g.scene);
      const clips = new Map<string, THREE.AnimationClip>();
      for (const c of g.animations) clips.set(c.name, c);
      chars.set(id, { scene: g.scene, clips, height: box.max.y - box.min.y });
    });
    const pg = list[list.length - 1];
    convertMaterials(pg.scene, false);
    for (const n of [...pg.scene.children]) props.set(n.name, n);
    markShared(pg.scene);
    for (const c of chars.values()) markShared(c.scene);
  });
  return loading;
}
export const assetsReady = () => chars.size > 0;

// ---------------- props ----------------
export interface Fit { w?: number; h?: number; d?: number; max?: number; ry?: number; rx?: number; y?: number }
const fitted = new Map<string, THREE.Object3D>();

/** A static model with its bottom centre at the origin, scaled to the requested size (in tiles). */
export function prop(id: string, fit: Fit): THREE.Object3D {
  const key = id + JSON.stringify(fit);
  let tpl = fitted.get(key);
  if (!tpl) {
    const src = props.get(id);
    if (!src) { console.warn('missing prop', id); return new THREE.Group(); }
    const inner = src.clone(true);
    inner.position.set(0, 0, 0); inner.rotation.set(fit.rx ?? 0, fit.ry ?? 0, 0); inner.scale.set(1, 1, 1);
    const holder = new THREE.Group(); holder.add(inner);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    const sz = box.getSize(new THREE.Vector3());
    let s = 1;
    if (fit.h) s = fit.h / sz.y; else if (fit.w) s = fit.w / sz.x; else if (fit.d) s = fit.d / sz.z; else if (fit.max) s = fit.max / Math.max(sz.x, sz.z);
    inner.scale.setScalar(s);
    const c = box.getCenter(new THREE.Vector3());
    inner.position.set(-c.x * s, -box.min.y * s + (fit.y ?? 0), -c.z * s);
    tpl = holder;
    fitted.set(key, tpl);
  }
  return tpl.clone(true);
}
const sharedRes = new WeakSet<object>();
function markShared(root: THREE.Object3D) {
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.geometry) sharedRes.add(m.geometry);
    if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) sharedRes.add(x);
  });
}
/** true for geometries/materials owned by the loaded model library (must never be disposed) */
export const isShared = (r: object) => sharedRes.has(r);
export const hasProp = (id: string) => props.has(id);
export const rawProp = (id: string) => props.get(id);
export const propIds = () => [...props.keys()];

// ---------------- characters ----------------
export interface CharInst {
  root: THREE.Group; model: THREE.Object3D; mixer: THREE.AnimationMixer; actions: Map<string, THREE.AnimationAction>;
  hand?: THREE.Object3D; mats: THREE.MeshLambertMaterial[]; cur?: THREE.AnimationAction; curName: string;
  play(name: string, opts?: { fade?: number; once?: boolean; speed?: number; restart?: boolean }): void;
  weapons: Map<string, THREE.Object3D>;
}
// names of rigid weapon meshes inside the bandit model (all parented to Index1.R)
export const GUN_MESHES = ['Revolver', 'Sniper', 'Revolver_Small', 'Pistol', 'SMG', 'GrenadeLauncher', 'ShortCannon', 'Shotgun', 'Sniper_2', 'RocketLauncher', 'AK', 'Shovel', 'Knife_2', 'Knife_1'];

/** Clone a skinned character. `tint` multiplies all material colours. */
export function makeChar(id: CharId, height: number, tint?: THREE.ColorRepresentation, animFrom?: CharId): CharInst {
  const tpl = chars.get(id)!;
  const model = skeletonClone(tpl.scene);
  const mats: THREE.MeshLambertMaterial[] = [];
  const tc = tint !== undefined ? new THREE.Color(tint) : null;
  const weapons = new Map<string, THREE.Object3D>();
  let hand: THREE.Object3D | undefined;
  model.traverse(o => {
    if (o.name === 'Index1R' || o.name === 'Index1.R') hand = o;
    const m = o as THREE.Mesh;
    // rigid meshes parented to bones are hand-held items (guns of the toon kit, knives/pistols of the post-apoc kit)
    const onBone = (o.parent as THREE.Bone | null)?.isBone && !(o as THREE.SkinnedMesh).isSkinnedMesh && ((o as THREE.Mesh).isMesh || o.type === 'Group');
    if (onBone) { weapons.set(o.name, o); o.visible = false; }
    if (!m.isMesh) return;
    const isGun = weapons.has(m.name) || weapons.has(m.parent?.name ?? '');
    const cl = (x: THREE.Material) => { const c = (x as THREE.MeshLambertMaterial).clone(); patchMaterial(c, { cut: false }); if (tc && !isGun) c.color.multiply(tc); mats.push(c); return c; };
    m.material = Array.isArray(m.material) ? m.material.map(cl) : cl(m.material);
    m.frustumCulled = false;
  });
  model.scale.setScalar(height / tpl.height);
  const root = new THREE.Group(); root.add(model); root.userData.height = height;
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  const addClips = (clips: Map<string, THREE.AnimationClip>) => { for (const [n, c] of clips) if (!actions.has(n)) actions.set(n, mixer.clipAction(c)); };
  addClips(tpl.clips);
  if (animFrom) addClips(chars.get(animFrom)!.clips);
  const inst: CharInst = {
    root, model, mixer, actions, hand, mats, curName: '', weapons,
    play(name, o = {}) {
      const a = actions.get(name) ?? actions.get('Idle');
      if (!a) return;
      if (inst.cur === a && !o.restart) { if (o.speed !== undefined) a.timeScale = o.speed; return; }
      a.reset();
      a.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = !!o.once;
      a.timeScale = o.speed ?? 1;
      a.enabled = true;
      if (inst.cur && inst.cur !== a) a.crossFadeFrom(inst.cur, o.fade ?? 0.18, false);
      a.play();
      inst.cur = a; inst.curName = name;
    },
  };
  return inst;
}

const worldScale = (o: THREE.Object3D) => { o.updateWorldMatrix(true, false); return new THREE.Vector3().setFromMatrixScale(o.matrixWorld).x; };
let banditHandScale = 0;
/** Copy of a rigid weapon mesh from the bandit model, ready to be parented to a hand bone. */
export function weaponMesh(name: string): THREE.Object3D | null {
  const tpl = chars.get('bandit');
  if (!tpl) return null;
  let found: THREE.Object3D | null = null;
  tpl.scene.traverse(o => { if (o.name === name && !found) found = o; });
  if (!found) return null;
  if (!banditHandScale) banditHandScale = worldScale((found as THREE.Object3D).parent!) / tpl.height;
  const c = (found as THREE.Object3D).clone(true);
  c.visible = true;
  return c;
}
/** Put one of the toon-kit guns into a character's right hand (any Quaternius rig). */
export function attachWeapon(inst: CharInst, name: string | null): THREE.Object3D | null {
  const prev = inst.root.userData.weapon as THREE.Object3D | undefined;
  if (prev) prev.removeFromParent();
  for (const w of inst.weapons.values()) w.visible = false;
  inst.root.userData.weapon = undefined;
  if (!name || !inst.hand) return null;
  const own = inst.weapons.get(name);
  if (own) { own.visible = true; inst.root.userData.weapon = undefined; return own; }
  const w = weaponMesh(name);
  if (!w) return null;
  // match the size the gun has in the bandit model (rigs share bone names, not bone scales)
  inst.model.updateMatrixWorld(true);
  const hs = worldScale(inst.hand) / worldScale(inst.root) / (inst.model.scale.x ? 1 : 1);
  const want = banditHandScale * (inst.root.userData.height ?? 1.6);
  w.scale.multiplyScalar(want / hs);
  inst.hand.add(w);
  inst.root.userData.weapon = w;
  return w;
}

export { THREE };
