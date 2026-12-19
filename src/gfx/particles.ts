import * as THREE from 'three';

/** Cheap CPU particle system: one THREE.Points draw call per blending mode. */
export interface PSpawn {
  x: number; y: number; z: number; vx?: number; vy?: number; vz?: number;
  life: number; size: number; size1?: number; color: number; alpha?: number; alpha1?: number; drag?: number; grav?: number;
}

export class Particles {
  points: THREE.Points;
  max: number; n = 0;
  pos: Float32Array; col: Float32Array; siz: Float32Array;
  vel: Float32Array; life: Float32Array; life0: Float32Array; s0: Float32Array; s1: Float32Array; a0: Float32Array; a1: Float32Array; drag: Float32Array; grav: Float32Array;
  rgb: Float32Array;
  constructor(max: number, tex: THREE.Texture, additive: boolean) {
    this.max = max;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.siz = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.life0 = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max); this.a1 = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.rgb = new Float32Array(max * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('psize', new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: 400 } },
      vertexShader: `attribute vec4 pcolor; attribute float psize; varying vec4 vC; uniform float scale;
        void main(){ vC = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = psize * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC.rgb * t.rgb, vC.a * t.a); if (gl_FragColor.a < 0.01) discard; }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 20 : 10;
  }
  spawn(p: PSpawn) {
    let i = this.n;
    if (i >= this.max) { i = Math.floor(Math.random() * this.max); } else this.n++;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = p.vx ?? 0; this.vel[i * 3 + 1] = p.vy ?? 0; this.vel[i * 3 + 2] = p.vz ?? 0;
    this.life[i] = this.life0[i] = p.life; this.s0[i] = p.size; this.s1[i] = p.size1 ?? p.size;
    this.a0[i] = p.alpha ?? 1; this.a1[i] = p.alpha1 ?? 0; this.drag[i] = p.drag ?? 0; this.grav[i] = p.grav ?? 0;
    const c = new THREE.Color(p.color);
    this.rgb[i * 3] = c.r; this.rgb[i * 3 + 1] = c.g; this.rgb[i * 3 + 2] = c.b;
  }
  update(dt: number) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); continue; }
      const k = 1 - this.life[i] / this.life0[i];
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 2] *= d; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.3; }
      this.siz[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      this.col[i * 4] = this.rgb[i * 3]; this.col[i * 4 + 1] = this.rgb[i * 3 + 1]; this.col[i * 4 + 2] = this.rgb[i * 3 + 2];
      this.col[i * 4 + 3] = this.a0[i] + (this.a1[i] - this.a0[i]) * k;
      i++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.pcolor as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.psize as THREE.BufferAttribute).needsUpdate = true;
  }
  private kill(i: number) {
    const j = --this.n;
    if (i === j) return;
    const cp = (a: Float32Array, w: number) => { for (let k = 0; k < w; k++) a[i * w + k] = a[j * w + k]; };
    cp(this.pos, 3); cp(this.vel, 3); cp(this.rgb, 3); cp(this.col, 4);
    for (const a of [this.life, this.life0, this.s0, this.s1, this.a0, this.a1, this.drag, this.grav, this.siz]) a[i] = a[j];
  }
  setScale(h: number, fovDeg: number) { (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = h / (2 * Math.tan((fovDeg * Math.PI) / 360)); }
}
