import * as THREE from 'three';
import { prop, makeChar, attachWeapon, type CharInst } from './assets';
import { GROUND, WALLTEX } from './tex';
import { FOW } from './fow';
import { QUALITY, setView, type View } from './renderer';

/** The bunker behind the hub screens, plus the survivor standing in the "doll" box of the gear page. */
class HubScene implements View {
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(42, 1, 0.1, 60);
  dollScene = new THREE.Scene();
  dollCam = new THREE.PerspectiveCamera(30, 0.5, 0.1, 30);
  char: CharInst;
  doll: HTMLElement | null = null;
  gun: string | null = 'none';
  t = 0; spin = 0.35; spinV = 0;
  fire: THREE.PointLight;

  constructor() {
    const sc = this.scene;
    sc.background = new THREE.Color(0x0b0c0a);
    sc.fog = new THREE.Fog(0x0b0c0a, 9, 22);
    sc.add(new THREE.HemisphereLight(0x8090a0, 0x2a2018, 0.9));
    const lamp = new THREE.PointLight(0xffc27a, 30, 14, 1.5); lamp.position.set(0.5, 3.1, 0.5); sc.add(lamp);
    lamp.castShadow = true; lamp.shadow.mapSize.set(QUALITY.mobile ? 512 : 1024, QUALITY.mobile ? 512 : 1024); lamp.shadow.bias = -0.002;
    this.fire = new THREE.PointLight(0xff7a2a, 12, 7, 1.6); this.fire.position.set(3.2, 0.7, -1.6); sc.add(this.fire);
    const blue = new THREE.PointLight(0x5f8aff, 6, 9, 1.6); blue.position.set(-4, 2.4, -2); sc.add(blue);

    const tile = (g: () => THREE.Texture, rx: number, ry: number) => { const t = g().clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.needsUpdate = true; return t; };
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tile(GROUND.concrete, 6, 4) }));
    floor.receiveShadow = true; sc.add(floor);
    const wallMat = new THREE.MeshLambertMaterial({ map: tile(WALLTEX.concrete, 5, 1.5), color: 0x9a9488 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(14, 4), wallMat); back.position.set(0, 2, -4); back.receiveShadow = true; sc.add(back);
    const left = new THREE.Mesh(new THREE.PlaneGeometry(10, 4), wallMat); left.rotation.y = Math.PI / 2; left.position.set(-6, 2, 1); left.receiveShadow = true; sc.add(left);
    const right = left.clone(); right.rotation.y = -Math.PI / 2; right.position.x = 6; sc.add(right);
    // ceiling pipes
    const pipeMat = new THREE.MeshLambertMaterial({ color: 0x4a4e48 });
    for (let i = 0; i < 3; i++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 14, 8), pipeMat); p.rotation.z = Math.PI / 2; p.position.set(0, 3.5 - i * 0.18, -3.8 + i * 0.16); sc.add(p); }
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe0a0 })); bulb.position.copy(lamp.position); sc.add(bulb);

    const put = (id: string, fit: Parameters<typeof prop>[1], x: number, z: number, ry = 0, y = 0) => {
      const o = prop(id, fit); o.position.set(x, y, z); o.rotation.y = ry;
      o.traverse(m => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      sc.add(o); return o;
    };
    put('shelf', { h: 2.2 }, -4.6, -3.5, 0); put('shelf_s', { h: 1.9 }, -3.1, -3.55, 0);
    put('boxes', { h: 0.9 }, -5.2, -1.6, 0.4); put('crate', { h: 0.7 }, -4.9, -0.4, 0.2); put('crate', { h: 0.6 }, -4.95, -0.4, 0.9, 0.7);
    put('bunk', { h: 1.9 }, 4.6, -3.1, Math.PI); put('table', { h: 0.8 }, 1.8, -3.1, 0);
    put('radio', { h: 0.3 }, 1.5, -3.1, 0.3, 0.8); put('desklamp', { h: 0.45 }, 2.3, -3.2, -0.6, 0.8);
    put('pa_barrel', { h: 1.0 }, -2.3, -3.4, 0); put('gascan', { h: 0.45 }, -1.7, -3.5, 0.5); put('sandbag', { w: 1.6 }, 5.0, -0.6, Math.PI / 2);
    put('bonfire', { h: 0.5 }, 3.2, -1.6, 0); put('backpack', { h: 0.55 }, 2.2, -1.2, 0.8);
    put('tires', { h: 0.7 }, -3.2, -1.9, 0.3); put('rug', { w: 2.6 }, 0, 0.4, 0, 0.01);
    put('firstaid', { h: 0.25 }, -4.6, -3.4, 0, 1.12); put('can', { h: 0.18 }, -4.3, -3.4, 0, 1.12);

    // doll: same survivor as in raids, lit separately so it always reads well
    const ds = this.dollScene;
    ds.add(new THREE.HemisphereLight(0xdfe6ff, 0x30281e, 1.5));
    const key = new THREE.DirectionalLight(0xffe2b8, 2.4); key.position.set(2, 4, 3); key.castShadow = true;
    key.shadow.mapSize.set(512, 512); key.shadow.camera.left = -1.5; key.shadow.camera.right = 1.5; key.shadow.camera.top = 2.5; key.shadow.camera.bottom = -1;
    ds.add(key);
    const rim = new THREE.DirectionalLight(0x7aa0ff, 1.6); rim.position.set(-3, 2.5, -3); ds.add(rim);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(1.2, 32).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45 }));
    ground.receiveShadow = true; ds.add(ground);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.66, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8c060, transparent: true, opacity: 0.35 }));
    ring.position.y = 0.01; ds.add(ring);
    this.char = makeChar('soldier', 1.6, undefined, 'bandit');
    this.char.root.traverse(m => { if ((m as THREE.Mesh).isMesh) m.castShadow = true; });
    ds.add(this.char.root);
    this.char.play('Idle');
  }

  setGun(name: string | null) {
    if (name === this.gun) return;
    this.gun = name;
    attachWeapon(this.char, name);
    this.char.play(name && !name.startsWith('Knife') && name !== 'Shovel' ? 'Idle_Shoot' : 'Idle', { fade: 0.3 });
  }
  setDoll(el: HTMLElement | null) {
    this.doll = el;
    if (!el) return;
    let sx = 0, last = 0;
    el.addEventListener('pointerdown', e => { sx = e.clientX; last = performance.now(); el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e => {
      if (!el.hasPointerCapture(e.pointerId)) return;
      const dx = e.clientX - sx; sx = e.clientX;
      const now = performance.now(); this.spin += dx * 0.015; this.spinV = (dx * 0.015) / Math.max(1, now - last) * 16; last = now;
    });
  }

  frame(dt: number, r: THREE.WebGLRenderer) {
    this.t += dt;
    FOW.uFowOn.value = 0; FOW.uCut.value.set(0, 0, 0, 0);
    const w = innerWidth, h = innerHeight;
    // slow drifting camera
    const a = Math.sin(this.t * 0.12) * 0.25;
    this.cam.aspect = w / h; this.cam.fov = w / h < 1 ? 60 : 42; this.cam.updateProjectionMatrix();
    this.cam.position.set(Math.sin(a) * 7.5, 3.1 + Math.sin(this.t * 0.2) * 0.1, 6.5 + Math.cos(a) * 1.5);
    this.cam.lookAt(0, 1.1, -1.5);
    this.fire.intensity = 10 + Math.sin(this.t * 13) * 2 + Math.sin(this.t * 7.3) * 2;

    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    r.render(this.scene, this.cam);

    const el = this.doll;
    if (el && el.isConnected) {
      const rc = el.getBoundingClientRect();
      if (rc.width > 20 && rc.height > 40) {
        this.char.mixer.update(dt);
        this.spinV *= Math.pow(0.05, dt); this.spin += this.spinV;
        if (Math.abs(this.spinV) < 0.002) this.spin += (0.35 + Math.sin(this.t * 0.4) * 0.25 - this.spin) * Math.min(1, dt * 0.4);
        this.char.root.rotation.y = this.spin;
        const y = h - rc.bottom;
        r.setScissorTest(true); r.setScissor(rc.left, y, rc.width, rc.height); r.setViewport(rc.left, y, rc.width, rc.height);
        this.dollCam.aspect = rc.width / rc.height;
        const fitH = 2.1, fitW = 1.5 / this.dollCam.aspect;
        const span = Math.max(fitH, fitW);
        const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(this.dollCam.fov / 2));
        this.dollCam.position.set(0, 1.25, dist); this.dollCam.lookAt(0, 0.85, 0); this.dollCam.updateProjectionMatrix();
        const auto = r.autoClear; r.autoClear = false; r.clearDepth();
        r.render(this.dollScene, this.dollCam);
        r.autoClear = auto;
        r.setScissorTest(false); r.setViewport(0, 0, w, h);
      }
    }
  }
}

let hub: HubScene | null = null;
export function hubScene(): HubScene { return (hub ??= new HubScene()); }
export function showHubScene() { setView(hubScene(), QUALITY.mobile ? 30 : 60); }
