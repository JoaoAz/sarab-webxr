// Campo de pedras erguidas: de 1:45 até ao amanhecer, com densidade por fase (cheio nos monólitos e nos
// antigos arcos, ralo na quebra). Centenas de pilares de vários tamanhos, inclinados, partidos, caídos e
// meio enterrados; nenhum se sobrepõe a outro nem fica no caminho (|x| livre à volta do dolly). Os de perto
// têm relevo; os de longe são caixas simples. Malhas por troço de ~80 m, desenhadas só quando estão perto.
// Cada ataque dos graves acende as fendas de um pilar à frente; o olhar acende as fendas onde se olha.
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
    // Densidade (pilares por 100 m de caminho) por fase.
    const DENSITY = { monolitos: 55, ondas: 22, quebra: 10, fogo: 26, arcos: 48 };
    const CLEAR = 3.2;                          // metade da largura livre do caminho (m)
    const placed = [];                          // pegadas {x, z, r}
    const free = (x, z, r) => {
      if (Math.abs(x) - r < CLEAR) return false;
      for (let k = placed.length - 1; k >= 0 && k >= placed.length - 400; --k) {
        const q = placed[k];
        if ((q.x - x) ** 2 + (q.z - z) ** 2 < (q.r + r + 0.6) ** 2) return false;
      }
      return true;
    };
    const stones = [];
    const CHUNK = 80;
    const chunks = new Map();
    const add = (geo, { x, z, sink, yaw, tiltX, tiltZ, lying, big }) => {
      const id = stones.length;
      if (lying) geo.rotateZ(Math.PI / 2 + (rnd() - 0.5) * 0.2);
      geo.rotateX(tiltX); geo.rotateZ(tiltZ); geo.rotateY(yaw);
      geo.computeBoundingBox();
      const bb = geo.boundingBox, r = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.5;
      let ground = Infinity;
      for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) ground = Math.min(ground, duneHeight(x + dx, z + dz));
      geo.translate(x, ground - bb.min.y - sink, z);
      const n = geo.attributes.position.count;
      geo.setAttribute('aId', new THREE.BufferAttribute(new Float32Array(n).fill(id), 1));
      geo.setAttribute('aBase', new THREE.BufferAttribute(new Float32Array(n).fill(ground), 1));
      geo.deleteAttribute('uv');
      geo.computeBoundingBox();
      const c = new THREE.Vector3(); geo.boundingBox.getCenter(c);
      stones.push({ id, centre: c, big });
      const key = Math.floor(z / CHUNK);
      if (!chunks.has(key)) chunks.set(key, []);
      chunks.get(key).push(geo);
    };
    for (const ph of timeline.phases) {
      const dens = DENSITY[ph.id];
      if (!dens) continue;
      const z0 = at(ph.start + (ph.id === 'monolitos' ? 0.5 : 0)), z1 = at(ph.end);
      const len = z0 - z1, want = Math.round(len / 100 * dens);
      let made = 0;
      for (let tries = 0; made < want && tries < want * 30; ++tries) {
        // Mais perto do caminho com mais probabilidade, mas também ao longe até 90 m.
        const side = rnd() < 0.5 ? -1 : 1;
        const x = side * (CLEAR + 1 + Math.pow(rnd(), 1.7) * 85);
        const z = z1 + rnd() * len;
        const near = Math.abs(x) < 22;
        const lying = rnd() < 0.12;
        const h = (near ? 2.5 + Math.pow(rnd(), 1.3) * 11 : 4 + Math.pow(rnd(), 0.9) * 20) * (lying ? 0.6 : 1);
        const w = 0.9 + rnd() * 2.4 * (h / 14 + 0.45), d = 0.7 + rnd() * 1.5;
        const tiltX = (rnd() - 0.5) * 0.3, tiltZ = (rnd() - 0.5) * 0.34;
        // Raio da pegada: largura/profundidade, comprimento se estiver deitado, e o que a inclinação desloca o topo.
        const r = lying ? Math.max(h, w) * 0.55 : Math.hypot(w, d) * 0.5 + h * Math.max(Math.abs(tiltX), Math.abs(tiltZ)) * 0.9;
        if (!free(x, z, r)) continue;
        placed.push({ x, z, r });
        add(slab(w, Math.max(h, 2), d, rnd, near ? 1 : 0.35), { x, z, yaw: rnd() * Math.PI, tiltX, tiltZ, lying, sink: lying ? 0.4 + rnd() * 0.5 : 0.6 + rnd() * 2.2, big: h > 9 });
        ++made;
      }
    }
    this.uniforms = { ...shared, uVeinColor: { value: new THREE.Color('#FF9A48') }, uLit: { value: new THREE.Vector4(-1, 0, -1, 0) }, uBeatGain: { value: 1 } };
    const material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG });
    this.chunks = [];
    for (const [key, parts] of chunks) {
      const geo = mergeGeometries(parts);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.chunks.push({ mesh, zMin: key * CHUNK, zMax: (key + 1) * CHUNK });
    }
    this.stones = stones;
    this.attentionStones = stones.filter((s) => s.big && Math.abs(s.centre.x) < 25).slice(0, 60);
    this.cameraZ = 0;
    this.tStart = this.phase.start - 6;
  }
  onBeat(beat, t) {
    if (!beat.visual || t < this.phase.start) return;
    // Acende um pilar à frente (5 a 70 m), diferente do último.
    const u = this.uniforms.uLit.value;
    const ahead = this.stones.filter((s) => s.centre.z < this.cameraZ - 5 && s.centre.z > this.cameraZ - 70 && s.id !== u.x);
    if (!ahead.length) return;
    const s = ahead[Math.floor(Math.random() * ahead.length)];
    u.z = u.x; u.w = u.y; u.x = s.id; u.y = 1;
  }
  update({ t, dt, cameraZ }) {
    this.cameraZ = cameraZ;
    this.group.visible = t > this.tStart;
    // Só os troços até 260 m à frente e 60 m atrás.
    for (const c of this.chunks) c.mesh.visible = c.zMax > cameraZ - 260 && c.zMin < cameraZ + 60;
    const u = this.uniforms.uLit.value, k = Math.exp(-dt * 2.4);
    u.y *= k; u.w *= k;
  }
}
