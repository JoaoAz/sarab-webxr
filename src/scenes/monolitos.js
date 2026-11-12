// Campo de pedras erguidas: de 1:45 até ao amanhecer, com densidade por fase (cheio nos monólitos e nos
// antigos arcos, ralo na quebra). Centenas de pilares de vários tamanhos, inclinados, partidos, caídos e
// meio enterrados; nenhum se sobrepõe a outro nem fica no caminho (|x| livre à volta do dolly). Os de perto
// têm relevo; os de longe são caixas simples. Malhas por troço de ~80 m, desenhadas só quando estão perto.
// Cada ataque dos graves acende as fendas de um pilar à frente; o olhar acende as fendas onde se olha.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, FOG, GAZE, LIGHTING, FAMILY_DEFINES } from '../shaderlib.js';
import { duneHeight } from '../dunes.js';

const VERT = /* glsl */ `
attribute float aId; attribute float aBase; attribute vec3 aLocal; attribute vec3 aDims;
varying vec3 vWorld; varying vec3 vNormal; varying float vId; varying float vBase; varying vec3 vLocal; varying vec3 vDims; varying vec3 vLocalN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz; vNormal = normalize(mat3(modelMatrix) * normal); vId = aId; vBase = aBase; vLocal = aLocal; vDims = aDims;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// Obelisco de basalto polido e gasto, arestas limpas, e uma faixa de gravura geométrica (estrelas de oito
// pontas encadeadas, como nos azulejos persas) com um traço fino que brilha por dentro. O brilho tem um
// núcleo nítido e uma auréola suave sobre a pedra; com o ataque, uma onda de luz sobe pela gravura.
const FRAG = /* glsl */ `
${NOISE}
${FAMILY_DEFINES}
${FOG}
${GAZE}
${LIGHTING}
uniform vec3 uVeinColor; uniform vec4 uLit; uniform float uBeatGain; uniform float uRealTime; uniform vec3 uDustTint;
varying vec3 vWorld; varying vec3 vNormal; varying float vId; varying float vBase; varying vec3 vLocal; varying vec3 vDims;
float starSdf(vec2 p) {
  float d1 = max(abs(p.x), abs(p.y)) - 0.52;
  vec2 r = vec2(p.x + p.y, p.y - p.x) * 0.70710678;
  float d2 = max(abs(r.x), abs(r.y)) - 0.52;
  return min(d1, d2);
}
void main() {
  vec3 n = normalize(vNormal);
  vec3 V = normalize(uCameraPos - vWorld);
  float hue = fract(sin(vId * 12.9898) * 43758.5453);
  float h = vDims.y, y = vLocal.y;
  // Pedra: basalto quase negro, grão fino, manchas suaves, pó só junto ao chão.
  vec2 suv = abs(n.y) > 0.7 ? vWorld.xz : vec2(vLocal.x + vLocal.z, y);
  float grain = fbm(suv * 2.2 + hue * 7.0) * 0.6 + vnoise(suv * 24.0) * 0.4;
  vec3 albedo = mix(vec3(0.055, 0.05, 0.048), vec3(0.075, 0.065, 0.058), hue) * (0.75 + 0.5 * grain);
  float ground = vWorld.y - vBase;
  albedo = mix(albedo, uDustTint * 0.55, (1.0 - smoothstep(0.0, 1.4, ground)) * 0.6);
  vec3 col = lightAt(vWorld, n, albedo, 0.1);
  // Polido: um reflexo largo e baço da luz e um pouco do céu nas faces rasantes.
  vec3 H = normalize(uLightDir + V);
  col += uLightColor * pow(max(dot(n, H), 0.0), 36.0) * 0.18 * (0.6 + 0.4 * grain);
  col += uAmbientSky * pow(1.0 - max(dot(n, V), 0.0), 4.0) * 0.25;
  // Arestas gastas, ligeiramente mais claras.
  float taper = mix(1.0, vDims.z, clamp(y / h, 0.0, 1.0));
  vec2 halfWD = vec2(vDims.x, vDims.x * 0.62) * 0.5 * taper;
  vec2 e2 = halfWD - abs(vec2(vLocal.x, vLocal.z));
  float edge = 1.0 - smoothstep(0.0, 0.035, max(e2.x, e2.y));
  col += albedo * edge * 0.6;
  // Gravura: só nas faces laterais, entre 0,8 m do chão e 0,6 m do topo.
  float glyph = 0.0, halo = 0.0;
  if (abs(n.y) < 0.6 && y > 0.8 && y < h - 0.6) {
    float uM = abs(e2.x) < abs(e2.y) ? vLocal.z : vLocal.x;    // coordenada ao longo da face (m)
    float faceHalf = abs(e2.x) < abs(e2.y) ? halfWD.y : halfWD.x;
    float B = min(faceHalf * 0.55, 0.42);
    vec2 p = vec2(uM, mod(y, 2.0 * B) - B) / B;
    float dStar = abs(starSdf(p)) * B;
    float dRing = abs(length(p) - 0.22) * B;
    float dFrame = abs(abs(uM) - B * 1.08);
    // Motivos só numa secção do pilar (varia de pilar para pilar); acima e abaixo, apenas um fio vertical.
    float y0 = h * (0.2 + 0.25 * hue), y1 = min(h - 0.8, y0 + h * (0.25 + 0.2 * fract(hue * 7.3)));
    float inSec = step(y0, y) * step(y, y1);
    float dLine = abs(uM) + (1.0 - inSec) * 0.0;
    float d = inSec > 0.5 ? min(min(dStar, dRing), dFrame) : dLine;
    float w = 0.006 + fwidth(d);
    glyph = (1.0 - smoothstep(0.004, w + 0.004, d)) * step(abs(uM), B * 1.12);
    halo = exp(-d / 0.05) * step(abs(uM), B * 1.4);
  }
  // Luz da gravura: base ténue em todos; onda que sobe no pilar do ataque; o olhar acende onde se olha.
  float lit = (abs(vId - uLit.x) < 0.5 ? uLit.y : 0.0) + (abs(vId - uLit.z) < 0.5 ? uLit.w * 0.6 : 0.0);
  float front = (1.0 - lit) * h * 1.15;
  float wave = lit * (0.5 + 1.8 * exp(-pow((y - front) / 0.9, 2.0)));
  float touch = gazeTouch(vWorld) * familyPresent(FAM_MONOLITOS) * respond(FAM_MONOLITOS, PR_LIGHT);
  float breath = 0.75 + 0.25 * sin(uRealTime * 0.6 + hue * 30.0);
  float energy = 0.22 * breath + 2.2 * wave * uBeatGain + 1.4 * touch;
  col *= 1.0 - 0.35 * glyph;                                   // sulco
  col += uVeinColor * (glyph * 1.6 + halo * 0.35) * energy;
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Obelisco: prisma de base retangular (profundidade 0,62 da largura), afunilado para cima, às vezes com
// piramídion. Guarda as coordenadas locais (aLocal) e as medidas (aDims) para a gravura.
function obelisk(w, h, taper, cap) {
  const d = w * 0.62;
  const box = new THREE.BoxGeometry(w, h, d, 1, 1, 1).toNonIndexed();
  box.translate(0, h / 2, 0);
  const p = box.attributes.position;
  for (let i = 0; i < p.count; ++i) {
    const k = 1 + (taper - 1) * (p.getY(i) / h);
    p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
  }
  const parts = [box];
  if (cap) {
    const ch = w * taper * 0.75;
    const c = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true).toNonIndexed();
    c.rotateY(Math.PI / 4); c.scale(w * taper, ch, d * taper); c.translate(0, h + ch / 2, 0);
    parts.push(c);
  }
  const g = mergeGeometries(parts.map((x) => { x.deleteAttribute('uv'); return x; }));
  g.computeVertexNormals();
  g.setAttribute('aLocal', new THREE.BufferAttribute(Float32Array.from(g.attributes.position.array), 3));
  const n = g.attributes.position.count;
  const dims = new Float32Array(n * 3);
  for (let i = 0; i < n; ++i) dims.set([w, h, taper], i * 3);
  g.setAttribute('aDims', new THREE.BufferAttribute(dims, 3));
  return g;
}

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
        const h = near ? 3 + Math.pow(rnd(), 1.2) * 10 : 5 + Math.pow(rnd(), 0.9) * 19;
        const w = 0.7 + rnd() * 0.5 + h * (0.06 + rnd() * 0.05);
        const ruin = rnd() < 0.15;                                  // alguns, poucos, ligeiramente inclinados
        const tiltX = (rnd() - 0.5) * (ruin ? 0.24 : 0.03), tiltZ = (rnd() - 0.5) * (ruin ? 0.24 : 0.03);
        const r = Math.hypot(w, w * 0.62) * 0.5 + h * Math.max(Math.abs(tiltX), Math.abs(tiltZ));
        if (!free(x, z, r)) continue;
        placed.push({ x, z, r });
        add(obelisk(w, h, 0.72 + rnd() * 0.2, rnd() < 0.35), { x, z, yaw: rnd() * Math.PI, tiltX, tiltZ, lying: false, sink: 0.3 + rnd() * 0.8, big: h > 9 });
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
  update({ t, dt, cameraZ, params }) {
    if (params?.sparkColor) this.uniforms.uVeinColor.value.setRGB(...params.sparkColor);
    this.cameraZ = cameraZ;
    this.group.visible = t > this.tStart;
    // Só os troços até 260 m à frente e 60 m atrás.
    for (const c of this.chunks) c.mesh.visible = c.zMax > cameraZ - 260 && c.zMin < cameraZ + 60;
    const u = this.uniforms.uLit.value, k = Math.exp(-dt * 2.4);
    u.y *= k; u.w *= k;
  }
}
