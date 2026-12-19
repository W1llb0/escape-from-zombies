import * as THREE from 'three';
import { getRenderer } from './renderer';
import { hasProp, rawProp } from './assets';
import { FOW } from './fow';
import { def, ITEMS } from '../data/items';

/**
 * Item icons rendered from the 3D models (once per launch, into data URLs).
 * Items without a fitting model keep their emoji / svg icon.
 */
const MAP: Record<string, string> = {
  pistol_hornet: 'g_pistol', pistol_compact: 'g_pistol', revolver_bison: 'g_revolver', pistol_auto: 'g_pa_smg',
  smg_wasp: 'g_smg', smg_tramp: 'g_pa_smg', shotgun_double: 'g_sawn', shotgun_farmer: 'g_shotgun', shotgun_thunder: 'g_shotshort',
  rifle_taiga: 'g_pa_rifle', ar_scout: 'g_ar', ar_ural: 'g_ak', dmr_falcon: 'g_sniper2', sniper_polar: 'g_sniper', lmg_titan: 'g_bullpup',
  knife_kitchen: 'knife', bat_nails: 'batsaw', machete: 's_knife', shovel: 'shovel', fire_axe: 'axe',
  thr_frag: 'grenade', thr_molotov: 'bottle',
  med_car: 'firstaid', med_ifak: 'health', med_army: 'firstaid',
  food_stew: 'can', food_condmilk: 'canred', food_canfish: 'can', drink_water: 'bottle',
  b_battery_aa: 'battery', b_car_battery: 'battery', b_radio: 'radio', b_phone: 'phone', b_compass: 'compass', b_matches: 'matchbox',
  b_fuel: 'gascan2', b_gas: 'propane', b_planks: 'planks', b_rope: 'log', flare: 'flaregun',
  key_pharmacy: 'key', key_warehouse: 'key', key_police: 'key',
  bp_school: 'backpack', bp_tourist: 'backpack', bp_army: 'backpack', bp_raid: 'backpack', bp_duffel: 'backpack',
  v_icon: 'sign', b_pan: 'pan', b_pot: 'pot',
};

const urls = new Map<string, string>();
export const icon3d = (id: string) => urls.get(id);

const CELL = 96; // px per inventory cell in the rendered image

export function buildIcons() {
  const r = getRenderer();
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404858, 2.2));
  const key = new THREE.DirectionalLight(0xfff2e0, 2.6); key.position.set(-2, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc0ff, 1.4); rim.position.set(3, 2, -4); scene.add(rim);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  cam.position.set(0, 0, 20); cam.lookAt(0, 0, 0);

  const prevFow = FOW.uFowOn.value, prevCut = FOW.uCut.value.clone();
  FOW.uFowOn.value = 0; FOW.uCut.value.set(0, 0, 0, 0);
  const prevTarget = r.getRenderTarget();
  const prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
  const shadow = r.shadowMap.enabled; r.shadowMap.enabled = false;
  r.setClearColor(0x000000, 0);

  const cv = document.createElement('canvas'); const ctx = cv.getContext('2d')!;
  const rts = new Map<string, THREE.WebGLRenderTarget>();

  for (const it of ITEMS) {
    const pid = MAP[it.id];
    if (!pid || !hasProp(pid)) continue;
    const d = def(it.id);
    const W = d.w * CELL, H = d.h * CELL;
    const k = `${W}x${H}`;
    let rt = rts.get(k);
    if (!rt) { rt = new THREE.WebGLRenderTarget(W * 2, H * 2, { type: THREE.UnsignedByteType }); rts.set(k, rt); }

    const obj = orient(rawProp(pid)!, W >= H);
    scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const sz = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const pad = 1.06, aspect = W / H;
    let hw = (sz.x / 2) * pad, hh = (sz.y / 2) * pad;
    if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
    cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh;
    cam.position.set(c.x, c.y, box.max.z + 10); cam.near = 0.01; cam.far = sz.z + 20;
    cam.updateProjectionMatrix();

    r.setRenderTarget(rt); r.clear(); r.render(scene, cam);
    const px = new Uint8Array(rt.width * rt.height * 4);
    r.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px);
    scene.remove(obj);

    // flip, linear → sRGB, downsample 2×
    const big = new ImageData(rt.width, rt.height);
    for (let y = 0; y < rt.height; y++) {
      const src = (rt.height - 1 - y) * rt.width * 4, dst = y * rt.width * 4;
      for (let x = 0; x < rt.width * 4; x += 4) {
        big.data[dst + x] = GAMMA[px[src + x]]; big.data[dst + x + 1] = GAMMA[px[src + x + 1]]; big.data[dst + x + 2] = GAMMA[px[src + x + 2]];
        big.data[dst + x + 3] = px[src + x + 3];
      }
    }
    cv.width = rt.width; cv.height = rt.height; ctx.putImageData(big, 0, 0);
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const o = out.getContext('2d')!;
    o.imageSmoothingQuality = 'high';
    // soft dark outline so icons read on any background
    o.shadowColor = 'rgba(0,0,0,0.65)'; o.shadowBlur = 6; o.shadowOffsetY = 2;
    o.drawImage(cv, 0, 0, W, H);
    urls.set(it.id, out.toDataURL('image/png'));
  }

  for (const rt of rts.values()) rt.dispose();
  r.setRenderTarget(prevTarget); r.setClearColor(prevClear, prevAlpha); r.shadowMap.enabled = shadow;
  FOW.uFowOn.value = prevFow; FOW.uCut.value.copy(prevCut);
}

const GAMMA = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const l = i / 255;
  // sRGB encode + a little contrast lift (ACES-ish shoulder skipped)
  const s = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
  GAMMA[i] = Math.round(Math.min(1, s * 1.04) * 255);
}

/** Lay the model flat in the picture plane: longest axis horizontal (or vertical), thinnest toward the camera, then tilt a bit. */
function orient(src: THREE.Object3D, wide: boolean): THREE.Object3D {
  const inner = src.clone(true);
  inner.position.set(0, 0, 0); inner.rotation.set(0, 0, 0); inner.scale.set(1, 1, 1);
  inner.updateMatrixWorld(true);
  const sz = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3());
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  const order = [0, 1, 2].sort((a, b) => sz.getComponent(b) - sz.getComponent(a)); // largest first
  const big = axes[order[0]], mid = axes[order[1]], small = axes[order[2]].clone();
  const rx = wide ? big : mid, ry = wide ? mid : big;
  if (new THREE.Vector3().crossVectors(rx, ry).dot(small) < 0) small.negate();
  const m = new THREE.Matrix4().set(
    rx.x, rx.y, rx.z, 0,
    ry.x, ry.y, ry.z, 0,
    small.x, small.y, small.z, 0,
    0, 0, 0, 1);
  const holder = new THREE.Group();
  const mid1 = new THREE.Group(); mid1.quaternion.setFromRotationMatrix(m); mid1.add(inner);
  const tilt = new THREE.Group(); tilt.rotation.set(-0.38, 0.3, 0); tilt.add(mid1);
  holder.add(tilt);
  holder.updateMatrixWorld(true);
  return holder;
}
