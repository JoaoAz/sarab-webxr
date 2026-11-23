// Formações do deserto: de 1:45 até ao amanhecer, poucas e gigantes (35 a 150 m), sempre a mais de 38 m do
// caminho, para se ler a forma contra o céu e o nevoeiro e não a textura. Rochas esculpidas pelo vento:
// cogumelos e «árvores» de pedra com pé claro em estratos e chapéu ferruginoso, arcos, dorsos de arenito em
// ondas e montes de blocos de basalto negro. Os tipos e a densidade mudam de fase para fase; há quatro
// monumentais (MONUMENTS). Nenhuma se sobrepõe a outra.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, FOG, LIGHTING, BUMP, ROCK, TUBE_COMMON, GRADE, GRADE_END } from '../shaderlib.js';
import { duneHeight } from '../dunes.js';
import { noise3 } from './portal.js';
import { loadScanRocks, ScanRocks } from './rocks.js';

// Tipos de superfície (aKind).
const K = { CAP: 0, STEM: 1, BASALT: 2, NODULE: 3, DISC: 4, WAVE: 5 };

const VERT = /* glsl */ `
attribute float aId; attribute float aBase; attribute float aKind; attribute vec3 aLocal;
varying vec3 vWorld; varying vec3 vNormal; varying float vId; varying float vBase; varying float vKind; varying vec3 vLocal;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz; vNormal = normalize(mat3(modelMatrix) * normal); vId = aId; vBase = aBase; vKind = aKind; vLocal = aLocal;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// Pedra natural: arenito em estratos (chapéu ferruginoso escuro, pé claro com bandas), alvéolos de erosão
// (tafoni) nas faces verticais, basalto negro com verniz do deserto, concreções castanhas, discos com anéis
// concêntricos e laminações cruzadas em ondas. Grão, poros, fissuras e pó vêm do ROCK comum.
const ROCK_FRAG = /* glsl */ `
${NOISE}
${FOG}
${LIGHTING}
${BUMP}
${ROCK}
${TUBE_COMMON}
${GRADE}
varying vec3 vWorld; varying vec3 vNormal; varying float vId; varying float vBase; varying float vKind; varying vec3 vLocal;
void main() {
  if (ghostDiscard(true)) discard;
  vec3 n = normalize(vNormal);
  vec3 V = normalize(uCameraPos - vWorld);
  float hue = fract(sin(vId * 12.9898) * 43758.5453);
  float ground = vWorld.y - vBase;
  int kind = int(vKind + 0.5);
  vec3 p = vLocal;
  vec3 base; float tafoni = 0.0; float spec = 0.0;
  if (kind == 0 || kind == 1 || kind == 5) {
    // Estratos: horizontais e ligeiramente ondulados; nas ondas, laminações curvas e apertadas.
    float s = kind == 5
      ? p.y * 2.6 + sin(p.x * 0.22 + p.z * 0.11) * 3.2 + fbm(p.xz * 0.12 + hue * 9.0) * 4.0
      : p.y * 1.1 + fbm(p.xz * 0.18 + hue * 5.0) * 1.6;
    float band = 0.5 + 0.5 * sin(s * 6.2831);
    float fine = 0.5 + 0.5 * sin(s * 31.0 + vnoise(p.xz * 2.0) * 2.0);
    vec3 red = mix(vec3(0.36, 0.13, 0.06), vec3(0.46, 0.2, 0.09), hue);
    vec3 pale = mix(vec3(0.62, 0.52, 0.42), vec3(0.7, 0.62, 0.52), hue);
    if (kind == 0) base = red * (0.7 + 0.3 * band) * (0.9 + 0.1 * fine);
    else if (kind == 1) base = mix(pale, red * 1.3, smoothstep(0.55, 0.95, band) * 0.6) * (0.85 + 0.15 * fine);
    else base = mix(red * 1.1, pale * 0.9, band * band) * (0.85 + 0.15 * fine);
    // Alvéolos: células escavadas nas faces mais verticais e por baixo dos chapéus.
    vec3 an = abs(n);
    vec2 uv = (an.x > an.z ? vWorld.zy : vWorld.xy) * vec2(1.0, 1.4);
    uv += vec2(fbm(uv * 0.4), fbm(uv * 0.4 + 7.0)) * 1.2;
    vec2 c = floor(uv * 0.9); vec2 f = fract(uv * 0.9) - hash22(c);
    float hole = (1.0 - smoothstep(0.08, 0.3 + 0.15 * hash12(c), length(f))) * step(0.45, hash12(c + 3.0));
    tafoni = hole * smoothstep(0.4, 0.65, vnoise(uv * 0.25 + hue * 4.0)) * (1.0 - smoothstep(0.2, 0.8, n.y)) * (kind == 5 ? 0.3 : 1.0);
  } else if (kind == 2) {
    base = mix(vec3(0.035, 0.03, 0.028), vec3(0.06, 0.045, 0.035), hue);
    spec = 0.35;                                       // verniz do deserto: brilho baço
  } else if (kind == 3) {
    base = mix(vec3(0.22, 0.15, 0.1), vec3(0.3, 0.22, 0.15), hue) * (0.75 + 0.5 * fbm(p.xz * 3.0 + p.y));
    spec = 0.08;
  } else {
    float r = length(p.xz);
    float ring = 0.5 + 0.5 * sin(r * 26.0 + vnoise(p.xz * 6.0) * 1.5);
    base = mix(vec3(0.12, 0.1, 0.09), vec3(0.3, 0.22, 0.14), ring * smoothstep(0.15, 0.6, r) * step(0.15, abs(p.y)));
    base = mix(base, vec3(0.24, 0.17, 0.1), 1.0 - smoothstep(0.05, 0.18, r));
    spec = 0.12;
  }
  RockSample rs = rockSurface(vWorld * (kind == 2 ? 0.5 : 1.0), n, base, ground);
  vec3 albedo = rs.albedo * (1.0 - 0.75 * tafoni);
  vec3 nn = rs.n;
  float ao = 1.0 - 0.6 * tafoni;
  vec3 col = lightAt(vWorld, nn, albedo, 0.15) * ao;
  vec3 H = normalize(uLightDir + V);
  col += uLightColor * pow(max(dot(nn, H), 0.0), 24.0) * spec * (1.0 - rs.cavity);
  col += uAmbientSky * pow(1.0 - max(dot(nn, V), 0.0), 4.0) * spec * 0.5;
  gl_FragColor = vec4(glitchColour(applyFog(col, vWorld), vWorld), 1.0);
  ${GRADE_END}
}`;

// --- Geometria -------------------------------------------------------------------------------------------
const fbm = (x, y, z) => noise3(x, y, z) * 0.55 + noise3(x * 2.1 + 5, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3 + 9, z * 4.3) * 0.15;
const prep = (g) => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); return mergeVertices(g, 1e-4); };
const tag = (g, kind, unit = 1) => {
  const n = g.attributes.position.count;
  g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
  const loc = Float32Array.from(g.attributes.position.array); for (let i = 0; i < loc.length; ++i) loc[i] /= unit;
  g.setAttribute('aLocal', new THREE.BufferAttribute(loc, 3));
  return g;
};
// Desloca cada vértice ao longo da direção a partir do centro c, com ruído de frequência f e amplitude a.
function displace(g, c, f, a, seed) {
  const p = g.attributes.position, v = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; ++i) {
    v.fromBufferAttribute(p, i); d.copy(v).sub(c); const len = d.length() || 1;
    v.addScaledVector(d, a * (fbm(v.x * f + seed, v.y * f, v.z * f) - 0.5) / len);
    p.setXYZ(i, v.x, v.y, v.z);
  }
}
// Ressaltos de estratos: fator de raio constante dentro de cada camada, com transição curta entre camadas.
function strata(u, ks) {
  const i = Math.max(0, Math.min(ks.length - 2, Math.floor(u))), f = u - Math.floor(u);
  const s = Math.min(1, Math.max(0, (f - 0.82) / 0.18));
  return ks[i] + (ks[i + 1] - ks[i]) * s * s * (3 - 2 * s);
}
const blob = (rx, ry, rz, detail) => { const g = prep(new THREE.IcosahedronGeometry(1, detail)); g.scale(rx, ry, rz); return g; };

// Cogumelo / árvore de pedra: pé torneado com cintas de estratos e base alargada; chapéu largo, achatado e
// irregular, às vezes inclinado e descentrado.
function hoodoo(H, rnd, detail, tree = false) {
  const r0 = H * (tree ? 0.07 : 0.11) * (0.8 + 0.4 * rnd());
  const Hs = H * (tree ? 0.6 : 0.55 + 0.15 * rnd());
  const pts = [];
  const rings = 8 + Math.round(4 * rnd()), lean = (rnd() - 0.5) * 0.25;
  const layerK = Array.from({ length: rings + 2 }, () => 1 + 0.32 * (rnd() - 0.5));
  for (let i = 0; i <= 44; ++i) {
    const t = i / 44;
    let r = r0 * (1.5 - 0.9 * Math.sin(Math.min(t, 0.85) / 0.85 * Math.PI * 0.5) + 0.75 * Math.pow(t, 4));
    r *= strata(t * rings, layerK);                          // cintas de estratos com ressaltos
    pts.push(new THREE.Vector2(Math.max(r, 0.05), t * Hs - 0.4));
  }
  const stem = prep(new THREE.LatheGeometry(pts, Math.round(14 * detail)));
  displace(stem, new THREE.Vector3(0, 0, 0), 0.45 / r0, r0 * 0.6, rnd() * 50);
  displace(stem, new THREE.Vector3(0, 0, 0), 2.2 / r0, r0 * 0.12, rnd() * 50);
  const sp = stem.attributes.position;
  for (let i = 0; i < sp.count; ++i) { const y = sp.getY(i) / Hs; sp.setX(i, sp.getX(i) + lean * Hs * y * y); }
  const Rc = r0 * (tree ? 3.4 : 2.3 + 1.2 * rnd()), Hc = Rc * (0.45 + 0.25 * rnd());
  const cap = blob(Rc, Hc, Rc * (0.75 + 0.25 * rnd()), Math.round(2 + detail));
  const cp = cap.attributes.position;
  const capK = Array.from({ length: 12 }, () => 1 + 0.28 * (rnd() - 0.5));
  for (let i = 0; i < cp.count; ++i) {
    let y = cp.getY(i); if (y < 0) { y *= 0.55; cp.setY(i, y); }
    const k = strata((y / Hc + 1) * 3.5, capK);               // chapéu em camadas, com beirais
    cp.setX(i, cp.getX(i) * k); cp.setZ(i, cp.getZ(i) * k);
  }
  displace(cap, new THREE.Vector3(), 0.9 / Rc, Rc * 0.55, rnd() * 50);
  displace(cap, new THREE.Vector3(), 3.5 / Rc, Rc * 0.1, rnd() * 50);
  cap.rotateZ((rnd() - 0.5) * (tree ? 0.35 : 0.2)); cap.rotateX((rnd() - 0.5) * 0.2);
  cap.translate(lean * Hs + (rnd() - 0.5) * r0 * (tree ? 2 : 0.6), Hs + Hc * 0.25, 0);
  tag(stem, K.STEM); tag(cap, K.CAP);
  return mergeGeometries([stem, cap]);
}
// Arco: um corpo maciço de onde sai uma perna fina e curva que vai pousar ao longe.
function arch(span, H, rnd, detail) {
  // Corpo: bloco largo e baixo, de topo achatado, muito irregular (não um ovo).
  const mass = blob(H * 0.42, H * 0.5, H * 0.34, Math.round(2 + detail));
  const mp = mass.attributes.position;
  for (let i = 0; i < mp.count; ++i) { const y = mp.getY(i); if (y > H * 0.2) mp.setY(i, H * 0.2 + (y - H * 0.2) * 0.45); mp.setX(i, mp.getX(i) * (1 + 0.25 * Math.max(0, -y / H))); }
  displace(mass, new THREE.Vector3(), 1.3 / H, H * 0.45, rnd() * 50);
  displace(mass, new THREE.Vector3(), 4.5 / H, H * 0.1, rnd() * 50);
  mass.translate(0, H * 0.42, 0);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(H * 0.12, H * 0.85, 0), new THREE.Vector3(span * 0.35, H * 1.0, (rnd() - 0.5) * H * 0.2),
    new THREE.Vector3(span * 0.8, H * 0.7, (rnd() - 0.5) * H * 0.2), new THREE.Vector3(span * 0.95, -0.4, 0)]);
  const segs = 36, rad = 10, r = H * 0.14;
  const leg = new THREE.TubeGeometry(curve, segs, r, rad, false);
  const p = leg.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; ++i) {
    const t = Math.floor(i / (rad + 1)) / segs, c = curve.getPointAt(t);
    const k = (1.25 - 0.65 * Math.sin(Math.min(t / 0.9, 1) * Math.PI * 0.5)) + 0.5 * Math.pow(t, 6);
    v.fromBufferAttribute(p, i).sub(c).multiplyScalar(k).add(c); p.setXYZ(i, v.x, v.y, v.z);
  }
  const lg = prep(leg);
  displace(lg, new THREE.Vector3(span * 0.5, H * 0.5, 0), 3 / H, r * 0.6, rnd() * 50);
  tag(mass, K.STEM); tag(lg, K.STEM);
  const g = mergeGeometries([mass, lg]); g.translate(-span * 0.5, 0, 0);
  return g;
}
// Concreção: bola coberta de bolhas, pousada num pé curto.
function concretion(R, rnd) {
  const g = blob(R, R * 0.95, R, 3);
  const p = g.attributes.position, v = new THREE.Vector3(), dirs = [];
  for (let i = 0; i < 40; ++i) dirs.push(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize());
  for (let i = 0; i < p.count; ++i) {
    v.fromBufferAttribute(p, i); const u = v.clone().normalize(); let b = 0;
    for (const d of dirs) b = Math.max(b, Math.max(0, (u.dot(d) - 0.94) / 0.06));
    v.multiplyScalar(1 + 0.22 * Math.sqrt(b) + 0.04 * (fbm(v.x * 2 / R, v.y * 2 / R, v.z * 2 / R) - 0.5));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.translate(0, R * 1.35, 0);
  const pts = [[0.55, -0.3], [0.38, 0.1], [0.28, 0.35], [0.33, 0.45]].map(([r, y]) => new THREE.Vector2(r * R, y * R));
  const foot = prep(new THREE.LatheGeometry(pts, 10));
  displace(foot, new THREE.Vector3(), 3 / R, R * 0.1, rnd() * 50);
  tag(g, K.NODULE); tag(foot, K.NODULE);
  return mergeGeometries([g, foot]);
}
// Disco: concreção achatada com anéis concêntricos (aLocal normalizado pelo raio).
function disc(R, rnd) {
  const g = blob(R, R * 0.42, R, 2);
  displace(g, new THREE.Vector3(), 2 / R, R * 0.08, rnd() * 50);
  tag(g, K.DISC, R);
  return g;
}
// Bloco arredondado (basalto, ou arenito nos dorsos em onda).
function boulder(rx, ry, rz, kind, rnd, detail = 2) {
  const g = blob(rx, ry, rz, detail);
  displace(g, new THREE.Vector3(), 1.1 / Math.max(rx, rz), Math.max(rx, ry, rz) * 0.35, rnd() * 50);
  return tag(g, kind);
}
// --- Campo -----------------------------------------------------------------------------------------------
// Pesos dos tipos por fase e densidade (formações por 100 m de caminho).
const MIX = {
  monolitos: { dens: 3.5, w: { hoodoo: 3, tree: 2, wave: 1.5, basalt: 1 } },
  ondas:     { dens: 2,   w: { wave: 3, basalt: 1 } },
  quebra:    { dens: 1,   w: { basalt: 1 } },
  fogo:      { dens: 3,   w: { hoodoo: 2, tree: 2, basalt: 1 } },
  arcos:     { dens: 3.5, w: { hoodoo: 1.5, tree: 1, wave: 2 } },
};
// Monumentais: [fase, fração da fase, x, tipo, tamanho].
const MONUMENTS = [
  ['monolitos', 0.35, -150, 'hoodoo', 130], ['ondas', 0.5, 190, 'wave', 150],
  ['fogo', 0.4, 170, 'tree', 110], ['arcos', 0.4, -200, 'hoodoo', 120],
];

export class MonolithField {
  constructor({ shared, timeline, assets = './' }) {
    this.timeline = timeline;
    this.phase = timeline.byId('monolitos');
    this.group = new THREE.Group();
    let seed = 90210;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const at = (t) => -timeline.travelled(t);
    let CLEAR = 24;
    const kFarClear = 75, kFarMonument = 1.8;
    const placed = [];
    const free = (x, z, r) => {
      if (Math.abs(x) - r < CLEAR) return false;
      for (let k = placed.length - 1; k >= 0 && k >= placed.length - 500; --k) {
        const q = placed[k];
        if ((q.x - x) ** 2 + (q.z - z) ** 2 < (q.r + r + 0.8) ** 2) return false;
      }
      return true;
    };
    const stones = [];
    const CHUNK = 80;
    const chunks = new Map(), monuments = [];
    const add = (geo, { x, z, yaw = rnd() * Math.PI * 2, sink = 0.2, tiltX = 0, tiltZ = 0, big = false, monument = false }) => {
      const id = stones.length;
      geo.rotateX(tiltX); geo.rotateZ(tiltZ); geo.rotateY(yaw);
      geo.computeBoundingBox();
      const bb = geo.boundingBox, r = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.3;
      let ground = Infinity;
      for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) ground = Math.min(ground, duneHeight(x + dx, z + dz));
      geo.translate(x, ground - Math.max(bb.min.y, -0.4) - sink, z);
      const n = geo.attributes.position.count;
      geo.setAttribute('aId', new THREE.BufferAttribute(new Float32Array(n).fill(id), 1));
      geo.setAttribute('aBase', new THREE.BufferAttribute(new Float32Array(n).fill(ground), 1));
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      const c = new THREE.Vector3(); geo.boundingBox.getCenter(c);
      stones.push({ id, centre: c, big });
      if (monument) { monuments.push(geo); return; }
      const key = Math.floor(z / CHUNK);
      if (!chunks.has(key)) chunks.set(key, []);
      chunks.get(key).push(geo);
    };
    // Constrói uma formação do tipo dado, centrada em (x, z).
    const placements = [];
    const make = (type, x, z, size, far, monument = false) => {
      placements.push({ x, z, size, monument });
      const detail = monument ? 2 : 1.5;
      const o = { x, z, monument, big: size > 7 };
      switch (type) {
        case 'hoodoo': add(hoodoo(size, rnd, detail), { ...o, sink: size * 0.04 }); break;
        case 'tree': add(hoodoo(size, rnd, detail, true), { ...o, sink: size * 0.04 }); break;
        case 'arch': add(arch(size * 1.6, size, rnd, detail), { ...o, sink: 0.1 }); break;
        case 'concretion': add(concretion(size * 0.3, rnd), { ...o, sink: 0.05 }); break;
        case 'wave': add(boulder(size * 1.1, size * 0.38, size * 0.6, K.WAVE, rnd, 3), { ...o, sink: size * 0.12 }); break;
        case 'discs': {
          const k = 3 + Math.floor(rnd() * 5);
          for (let i = 0; i < k; ++i) {
            const R = 0.5 + rnd() * size * 0.18, a = rnd() * 6.283, d = rnd() * size * 0.7;
            add(disc(R, rnd), { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, tiltX: (rnd() - 0.5) * 2.2, tiltZ: (rnd() - 0.5) * 0.8, sink: R * 0.25 });
          }
          break;
        }
        case 'basalt': {
          const k = 4 + Math.floor(rnd() * 8);
          for (let i = 0; i < k; ++i) {
            const R = 0.4 + Math.pow(rnd(), 1.5) * size * 0.35, a = rnd() * 6.283, d = Math.pow(rnd(), 0.7) * size * 0.75;
            add(boulder(R * (0.8 + 0.5 * rnd()), R * (0.6 + 0.5 * rnd()), R * (0.7 + 0.4 * rnd()), K.BASALT, rnd), { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, sink: R * 0.25, tiltX: (rnd() - 0.5) * 0.5 });
          }
          break;
        }
      }
    };
    const footprint = { hoodoo: 0.4, tree: 0.4, arch: 1.0, concretion: 0.6, pyramid: 0.9, blade: 0.2, wave: 1.2, discs: 0.9, basalt: 0.95 };
    const sizes = { hoodoo: [40, 80], tree: [35, 65], arch: [35, 60], wave: [45, 90], basalt: [20, 35] };
    for (const ph of timeline.phases) {
      const cfg = MIX[ph.id];
      if (!cfg) continue;
      const z0 = at(ph.start + (ph.id === 'monolitos' ? 0.5 : 0)), z1 = at(ph.end);
      CLEAR = ph.id === 'monolitos' ? kFarClear : 24;
      const len = z0 - z1, want = Math.round(len / 100 * cfg.dens);
      const entries = Object.entries(cfg.w), total = entries.reduce((s, [, w]) => s + w, 0);
      for (const [p, frac, x, type, size] of MONUMENTS) if (p === ph.id) {
        const z = z0 - frac * len;
        const mx = x * (ph.id === 'monolitos' ? kFarMonument : 1);
        placed.push({ x: mx, z, r: size * footprint[type] });
        make(type, mx, z, size, false, true);
      }
      let made = 0;
      for (let tries = 0; made < want && tries < want * 30; ++tries) {
        let pick = rnd() * total, type = entries[0][0];
        for (const [k, w] of entries) { if ((pick -= w) < 0) { type = k; break; } }
        const [s0, s1] = sizes[type];
        const size = s0 + (s1 - s0) * rnd();
        const r = size * footprint[type] + 0.5;
        const side = rnd() < 0.5 ? -1 : 1;
        const x = side * (CLEAR + r + Math.pow(rnd(), 1.3) * 80);
        const z = z1 + rnd() * len;
        const far = true;
        if (!free(x, z, r)) continue;
        placed.push({ x, z, r });
        make(type, x, z, size, far);
        ++made;
      }
    }
    this.uniforms = { ...shared };
    const material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: ROCK_FRAG });
    const mesh = (parts) => { const m = new THREE.Mesh(mergeGeometries(parts), material); m.frustumCulled = false; this.group.add(m); return m; };
    this.chunks = [...chunks].map(([key, parts]) => ({ mesh: mesh(parts), zMin: key * CHUNK, zMax: (key + 1) * CHUNK }));
    this.procedural = this.chunks.map((c) => c.mesh);
    if (monuments.length) this.procedural.push(mesh(monuments));
    // Se houver rochas digitalizadas (tools/fetch-rocks.mjs), substituem as formações geradas, nos mesmos sítios.
    this.scan = null;
    this.scanReady = loadScanRocks(assets + 'models/rocks/').then((rocks) => {
      if (!rocks) return false;
      this.scan = new ScanRocks(shared, rocks, placements);
      this.group.add(this.scan.group);
      for (const m of this.procedural) { m.visible = false; this.group.remove(m); m.geometry.dispose(); }
      this.chunks = [];
      this.scan.update(this.cameraZ);
      return true;
    });
    this.stones = stones;
    this.attentionStones = stones.filter((s) => s.big && Math.abs(s.centre.x) < 120).slice(0, 40);
    this.cameraZ = 0;
  }
  onBeat() {}
  // Sempre presentes (o mundo é contínuo): ao longe o nevoeiro esconde-as; veem-se por cima da muralha e
  // pela abertura do portal antes da travessia.
  update({ cameraZ }) {
    this.cameraZ = cameraZ;
    this.scan?.update(cameraZ);
    for (const c of this.chunks) c.mesh.visible = c.zMax > cameraZ - 1400 && c.zMin < cameraZ + 500;
  }
}
