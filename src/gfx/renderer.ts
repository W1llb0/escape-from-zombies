import * as THREE from 'three';

/** One WebGL renderer for the whole app. Views (hub backdrop, raid) take turns drawing into it. */
export interface View { frame(dt: number, r: THREE.WebGLRenderer): void; resize?(w: number, h: number): void }

const mobile = matchMedia('(pointer: coarse)').matches;
export const QUALITY = {
  mobile,
  dpr: Math.min(mobile ? 2 : 2, window.devicePixelRatio || 1),
  shadow: mobile ? 1024 : 2048,
};

let renderer: THREE.WebGLRenderer | null = null;
let view: View | null = null;
let last = 0;
let fpsCap = 60;

export function getRenderer(): THREE.WebGLRenderer {
  if (renderer) return renderer;
  const host = document.getElementById('game')!;
  renderer = new THREE.WebGLRenderer({ antialias: !mobile || QUALITY.dpr < 2, powerPreference: 'high-performance', alpha: false, stencil: false });
  renderer.setPixelRatio(QUALITY.dpr);
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.append(renderer.domElement);
  const onResize = () => { renderer!.setSize(innerWidth, innerHeight); view?.resize?.(innerWidth, innerHeight); };
  addEventListener('resize', onResize);
  addEventListener('orientationchange', () => setTimeout(onResize, 300));
  const loop = (t: number) => {
    requestAnimationFrame(loop);
    if (!view) return;
    const dtms = t - last;
    if (dtms < 1000 / fpsCap - 2) return;
    const dt = Math.min(0.05, dtms / 1000);
    last = t;
    view.frame(dt, renderer!);
  };
  requestAnimationFrame(loop);
  if (import.meta.env.DEV) (window as any).__r = renderer;
  return renderer;
}

export function setView(v: View | null, cap = 60) {
  view = v; fpsCap = cap;
  const r = getRenderer();
  r.domElement.style.visibility = v ? 'visible' : 'hidden';
  if (v) v.resize?.(innerWidth, innerHeight);
}
export const currentView = () => view;
