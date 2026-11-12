// Campo de monólitos (1:45–2:50): pedras erguidas de vários tamanhos, inclinadas, partidas, caídas e meio
// enterradas, em grupos e sozinhas, ao longo do caminho. Momentos: um círculo de pedras que se atravessa
// (≈2:15) e um par alto que faz de porta sobre o caminho (≈2:30). Cada ataque dos graves acende as fendas de
// uma pedra à frente; o olhar acende as fendas onde se olha. Uma só malha (um desenho).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, FOG, GAZE, LIGHTING, FAMILY_DEFINES, BUMP, ROCK } from '../shaderlib.js';
import { slab } from './portal.js';
import { duneHeight } from '../dunes.js';

const VERT = /* glsl */ `
attribute float aId;
varying vec3 vWorld; varying vec3 vNormal; varying float vId; varying float vBase;
attribute float aBase;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz; vNormal = normalize(mat3(modelMatrix) * normal); vId = aId; vBase = aBase;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */ `
${NOISE}
${FAMILY_DEFINES}
${FOG}
${GAZE}
${LIGHTING}
${BUMP}
${ROCK}
uniform vec3 uVeinColor; uniform vec4 uLit; uniform float uBeatGain;
varying vec3 vWorld; varying vec3 vNormal; varying float vId; varying float vBase;
void main() {
  vec3 n = normalize(vNormal);
  float hue = fract(sin(vId * 12.9898) * 43758.5453);
  vec3 base = mix(vec3(0.3, 0.2, 0.14), vec3(0.22, 0.18, 0.15), hue);
  RockSample r = rockSurface(vWorld, n, base, vWorld.y - vBase);
  vec3 col = lightAt(vWorld, r.n, r.albedo, 0.15) * (1.0 - 0.35 * r.cavity);
  // Fendas finas que acendem por dentro: com o ataque (a pedra uLit.x ou uLit.z) e com o olhar.
  vec3 an = abs(n);
  vec2 uv = an.y > max(an.x, an.z) ? vWorld.xz : (an.x > an.z ? vWorld.zy : vWorld.xy);
  vec2 q = uv * vec2(0.5, 0.28) + vec2(fbm(uv * 0.3), fbm(uv * 0.3 + 3.0)) * 1.6;
  float vein = (1.0 - smoothstep(0.0, 0.016, voronoiEdge(q))) * smoothstep(0.45, 0.7, fbm(uv * 0.25 + hue * 9.0)) * smoothstep(0.3, 0.55, vnoise(uv * 2.5));
  float beat = (abs(vId - uLit.x) < 0.5 ? uLit.y : 0.0) + (abs(vId - uLit.z) < 0.5 ? uLit.w : 0.0);
  float touch = gazeTouch(vWorld) * familyPresent(FAM_MONOLITOS) * respond(FAM_MONOLITOS, PR_LIGHT);
  col += uVeinColor * vein * (0.015 + 1.6 * beat * uBeatGain + 1.1 * touch);
  // Um pouco de calor a subir da fenda acesa para a pedra à volta.
  col += uVeinColor * r.albedo * 2.0 * beat * uBeatGain * (0.4 + 0.6 * fbm(uv * 1.5));
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class MonolithField {
  constructor({ shared, timeline }) {
    this.timeline = timeline;
    this.phase = timeline.byId('monolitos');
    this.group = new THREE.Group();
    let seed = 90210;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const at = (t) => -timeline.travelled(t);
    const stones = [];
    const parts = [];
    const add = (geo, { x, z, sink = 1.5, yaw = 0, tiltX = 0, tiltZ = 0, lying = false, big = false }) => {
      const id = stones.length;
      const g = geo;
      if (lying) { g.rotateZ(Math.PI / 2 + (rnd() - 0.5) * 0.2); }
      g.rotateX(tiltX); g.rotateZ(tiltZ); g.rotateY(yaw);
      g.computeBoundingBox();
      // Pousada no ponto mais baixo do chão debaixo dela (não fica a flutuar numa encosta).
      const bb = g.boundingBox, r = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.5;
      let ground = Infinity;
      for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) ground = Math.min(ground, duneHeight(x + dx, z + dz));
      g.translate(x, ground - bb.min.y - sink, z);
      const n = g.attributes.position.count;
      g.setAttribute('aId', new THREE.BufferAttribute(new Float32Array(n).fill(id), 1));
      g.setAttribute('aBase', new THREE.BufferAttribute(new Float32Array(n).fill(ground), 1));
      g.computeBoundingBox();
      const c = new THREE.Vector3(); g.boundingBox.getCenter(c);
      stones.push({ id, centre: c, top: g.boundingBox.max.y, big });
      g.deleteAttribute('uv');
      parts.push(g);
    };
    const t0 = this.phase.start + 1, t1 = this.phase.end - 2;
    // Pedras soltas e grupos ao longo do caminho, mais densas no meio da fase.
    for (let i = 0; i < 44; ++i) {
      const t = t0 + (t1 - t0) * (i + rnd()) / 44;
      const side = rnd() < 0.5 ? -1 : 1;
      const x = side * (5.5 + Math.pow(rnd(), 1.6) * 60);
      const z = at(t) + (rnd() - 0.5) * 6;
      const near = Math.abs(x) < 16;
      const h = near ? 3 + rnd() * 9 : 5 + Math.pow(rnd(), 0.8) * 18;
      const w = 1.2 + rnd() * 2.8 * (h / 14 + 0.4), d = 0.9 + rnd() * 1.6;
      const lying = rnd() < 0.14;
      add(slab(w, lying ? Math.max(h * 0.7, 4) : h, d, rnd), { x, z, yaw: rnd() * Math.PI, tiltX: (rnd() - 0.5) * 0.3, tiltZ: (rnd() - 0.5) * 0.35, lying, sink: lying ? 0.4 + rnd() * 0.5 : 0.8 + rnd() * 2.5, big: h > 12 });
      // Às vezes, uma ou duas pedras mais pequenas encostadas.
      if (rnd() < 0.35) for (let k = 0; k < 1 + Math.floor(rnd() * 2); ++k) {
        const hx = 1.5 + rnd() * 4;
        add(slab(0.8 + rnd() * 1.4, hx, 0.6 + rnd(), rnd), { x: x + (rnd() - 0.5) * 7, z: z + (rnd() - 0.5) * 7, yaw: rnd() * Math.PI, tiltX: (rnd() - 0.5) * 0.5, tiltZ: (rnd() - 0.5) * 0.6, sink: 0.5 + rnd() });
      }
    }
    // Círculo de pedras: o caminho atravessa-o pelo meio.
    const ringZ = at(134), R = 15;
    for (let k = 0; k < 9; ++k) {
      const a = (k + 0.5) / 9 * Math.PI * 2;
      const x = Math.sin(a) * R, z = ringZ + Math.cos(a) * R;
      if (Math.abs(x) < 4) continue;
      const h = 7 + rnd() * 5;
      add(slab(2.2 + rnd(), h, 1.3, rnd), { x, z, yaw: -a + Math.PI / 2, tiltX: (rnd() - 0.5) * 0.12, tiltZ: (rnd() - 0.5) * 0.12, sink: 1, big: true });
    }
    // Porta: duas pedras altas de cada lado do caminho, uma ligeiramente inclinada para a outra.
    const gateZ = at(152);
    add(slab(2.6, 19, 1.8, rnd), { x: -4.6, z: gateZ, yaw: 0.05, tiltZ: -0.06, sink: 1.5, big: true });
    add(slab(2.4, 17, 1.7, rnd), { x: 4.8, z: gateZ - 0.6, yaw: -0.08, tiltZ: 0.1, sink: 1.5, big: true });
    const geo = mergeGeometries(parts);
    geo.computeVertexNormals();
    this.uniforms = { ...shared, uVeinColor: { value: new THREE.Color('#FF9A48') }, uLit: { value: new THREE.Vector4(-1, 0, -1, 0) }, uBeatGain: { value: 1 } };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG }));
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.stones = stones;
    // As pedras grandes perto do caminho contam para o olhar (família monólitos).
    this.attentionStones = stones.filter((s) => s.big && Math.abs(s.centre.x) < 30);
    this.cameraZ = 0;
  }
  onBeat(beat, t) {
    if (!beat.visual || this.timeline.phase(t).id !== 'monolitos') return;
    // Acende uma pedra à frente (5 a 70 m), diferente da última.
    const ahead = this.stones.filter((s) => s.centre.z < this.cameraZ - 5 && s.centre.z > this.cameraZ - 70 && s.id !== this.uniforms.uLit.value.x);
    if (!ahead.length) return;
    const s = ahead[Math.floor(Math.random() * ahead.length)];
    const u = this.uniforms.uLit.value;
    u.z = u.x; u.w = u.y; u.x = s.id; u.y = 1;
  }
  update({ t, dt, cameraZ }) {
    this.cameraZ = cameraZ;
    this.group.visible = t > this.phase.start - 6 && t < this.phase.end + 10;
    const u = this.uniforms.uLit.value, k = Math.exp(-dt * 3.2);
    u.y *= k; u.w *= k;
  }
}
