// Cometas distantes da Quebra (fase.comets no timeline.json). Só luz, na esfera do céu (infinitamente longe).
// Poucos, difusos e quase parados: uma cabeleira sem núcleo nítido e uma cauda larga de pó azulado, mais uma
// cauda de iões fina e direita. As caudas apontam todas para longe do mesmo ponto (o sol, abaixo do horizonte),
// como num vento sideral. Derivam uns poucos graus durante a fase; aparecem e apagam-se em dezenas de segundos.
// Não há riscos, clarões nem impactos.
import * as THREE from 'three';
import { NOISE } from '../shaderlib.js';
import { direction } from '../timeline.js';

const VERT = /* glsl */ `
attribute vec4 aA;   // direção inicial (xyz), comprimento da cauda (rad)
attribute vec4 aB;   // deriva total durante a fase (xyz, vetor tangente em rad), semente
attribute vec4 aC;   // direção da cauda no início (xyz), brilho
uniform float uDrift;     // 0..1 ao longo da fase
varying vec2 vQ; varying vec3 vInfo; varying float vUp;
void main() {
  vec3 c = normalize(aA.xyz + aB.xyz * uDrift);
  vec3 T = normalize(aC.xyz - c * dot(aC.xyz, c));
  vec3 N = cross(c, T);
  // O retângulo vai de um pouco atrás da cabeça até ao fim da cauda.
  vec2 q = vec2(position.x * 1.2 - 0.2, position.y * 0.95);
  vec3 dir = normalize(c + (T * q.x + N * q.y) * aA.w);
  vQ = q; vInfo = vec3(aC.w, aB.w, aA.w); vUp = dir.y;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}`;
const FRAG = /* glsl */ `
${NOISE}
uniform float uFade; uniform float uSlow; uniform float uGain; uniform float uBass;
varying vec2 vQ; varying vec3 vInfo; varying float vUp;
void main() {
  float x = vQ.x, y = vQ.y, seed = vInfo.y;
  float r = length(vQ);
  // Cabeleira: mancha macia, sem ponto duro no meio.
  float coma = 0.36 * exp(-r * r / 0.0022) + 0.26 * exp(-r / 0.06);
  float behind = smoothstep(-0.02, 0.06, x);
  // Cauda de pó: larga, abre em leque e curva um pouco; fiapos muito leves ao comprido.
  float yd = y + 0.10 * x * x;
  float w = 0.03 + 0.34 * x;
  float streak = 0.8 + 0.4 * (fbm(vec2(yd / w * 1.6 + seed * 20.0, x * 1.5 - uSlow * 0.03 + seed * 7.0)) - 0.5);
  float dust = exp(-(yd * yd) / (w * w)) * exp(-x * 1.7) * pow(0.03 / w, 0.4) * streak;
  // Cauda de iões: fina, direita, mais azul, ligeiramente afastada da de pó.
  float yi = y - 0.07 * x;
  float wi = 0.009 + 0.04 * x;
  float ion = exp(-(yi * yi) / (wi * wi)) * exp(-x * 1.5) * 0.55;
  float end = 1.0 - smoothstep(0.7, 1.0, x);
  vec3 col = vec3(0.80, 0.88, 1.0) * coma
           + (vec3(0.50, 0.66, 1.0) * dust * 0.75 + vec3(0.22, 0.42, 1.0) * ion * 0.28) * behind * end;
  // A atmosfera come-os perto do horizonte; respiram muito de leve com os graves.
  col *= vInfo.x * uFade * uGain * smoothstep(0.03, 0.25, vUp) * (0.94 + 0.12 * uBass);
  if (max(col.r, max(col.g, col.b)) < 0.0015) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rad = THREE.MathUtils.degToRad;

export class Comets {
  constructor({ shared, timeline }) {
    this.group = new THREE.Group();
    const phase = timeline.phases.find((p) => p.comets);
    this.cfg = phase?.comets || null;
    if (!this.cfg) return;
    const c = this.cfg;
    this.t0 = c.appear?.[0] ?? phase.start + 2; this.t1 = c.appear?.[1] ?? phase.start + 20;
    this.t2 = c.vanish?.[0] ?? phase.end - 6; this.t3 = c.vanish?.[1] ?? phase.end + 8;
    const sun = new THREE.Vector3(...direction(c.sun?.[0] ?? 200, c.sun?.[1] ?? -35));
    const A = [], B = [], C = [];
    c.list.forEach((k, i) => {
      const d = new THREE.Vector3(...direction(k.az, k.el));
      const d2 = new THREE.Vector3(...direction(k.az + (k.drift?.[0] ?? 0), k.el + (k.drift?.[1] ?? 0)));
      const tail = d.clone().sub(sun).normalize();   // para longe do sol
      A.push(d.x, d.y, d.z, rad(k.tail ?? 16));
      B.push(d2.x - d.x, d2.y - d.y, d2.z - d.z, (i * 0.37 + 0.11) % 1);
      C.push(tail.x, tail.y, tail.z, k.gain ?? 1);
    });
    const g = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1, 12, 6); plane.translate(0.5, 0, 0);
    g.setAttribute('position', plane.attributes.position); g.setIndex(plane.index);
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    g.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(C), 4));
    g.instanceCount = c.list.length;
    this.uniforms = { uDrift: { value: 0 }, uFade: { value: 0 }, uSlow: shared.uRealTime, uGain: { value: c.gain ?? 1 }, uBass: shared.uBass };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
    this.group.add(this.mesh);
  }
  update({ t }) {
    if (!this.cfg) return;
    const fade = smooth(this.t0, this.t1, t) * (1 - smooth(this.t2, this.t3, t));
    this.mesh.visible = fade > 0.002;
    this.uniforms.uFade.value = fade;
    this.uniforms.uDrift.value = (t - this.t0) / (this.t3 - this.t0);
  }
}
