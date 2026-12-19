import * as THREE from 'three';

/**
 * Fog of war + see-through cut-out shared by every lit material.
 * - uFowTex: top-down visibility mask (white = currently visible) covering uFowRect (minX, minZ, size) in world units.
 * - Unseen fragments are darkened and desaturated by uFowDark.
 * - Materials patched with cut=true are dithered away inside a screen circle around the player when they are
 *   between the camera and the player (walls, trees, tall props).
 */
export const FOW = {
  uFowTex: { value: null as THREE.Texture | null },
  uFowRect: { value: new THREE.Vector3(0, 0, 1) },
  uFowDark: { value: 0.35 },
  uFowOn: { value: 0 },
  uCut: { value: new THREE.Vector4(0, 0, 0, 0) }, // screen x, y (px), radius px, player view depth
  uTime: { value: 0 },
};

const VERT_HEAD = 'varying vec3 vFowW;\n';
const VERT_BODY = `
  {
    vec4 fowP = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      fowP = instanceMatrix * fowP;
    #endif
    vFowW = (modelMatrix * fowP).xyz;
  }
`;
const FRAG_HEAD = `
varying vec3 vFowW;
uniform sampler2D uFowTex; uniform vec3 uFowRect; uniform float uFowDark; uniform float uFowOn; uniform vec4 uCut;
float fowVis() {
  vec2 uv = (vFowW.xz - uFowRect.xy) / uFowRect.z; uv.y = 1.0 - uv.y;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  vec2 px = vec2(1.0 / 256.0);
  float v = texture2D(uFowTex, uv).r * 0.4;
  v += texture2D(uFowTex, uv + vec2(px.x, 0.0)).r * 0.15 + texture2D(uFowTex, uv - vec2(px.x, 0.0)).r * 0.15;
  v += texture2D(uFowTex, uv + vec2(0.0, px.y)).r * 0.15 + texture2D(uFowTex, uv - vec2(0.0, px.y)).r * 0.15;
  return v;
}
`;
const FRAG_CUT = `
  #ifdef FOW_CUT
  if (uCut.z > 0.0 && vFowW.y > 0.2) {
    float dd = length(gl_FragCoord.xy - uCut.xy) / uCut.z;
    float depth = gl_FragCoord.z / gl_FragCoord.w;
    if (dd < 1.0 && depth < uCut.w) {
      // ordered dither for a soft edge
      vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
      float th = (mod(q.x * 2.0 + q.y * 3.0, 4.0) + 0.5) / 4.0;
      float k = smoothstep(1.0, 0.55, dd);
      if (k > th * 0.9) discard;
    }
  }
  #endif
`;
const FRAG_TAIL = `
  if (uFowOn > 0.5) {
    float fv = fowVis();
    vec3 c = gl_FragColor.rgb;
    float g = dot(c, vec3(0.3, 0.59, 0.11));
    vec3 dark = mix(vec3(g), c, 0.35) * uFowDark;
    gl_FragColor.rgb = mix(dark, c, fv);
  }
`;

export function patchMaterial(m: THREE.Material, opts: { cut: boolean }) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, FOW);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_BODY);
    sh.fragmentShader = (opts.cut ? '#define FOW_CUT\n' : '') + FRAG_HEAD + sh.fragmentShader
      .replace('void main() {', 'void main() {\n' + FRAG_CUT)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + FRAG_TAIL);
  };
  m.customProgramCacheKey = () => 'fow' + (opts.cut ? 'c' : '');
}

/** Renders the visibility polygon (a triangle fan around the player) into a small top-down texture. */
export class VisMask {
  rt = new THREE.WebGLRenderTarget(256, 256, { depthBuffer: false });
  scene = new THREE.Scene();
  cam: THREE.OrthographicCamera;
  geo: THREE.BufferGeometry;
  pos: Float32Array;
  size: number;
  constructor(public rays: number, size = 40) {
    this.size = size;
    this.cam = new THREE.OrthographicCamera(0, size, 0, -size, -10, 10);
    this.pos = new Float32Array((rays + 1) * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const idx: number[] = [];
    for (let i = 0; i < rays; i++) idx.push(0, 1 + i, 1 + ((i + 1) % rays));
    this.geo.setIndex(idx);
    const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.scene.background = new THREE.Color(0);
    this.rt.texture.minFilter = THREE.LinearFilter; this.rt.texture.magFilter = THREE.LinearFilter;
    FOW.uFowTex.value = this.rt.texture;
  }
  /** cx, cz: player world pos; dist[i]: ray length in world units for angle i/rays*2PI */
  update(renderer: THREE.WebGLRenderer, cx: number, cz: number, dist: Float32Array) {
    const s = this.size;
    const minX = Math.floor(cx - s / 2), minZ = Math.floor(cz - s / 2);
    const p = this.pos;
    p[0] = cx - minX; p[1] = 0; p[2] = cz - minZ;
    for (let i = 0; i < this.rays; i++) {
      const a = (i / this.rays) * Math.PI * 2;
      p[3 + i * 3] = cx - minX + Math.cos(a) * dist[i];
      p[4 + i * 3] = 0;
      p[5 + i * 3] = cz - minZ + Math.sin(a) * dist[i];
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    // ortho camera: x in [0,s] -> u, z in [0,s] -> v  (top = z 0)
    // up = -Z: camera right = +X world, camera up = -Z world  →  texture v = 1 - z/s
    this.cam.left = 0; this.cam.right = s; this.cam.top = 0; this.cam.bottom = -s;
    this.cam.position.set(0, 5, 0);
    this.cam.up.set(0, 0, -1);
    this.cam.lookAt(0, 0, 0);
    this.cam.updateProjectionMatrix();
    FOW.uFowRect.value.set(minX, minZ, s);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prev);
  }
}
