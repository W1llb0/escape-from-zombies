import * as THREE from 'three';
import { loadAssets, prop, propIds, makeChar, CHAR_IDS, attachWeapon, GUN_MESHES } from '../gfx/assets';
const mode = new URLSearchParams(location.search).get('m') ?? 'props';
const r = new THREE.WebGLRenderer({ antialias: true });
r.setPixelRatio(devicePixelRatio); r.setSize(innerWidth, innerHeight); document.body.prepend(r.domElement);
const sc = new THREE.Scene(); sc.background = new THREE.Color(0x3a4048);
sc.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(3, 8, 5); sc.add(dl);
const cam = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 500);
const labels: [THREE.Vector3, HTMLElement][] = [];
const label = (t: string, p: THREE.Vector3) => { const d = document.createElement('div'); d.textContent = t; document.getElementById('l')!.append(d); labels.push([p, d]); };
const mixers: THREE.AnimationMixer[] = [];
loadAssets().then(() => {
  if (mode === 'props') {
    const ids = propIds(); const cols = 16;
    ids.forEach((id, i) => {
      const o = prop(id, { max: 1.6 }); const x = (i % cols) * 2.2, z = Math.floor(i / cols) * 2.6;
      o.position.set(x, 0, z); sc.add(o); label(id, new THREE.Vector3(x, 0, z + 1.1));
      const raw = prop(id, { h: 0 } as any); void raw;
    });
    const g = new THREE.GridHelper(80, 80, 0x666666, 0x444444); g.position.set(15, 0, 12); sc.add(g);
    cam.position.set(16.5, 34, 40); cam.lookAt(16.5, 0, 12);
  } else {
    CHAR_IDS.forEach((id, i) => {
      const c = makeChar(id, 1.6, undefined, 'bandit'); const x = i * 1.6;
      c.root.position.set(x, 0, 0); sc.add(c.root); mixers.push(c.mixer);
      const anim = new URLSearchParams(location.search).get('a') ?? 'Idle_Shoot';
      c.play(anim);
      attachWeapon(c, new URLSearchParams(location.search).get('w') ?? 'AK');
      c.root.rotation.y = Math.PI / 2;
      label(id + ' ' + [...c.actions.keys()].length, new THREE.Vector3(x, 0, 0.8));
    });
    cam.position.set(7.2, 9, 6.5); cam.lookAt(7.2, 0.5, 0);
    void GUN_MESHES;
  }
});
const clock = new THREE.Clock();
r.setAnimationLoop(() => {
  const dt = clock.getDelta(); mixers.forEach(m => m.update(dt));
  r.render(sc, cam);
  for (const [p, d] of labels) { const v = p.clone().project(cam); d.style.left = (v.x + 1) / 2 * innerWidth + 'px'; d.style.top = (1 - v.y) / 2 * innerHeight + 'px'; }
});
