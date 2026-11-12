// Dunas: heightfield com ruído calculado no shader (duneHeight), desenhado em ladrilhos fixos no mundo com
// três níveis de detalhe em anéis centrados na câmara. Cada nível é uma só geometria instanciada (um desenho),
// os vértices não deslizam com a câmara (nada «nada» em VR) e as saias escondem as juntas entre níveis.
// Areia: ondulações finas no normal, brilho de grãos e resposta ao olhar (família «areia do chão»).
// Também aqui: pedras soltas e arbustos secos, espalhados em células à volta da câmara (instanciados).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, DUNES, FOG, GAZE, LIGHTING, FAMILY_DEFINES, BUMP, ROCK } from './shaderlib.js';

// Níveis: tamanho do ladrilho (m), segmentos por lado, raio até onde se usa (m).
const LEVELS = [
  { size: 16, segments: 24, radius: 22 },     // 0,67 m entre vértices
  { size: 32, segments: 8, radius: 150 },     // 4 m
  { size: 64, segments: 4, radius: 1000 },    // 16 m (ao longe a bruma esconde o detalhe)
];

function tileGeometry(size, segments) {
  const pos = [], idx = [];
  const n = segments + 1;
  for (let j = 0; j < n; ++j) for (let i = 0; i < n; ++i) pos.push(i / segments * size, 0, j / segments * size);
  for (let j = 0; j < segments; ++j) for (let i = 0; i < segments; ++i) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // Saias: uma tira vertical em cada lado (y = −1 marca o vértice de baixo).
  const edge = (list) => {
    const base = pos.length / 3;
    for (const k of list) pos.push(pos[3 * k], -1, pos[3 * k + 2]);
    for (let i = 0; i + 1 < list.length; ++i) {
      const top0 = list[i], top1 = list[i + 1], bot0 = base + i, bot1 = base + i + 1;
      idx.push(top0, bot0, top1, top1, bot0, bot1);   // o material é de duas faces
    }
  };
  const row = (j) => Array.from({ length: n }, (_, i) => j * n + i), col = (i) => Array.from({ length: n }, (_, j) => j * n + i);
  edge(row(0)); edge(row(segments)); edge(col(0)); edge(col(segments));
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const TERRAIN_VERT = /* glsl */ `
${NOISE}
${DUNES}
attribute vec2 aOffset;
uniform float uCell;
varying vec3 vWorld; varying vec3 vNormal;
void main() {
  vec2 xz = aOffset + position.xz;
  float h = duneHeight(xz);
  float hx = duneHeight(xz + vec2(uCell, 0.0)), hz = duneHeight(xz + vec2(0.0, uCell));
  vNormal = normalize(vec3(h - hx, uCell, h - hz));
  if (position.y < -0.5) h -= 3.0;
  vWorld = vec3(xz.x, h, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const TERRAIN_FRAG = /* glsl */ `
${NOISE}
${FAMILY_DEFINES}
${FOG}
${GAZE}
${LIGHTING}
${BUMP}
uniform vec3 uSandColor; uniform float uRipple; uniform float uGlint; uniform float uRealTime; uniform float uBass;
uniform sampler2D uSandMap; uniform sampler2D uSandNormal; uniform float uHasSandMap; uniform float uSandMapScale;
varying vec3 vWorld; varying vec3 vNormal;
void main() {
  vec3 n = normalize(vNormal);
  vec2 xz = vWorld.xz;
  vec3 V = normalize(uCameraPos - vWorld);
  float dist = length(uCameraPos - vWorld);
  float f1 = detailFade(xz, 9.0), f2 = detailFade(xz, 30.0), f3 = detailFade(xz, 90.0), f4 = detailFade(xz, 260.0);
  // Ondulações do vento, irregulares: quebram-se em manchas, mudam de direção, cristas assimétricas.
  vec2 rdir = normalize(vec2(0.82, 0.57) + (vec2(fbm(xz * 0.03), fbm(xz * 0.03 + 5.0)) - 0.5) * 0.9);
  float warp = fbm(xz * 0.9) * 9.0 + fbm(xz * 0.11) * 24.0;
  float phase = dot(xz, rdir) * 48.0 + warp;
  float saw = fract(phase / 6.2831853);
  float ripple = saw < 0.72 ? saw / 0.72 : (1.0 - saw) / 0.28;          // encosta longa, face curta
  float patchy = smoothstep(0.3, 0.65, fbm(xz * 0.35 + 2.0));            // zonas lisas, zonas com ondas
  // Cristas que se interrompem, se bifurcam e morrem (nunca uma grelha contínua).
  float breakup = smoothstep(0.3, 0.7, vnoise(xz * 1.6 + 31.0)) * (0.55 + 0.45 * vnoise(xz * 5.0));
  float phase2 = dot(xz, rdir) * 3.1 + warp * 0.25;
  float macroRip = smoothstep(0.55, 0.8, fbm(xz * 0.05 + 17.0));            // só em algumas encostas
  // Sulcos que se abrem onde se olha (família areia, propriedade part).
  float touch = gazeTouch(vWorld) * familyPresent(FAM_AREIA);
  float part = respond(FAM_AREIA, PR_PART) * touch;
  // Cascalho: pedrinhas de 1–3 cm espalhadas em manchas.
  vec2 gc = xz * 14.0; vec2 gcell = floor(gc);
  float gravelZone = smoothstep(0.45, 0.75, fbm(xz * 0.12 + 13.0));
  float gr = hash12(gcell + 4.0);
  float pebble = (1.0 - smoothstep(0.1, 0.32, length(fract(gc) - hash22(gcell)))) * step(1.0 - 0.35 * gravelZone - 0.04, gr) * f2;
  // Altura do relevo fino (m): ondulações, torrões, grão, pedrinhas.
  float h = 0.0065 * ripple * patchy * breakup * uRipple * f1 * (1.0 + 2.5 * part)
          + 0.012 * sin(phase2) * macroRip * (1.0 - smoothstep(25.0, 60.0, dist)) * uRipple
          + 0.02 * fbm(xz * 2.2)
          + 0.006 * fbm(xz * 7.0 + 9.0) * f1                                    // torrões, areia pisada pelo vento
          + 0.004 * (vnoise(xz * 30.0) - 0.5) * f2
          + 0.0015 * (vnoise(xz * 90.0) - 0.5) * f3
          + 0.008 * pebble;
  vec3 nn = bumpNormal(vWorld, n, h, 1.0);
  // Cor: manchas grandes, variação de grão (sal e pimenta), cascalho mais escuro, vales das ondas mais escuros.
  float speck = (hash12(floor(xz * 220.0)) - 0.5) * f4 + (hash12(floor(xz * 70.0) + 3.0) - 0.5) * 0.7 * f3;
  vec3 albedo = uSandColor * (0.72 + 0.5 * fbm(xz * 0.21)) * (0.9 + 0.2 * fbm(xz * 1.7 + 4.0));
  albedo *= 1.0 + 0.28 * speck;
  albedo *= mix(1.0, 0.9 + 0.1 * ripple, patchy * breakup * f1 * uRipple);
  albedo = mix(albedo, uSandColor * vec3(0.55, 0.5, 0.46) * (0.6 + 0.8 * gr), pebble);
  albedo = mix(albedo, albedo * vec3(0.92, 0.9, 0.95), smoothstep(0.55, 0.8, fbm(xz * 0.06 + 21.0)));   // zonas mais frias
  if (uHasSandMap > 0.5) {
    // Textura CC0 (public/textures/sand): duas escalas para não se ver a repetição, tingida pela cor da fase.
    vec2 uvA = xz / uSandMapScale, uvB = xz / (uSandMapScale * 4.7) + 0.37;
    vec3 tex = mix(texture2D(uSandMap, uvA).rgb, texture2D(uSandMap, uvB).rgb, 0.35);
    float lum = dot(tex, vec3(0.299, 0.587, 0.114));
    albedo *= tex / max(0.18, 0.5 * lum + 0.25) * 0.6 + 0.4;
    vec3 tn = texture2D(uSandNormal, uvA).xyz * 2.0 - 1.0;
    nn = normalize(nn + vec3(tn.x, 0.0, -tn.y) * 0.6 * f1);
  }
  albedo *= 1.0 - 0.3 * part * ripple;
  vec3 col = lightAt(vWorld, nn, albedo, 0.15);
  // Microsombra: as faces viradas contra a luz escurecem mais do que o Lambert sozinho (areia é áspera).
  col *= 0.8 + 0.2 * smoothstep(-0.2, 0.4, dot(nn, uLightDir));
  // Brilho de grãos de quartzo: raro e muito pequeno.
  vec2 cell = floor(xz * 90.0);
  float glintNear = (1.0 - smoothstep(1.0, 5.0, dist)) * f4;
  if (hash12(cell) > 0.985 && glintNear > 0.0) {
    vec3 facet = normalize(n + (vec3(hash12(cell + 3.1), hash12(cell + 7.7), hash12(cell + 1.3)) - 0.5) * 1.4);
    float spark = pow(max(dot(facet, normalize(uLightDir + V)), 0.0), 120.0);
    float light = respond(FAM_AREIA, PR_LIGHT) * touch;
    col += uLightColor * spark * glintNear * uGlint * (0.8 + 5.0 * light);
  }
  col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---- pedras e arbustos ----
const SCATTER_VERT = /* glsl */ `
${NOISE}
${DUNES}
attribute vec4 aInst;    // x, z, semente, escala
uniform float uRealTime; uniform float uSway;
varying vec3 vWorld; varying vec3 vNormal; varying float vSeed; varying float vHeight;
void main() {
  float s = aInst.w, a = aInst.z * 6.2831853;
  mat2 r = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec3 p = position * s;
  // Arbustos: os ramos baloiçam com o vento, mais nas pontas.
  float sway = uSway * position.y * position.y * (sin(uRealTime * 1.7 + aInst.z * 30.0) * 0.06 + sin(uRealTime * 3.1 + aInst.x) * 0.02);
  p.x += sway; p.z += sway * 0.5;
  p.xz = r * p.xz;
  vec3 nrm = normal; nrm.xz = r * nrm.xz;
  float h = duneHeight(aInst.xy);
  vWorld = vec3(aInst.x + p.x, h + p.y, aInst.y + p.z);
  vNormal = nrm; vSeed = aInst.z; vHeight = position.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;
const SCATTER_FRAG = /* glsl */ `
${NOISE}
${FAMILY_DEFINES}
${FOG}
${GAZE}
${LIGHTING}
${BUMP}
${ROCK}
uniform vec3 uColor; uniform vec3 uTint; uniform float uTintMix; uniform float uSway;
varying vec3 vWorld; varying vec3 vNormal; varying float vSeed; varying float vHeight;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 base = mix(uColor, uTint, uTintMix) * (0.75 + 0.5 * vSeed);
  vec3 col;
  if (uSway < 0.5) {
    // Pedras: a mesma pedra erodida das estruturas, com pó.
    RockSample r = rockSurface(vWorld * 3.0, n, base, vHeight * 4.0);
    col = lightAt(vWorld, r.n, r.albedo, 0.2);
  } else {
    float grain = 0.7 + 0.6 * fbm(vWorld.xz * 9.0 + vWorld.y * 5.0);
    vec3 albedo = base * grain * mix(0.6, 1.1, smoothstep(0.0, 0.6, vHeight));   // pontas secas mais claras
    col = lightAt(vWorld, n, albedo, 0.4);
  }
  col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function stoneGeometry(detail = 1) {
  // Pedra partida: icosaedro deformado por ruído e cortado por planos (faces de fratura).
  const g = new THREE.IcosahedronGeometry(0.5, detail);
  const p = g.attributes.position;
  const cuts = [[0.7, 0.3, 0.2, 0.32], [-0.4, 0.5, 0.6, 0.3], [0.1, -0.2, -0.9, 0.36]].map(([x, y, z, d]) => [new THREE.Vector3(x, y, z).normalize(), d]);
  const key = (v) => `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`, done = new Map();
  for (let i = 0; i < p.count; ++i) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i), k0 = key(v);
    if (!done.has(k0)) {
      const k = 0.8 + 0.22 * Math.sin(v.x * 7.1 + v.y * 3.3) * Math.cos(v.z * 5.7) + 0.08 * Math.sin(v.x * 23 + v.z * 19);
      v.multiplyScalar(k);
      for (const [nrm, d] of cuts) { const s = v.dot(nrm); if (s > d) v.addScaledVector(nrm, d - s); }
      v.y = v.y * 0.6 + 0.1;
      done.set(k0, v.clone());
    }
    const w = done.get(k0); p.setXYZ(i, w.x, w.y, w.z);
  }
  g.computeVertexNormals();
  return g;
}
// Fulguritos: tubos de areia vitrificada por um raio, retorcidos e ramificados, a sair do chão em ângulo.
// Superfície encaroçada (ruído radial), algumas pontas partidas.
function fulguriteGeometry() {
  const parts = [];
  let seed = 53;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const branch = (start, dir, len, r, depth) => {
    const pts = [start.clone()]; let p = start.clone(), d = dir.clone();
    const steps = 5;
    for (let i = 0; i < steps; ++i) {
      d.add(new THREE.Vector3(rnd() - 0.5, (rnd() - 0.3) * 0.5, rnd() - 0.5).multiplyScalar(0.7)).normalize();
      p = p.clone().addScaledVector(d, len / steps); pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 14, r, 6, false);
    const pos = tube.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; ++i) {
      v.fromBufferAttribute(pos, i);
      const t = Math.floor(i / 7) / 14;                     // ao longo do tubo
      const k = (1 - 0.55 * t) * (0.75 + 0.35 * Math.sin(v.x * 31 + v.y * 17) * Math.cos(v.z * 23 + v.y * 9));
      const c = curve.getPointAt(Math.min(t, 1));
      v.sub(c).multiplyScalar(k).add(c); pos.setXYZ(i, v.x, v.y, v.z);
    }
    tube.deleteAttribute('uv');
    parts.push(tube.toNonIndexed());
    if (depth > 0) for (let j = 0; j < 2; ++j) {
      const at = curve.getPointAt(0.35 + rnd() * 0.45);
      const nd = d.clone().add(new THREE.Vector3(rnd() - 0.5, 0.2 + rnd() * 0.4, rnd() - 0.5)).normalize();
      branch(at, nd, len * (0.35 + rnd() * 0.3), r * 0.6, depth - 1);
    }
  };
  for (let i = 0; i < 3; ++i) {
    const yaw = rnd() * Math.PI * 2, up = 0.5 + rnd() * 0.45;
    const dir = new THREE.Vector3(Math.cos(yaw) * (1 - up), up, Math.sin(yaw) * (1 - up)).normalize();
    branch(new THREE.Vector3((rnd() - 0.5) * 0.25, -0.15, (rnd() - 0.5) * 0.25), dir, i === 0 ? 1.1 : 0.5 + rnd() * 0.4, i === 0 ? 0.055 : 0.035, i === 0 ? 2 : 1);
  }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}
const FULGURITE_FRAG = /* glsl */ `
${NOISE}
${FOG}
${LIGHTING}
uniform vec3 uColor; uniform vec3 uGlowColor; uniform float uBass; uniform float uRealTime;
varying vec3 vWorld; varying vec3 vNormal; varying float vSeed; varying float vHeight;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(uCameraPos - vWorld);
  // Crosta de areia fundida: grão grosso e baço, com manchas de vidro negro brilhante onde a crosta lascou.
  float crust = fbm(vWorld.xz * 14.0 + vWorld.y * 11.0);
  float glassy = smoothstep(0.55, 0.7, crust);
  vec3 albedo = mix(uColor * (0.7 + 0.6 * fbm(vWorld.xy * 40.0)), vec3(0.02), glassy);
  vec3 col = lightAt(vWorld, n, albedo, 0.15);
  vec3 H = normalize(uLightDir + V);
  col += uLightColor * pow(max(dot(n, H), 0.0), 80.0) * glassy * 0.9;
  col += uFogColor * pow(1.0 - max(dot(n, V), 0.0), 4.0) * 0.25 * glassy;
  // Fissuras finas com brasa por dentro: linhas de ruído, acendem com os graves, mais vivas junto ao chão.
  float f = abs(vnoise(vWorld.xz * 16.0 + vWorld.y * 12.0 + vSeed * 13.0) - 0.5);
  float crack = 1.0 - smoothstep(0.0, 0.015, f);
  float slow = 0.5 + 0.5 * sin(uRealTime * 0.5 + vSeed * 17.0);
  float heat = (0.35 + 0.3 * slow + 1.6 * uBass) * (1.0 - 0.6 * smoothstep(0.0, 1.0, vHeight));
  col = mix(col, uGlowColor * 2.2, crack * heat * (1.0 - glassy));
  col += uGlowColor * crack * heat * 0.25;
  col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
function shrubGeometry() {
  const parts = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 14; ++i) {
    const len = 0.35 + rnd() * 0.5;
    const c = new THREE.CylinderGeometry(0.004, 0.014, len, 4, 1, true);
    c.translate(0, len / 2, 0);
    const tilt = 0.25 + rnd() * 0.9, yaw = rnd() * Math.PI * 2;
    c.rotateZ(tilt); c.rotateY(yaw);
    parts.push(c);
    // Um ramo secundário a meio.
    const l2 = len * 0.45, c2 = new THREE.CylinderGeometry(0.003, 0.007, l2, 3, 1, true);
    c2.translate(0, l2 / 2, 0); c2.rotateZ(tilt + 0.6); c2.rotateY(yaw + 0.4);
    const mid = new THREE.Vector3(0, len * 0.55, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), tilt).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    c2.translate(mid.x, mid.y, mid.z);
    parts.push(c2);
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  g.computeVertexNormals();
  return g;
}

class Scatter {
  // cell: tamanho da célula (m); chance: probabilidade de haver um objeto por célula.
  constructor(shared, geometry, { cell, chance, radius, scale, color, sway, salt, frag = SCATTER_FRAG, extra = {} }) {
    this.cell = cell; this.chance = chance; this.radius = radius; this.scale = scale; this.salt = salt;
    const max = Math.ceil((2 * radius / cell + 2) ** 2 * chance * 1.3) + 16;
    const g = new THREE.InstancedBufferGeometry();
    g.index = geometry.index; g.attributes.position = geometry.attributes.position; g.attributes.normal = geometry.attributes.normal;
    this.data = new Float32Array(max * 4);
    this.attr = new THREE.InstancedBufferAttribute(this.data, 4); this.attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aInst', this.attr);
    g.instanceCount = 0;
    this.max = max;
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...shared, uColor: { value: new THREE.Color(color) }, uTint: { value: new THREE.Color() }, uTintMix: { value: 0.25 }, uSway: { value: sway }, ...extra },
      vertexShader: SCATTER_VERT, fragmentShader: frag, side: sway ? THREE.DoubleSide : THREE.FrontSide,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.key = '';
  }
  hash(i, j, k) { let h = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k + this.salt, 83492791); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; }
  update(cx, cz) {
    const ci = Math.floor(cx / this.cell), cj = Math.floor(cz / this.cell);
    const key = ci + ',' + cj;
    if (key === this.key) return;
    this.key = key;
    const r = Math.ceil(this.radius / this.cell);
    let n = 0;
    for (let j = cj - r; j <= cj + r && n < this.max; ++j) for (let i = ci - r; i <= ci + r && n < this.max; ++i) {
      if (this.hash(i, j, 1) > this.chance) continue;
      const x = (i + this.hash(i, j, 2)) * this.cell, z = (j + this.hash(i, j, 3)) * this.cell;
      if (Math.abs(x) < Math.max(1.2, this.cell * 0.4)) continue;   // nada no caminho da câmara (mais folga para os grandes)
      const d = Math.hypot(x - cx, z - cz);
      if (d > this.radius) continue;
      const s = this.scale[0] + (this.scale[1] - this.scale[0]) * this.hash(i, j, 4) ** 2;
      this.data.set([x, z, this.hash(i, j, 5), s], 4 * n++);
    }
    this.mesh.geometry.instanceCount = n;
    this.attr.needsUpdate = true;
  }
}

export class Terrain {
  constructor(shared) {
    this.group = new THREE.Group();
    this.uniforms = { ...shared, uSandColor: { value: new THREE.Color() }, uRipple: { value: 1 }, uGlint: { value: 1 },
      uSandMap: { value: null }, uSandNormal: { value: null }, uHasSandMap: { value: 0 }, uSandMapScale: { value: 1.6 } };
    this.levels = LEVELS.map((L, li) => {
      const g = tileGeometry(L.size, L.segments);
      // Um ladrilho grosso subdividido pode estender o nível fino até um ladrilho grosso além do seu raio.
      const reach = L.radius + (LEVELS[li + 1]?.size ?? 0) * 1.5;
      const max = Math.ceil((2 * reach / L.size + 3) ** 2);
      const data = new Float32Array(max * 2);
      const attr = new THREE.InstancedBufferAttribute(data, 2); attr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aOffset', attr); g.instanceCount = 0;
      const m = new THREE.ShaderMaterial({ uniforms: { ...this.uniforms, uCell: { value: L.size / L.segments } }, vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
      this.group.add(mesh);
      return { ...L, data, attr, mesh, max };
    });
    this.scatter = [
      new Scatter(shared, stoneGeometry(), { cell: 3, chance: 0.22, radius: 45, scale: [0.08, 0.7], color: '#5A5048', sway: 0, salt: 11 }),
      new Scatter(shared, stoneGeometry(0), { cell: 0.9, chance: 0.18, radius: 12, scale: [0.025, 0.09], color: '#4E463F', sway: 0, salt: 47 }),
      new Scatter(shared, stoneGeometry(1), { cell: 7, chance: 0.3, radius: 70, scale: [0.6, 2.2], color: '#4A423C', sway: 0, salt: 61 }),
      new Scatter(shared, fulguriteGeometry(), { cell: 8, chance: 0.28, radius: 60, scale: [1.3, 3.2], color: '#3A3029', sway: 0, salt: 29, frag: FULGURITE_FRAG,
        extra: { uGlowColor: { value: new THREE.Color('#FF7A30') } } }),
    ];
    for (const s of this.scatter) this.group.add(s.mesh);
    this.key = '';
  }
  // Texturas CC0 opcionais (albedo.jpg + normal.jpg). Sem elas fica a areia procedimental; com elas
  // misturam-se por cima, em duas escalas para não se ver a repetição.
  async loadMaps(base, renderer) {
    const ok = async (u) => { try { const r = await fetch(u, { method: 'HEAD' }); return r.ok && !(r.headers.get('content-type') || '').includes('text/html'); } catch { return false; } };
    if (!(await ok(base + 'albedo.jpg')) || !(await ok(base + 'normal.jpg'))) return false;
    const loader = new THREE.TextureLoader();
    const [a, n] = await Promise.all([loader.loadAsync(base + 'albedo.jpg'), loader.loadAsync(base + 'normal.jpg')]);
    for (const t of [a, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); }
    a.colorSpace = THREE.SRGBColorSpace;
    this.uniforms.uSandMap.value = a; this.uniforms.uSandNormal.value = n; this.uniforms.uHasSandMap.value = 1;
    return true;
  }
  // Escolhe os ladrilhos: cada nível cobre do raio do nível anterior até ao seu, alinhado à grelha do seguinte.
  update(camera, params) {
    this.uniforms.uSandColor.value.setRGB(...params.sandColor);
    this.uniforms.uDustTint.value.setRGB(...params.sandColor);
    this.uniforms.uRipple.value = params.sandRipple; this.uniforms.uGlint.value = params.sandGlint;
    for (const s of this.scatter) {
      s.material.uniforms.uTint.value.setRGB(...params.sandColor);
      if (s.material.uniforms.uGlowColor && params.emberColor) s.material.uniforms.uGlowColor.value.setRGB(...params.emberColor);
      s.update(camera.x, camera.z);
    }
    const key = Math.floor(camera.x / 16) + ',' + Math.floor(camera.z / 16);
    if (key === this.key) return;
    this.key = key;
    // Ladrilhos grossos primeiro; os que ficam dentro do raio do nível mais fino são subdivididos.
    const emit = (level, x0, z0, forced = false) => {
      const L = this.levels[level];
      const cx = x0 + L.size / 2, cz = z0 + L.size / 2;
      const inner = level > 0 ? this.levels[level - 1] : null;
      // Distância do ponto mais próximo do ladrilho à câmara.
      const dx = Math.max(Math.abs(cx - camera.x) - L.size / 2, 0), dz = Math.max(Math.abs(cz - camera.z) - L.size / 2, 0);
      const near = Math.hypot(dx, dz);
      if (inner && near < inner.radius) {
        const k = L.size / inner.size;
        for (let j = 0; j < k; ++j) for (let i = 0; i < k; ++i) emit(level - 1, x0 + i * inner.size, z0 + j * inner.size, true);
        return;
      }
      if ((near > L.radius && !forced) || L.count >= L.max) return;
      L.data[2 * L.count] = x0; L.data[2 * L.count + 1] = z0; ++L.count;
    };
    for (const L of this.levels) L.count = 0;
    const top = this.levels[this.levels.length - 1], r = Math.ceil(top.radius / top.size);
    const ti = Math.floor(camera.x / top.size), tj = Math.floor(camera.z / top.size);
    for (let j = tj - r; j <= tj + r; ++j) for (let i = ti - r; i <= ti + r; ++i) emit(this.levels.length - 1, i * top.size, j * top.size);
    for (const L of this.levels) { L.mesh.geometry.instanceCount = L.count; L.attr.needsUpdate = true; }
  }
  triangles() {
    let t = 0;
    for (const L of this.levels) t += L.count * (L.segments * L.segments * 2 + L.segments * 8);
    for (const s of this.scatter) t += s.mesh.geometry.instanceCount * (s.mesh.geometry.index ? s.mesh.geometry.index.count : s.mesh.geometry.attributes.position.count) / 3;
    return t;
  }
}
