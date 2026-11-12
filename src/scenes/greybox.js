// Greybox das fases que ainda não têm aspeto final (F4: monólitos, ondas de pedra, portal de fogo, arcos
// vermelhos), para a cronologia, os ataques e o olhar já se poderem ver e afinar no Quest. Cada fase será
// substituída por um scenes/<fase>.js próprio. Também aqui os dois cubos de teste da F1 (?debug ou ?greybox):
// um pisca em cada ataque dos graves, o outro responde ao olhar (u_point).
import * as THREE from 'three';
import { NOISE, FOG, GAZE, LIGHTING, FAMILY_DEFINES, BUMP, ROCK } from '../shaderlib.js';

const VERT = /* glsl */ `
varying vec3 vWorld; varying vec3 vNormal; varying vec3 vLocal;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz; vLocal = position; vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */ `
${NOISE}
${BUMP}
${ROCK}
${FAMILY_DEFINES}
${FOG}
${GAZE}
${LIGHTING}
uniform vec3 uAlbedo; uniform vec3 uEmissive; uniform float uGlow; uniform int uFamily; uniform float uCrack; uniform vec3 uCentre;
varying vec3 vWorld; varying vec3 vNormal; varying vec3 vLocal;
void main() {
  vec3 n = normalize(vNormal);
  RockSample rk = rockSurface(vWorld, n, uAlbedo, vWorld.y);
  vec3 col = lightAt(vWorld, rk.n, rk.albedo, 0.2) * (1.0 - 0.4 * rk.cavity);
  float touch = uFamily >= 0 ? gazeTouch(uCentre) * familyPresent(uFamily) * respond(uFamily, PR_LIGHT) : 0.0;
  // Fendas (Voronoi) que acendem por dentro, ou o objeto inteiro quando uCrack = 0.
  vec2 uv = abs(n.y) > 0.5 ? vWorld.xz : (abs(n.x) > abs(n.z) ? vWorld.zy : vWorld.xy);
  float crack = 1.0 - smoothstep(0.0, 0.05, voronoiEdge(uv * 0.7 + fbm(uv * 0.5) * 1.5));
  float mask = mix(1.0, crack, uCrack);
  col += uEmissive * mask * (uGlow + 2.0 * touch);
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function material(shared, { albedo, emissive, family = -1, crack = 1 }) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uAlbedo: { value: new THREE.Color(albedo) }, uEmissive: { value: new THREE.Color(emissive) },
      uGlow: { value: 0 }, uFamily: { value: family }, uCrack: { value: crack }, uCentre: { value: new THREE.Vector3() } },
    vertexShader: VERT, fragmentShader: FRAG,
  });
}

export class GreyboxScene {
  constructor({ shared, timeline }) {
    this.timeline = timeline; this.shared = shared;
    this.group = new THREE.Group();
    this.items = [];
    const at = (t) => -timeline.travelled(t);
    const add = (phase, mesh, opts = {}) => {
      mesh.material.uniforms.uCentre.value.copy(mesh.position).add(new THREE.Vector3(0, opts.centreY ?? 0, 0));
      this.group.add(mesh);
      const item = { phase, mesh, glow: 0, ...opts };
      this.items.push(item);
      return item;
    };
    // Monólitos: já têm cena própria (scenes/monolitos.js).
    // Ondas de pedra: arcos curvos sobre o caminho.
    for (const [i, t] of [180, 192, 204].entries()) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(13, 1.8, 10, 40, Math.PI), material(shared, { albedo: '#C8783A', emissive: '#F3D9A4', family: 4 }));
      m.position.set((i - 1) * 4, -2, at(t)); m.rotation.y = 0.3 * (i - 1);
      add('ondas', m, { centreY: 10 });
    }
    // Portal de fogo: anel que cresce a cada ataque.
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 0.35, 12, 64), material(shared, { albedo: '#1A1010', emissive: '#FF5A1F', family: 5, crack: 0 }));
    ring.position.set(0, 5, at(299));
    this.fire = add('fogo', ring, { centreY: 0 });
    // Arcos vermelhos: pares de pilares; pares e ímpares acendem alternadamente.
    this.gates = [];
    for (let t = 304, k = 0; t < 388; t += 7, ++k) {
      const g = new THREE.Group();
      const mat = material(shared, { albedo: '#2A2024', emissive: '#D2261E', family: 6, crack: 0.6 });
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 12, 1.6), mat);
        p.position.set(side * 4.5, 5, 0);
        g.add(p);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(11, 1.4, 1.6), mat);
      lintel.position.set(0, 11.5, 0); g.add(lintel);
      g.position.set(0, 0, at(t));
      mat.uniforms.uCentre.value.set(0, 6, at(t));
      this.group.add(g);
      const item = { phase: 'arcos', mesh: g, mat, glow: 0, parity: k % 2 };
      this.items.push(item); this.gates.push(item);
    }
    this.beatCount = 0;
  }
  onBeat(beat, t) {
    if (!beat.visual) return;
    ++this.beatCount;
    const id = this.timeline.phase(t).id;
    if (id === 'fogo') this.fire.glow = 1;
    if (id === 'arcos') for (const g of this.gates) if (g.parity === this.beatCount % 2) g.glow = 1;
  }
  update({ t, dt }) {
    const p = this.timeline.phase(t);
    const decay = Math.exp(-dt / 0.6 * 3);
    for (const it of this.items) {
      const ph = this.timeline.byId(it.phase);
      it.mesh.visible = t > ph.start - 12 && t < ph.end + 8;
      it.glow *= decay;
      const mat = it.mat || it.mesh.material;
      mat.uniforms.uGlow.value = 0.05 + it.glow * (p.id === it.phase ? 1.4 : 0.3);
    }
    // O anel de fogo incha a cada ataque.
    this.fire.mesh.scale.setScalar(1 + 0.08 * this.fire.glow);
  }
}

// Cubos de teste da F1, presos ao dolly 4 m à frente.
export class DebugCubes {
  constructor({ shared }) {
    this.group = new THREE.Group();
    this.beatCube = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), material(shared, { albedo: '#404040', emissive: '#FFFFFF', crack: 0 }));
    this.beatCube.position.set(-1.1, 1.3, -4);
    this.gazeCube = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), material(shared, { albedo: '#404040', emissive: '#40C0FF', family: 2, crack: 0 }));
    this.gazeCube.position.set(1.1, 1.3, -4);
    this.group.add(this.beatCube, this.gazeCube);
    this.flash = 0;
  }
  onBeat(beat) { if (beat.visual) this.flash = 1; }
  update({ dt, attention }) {
    this.flash *= Math.exp(-dt / 0.12);
    this.beatCube.material.uniforms.uGlow.value = this.flash * 2.5;
    // O cubo do olhar lê u_point no shader (uCentre) e acende também pela atenção calculada em JS.
    this.gazeCube.getWorldPosition(this.gazeCube.material.uniforms.uCentre.value);
    this.gazeCube.material.uniforms.uGlow.value = 0.05 + 1.2 * attention;
    this.gazeCube.rotation.y += dt * 0.3;
  }
  get gazeWorld() { const v = new THREE.Vector3(); this.gazeCube.getWorldPosition(v); return [v.x, v.y, v.z]; }
}
