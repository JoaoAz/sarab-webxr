// Dunas: heightfield com ruído calculado no shader (duneHeight), desenhado em ladrilhos fixos no mundo com
// quatro níveis de detalhe em anéis centrados na câmara e passagem suave entre grelhas (sem fendas nem saltos).
// Areia: ondulações finas no normal, brilho de grãos e resposta ao olhar (família «areia do chão»).
// Também aqui: pedras soltas gastas pelo vento com sombras de contacto (AO), espalhadas em células à volta da câmara.
import * as THREE from 'three';
import { NOISE, TNOISE, DUNES, FOG, GAZE, LIGHTING, FAMILY_DEFINES, BUMP, ROCK, LEVITATE, TUBE_COMMON, GRADE, GRADE_END } from './shaderlib.js';

// Níveis: tamanho do ladrilho (m), segmentos por lado, raio até onde se usa (m).
// Células: 0,67 m, 2 m, 8 m e 32 m — cada uma divide o tamanho do ladrilho anterior para encaixe exato.
const LEVELS = [
  { size: 16, segments: 24, radius: 22 },
  { size: 32, segments: 16, radius: 150 },
  { size: 64, segments: 8, radius: 750 },
  { size: 128, segments: 4, radius: 2600 },
];

function tileGeometry(size, segments) {
  const pos = [], idx = [];
  const n = segments + 1;
  for (let j = 0; j < n; ++j) for (let i = 0; i < n; ++i) pos.push(i / segments * size, 0, j / segments * size);
  for (let j = 0; j < segments; ++j) for (let i = 0; i < segments; ++i) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // Saias verticais em cada lado (y < -0.5 marca o vértice de baixo).
  const edge = (list) => {
    const base = pos.length / 3;
    for (const k of list) pos.push(pos[3 * k], -1, pos[3 * k + 2]);
    for (let i = 0; i + 1 < list.length; ++i) {
      const top0 = list[i], top1 = list[i + 1], bot0 = base + i, bot1 = base + i + 1;
      idx.push(top0, bot0, top1, top1, bot0, bot1);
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
uniform vec3 uCameraPos;
uniform vec4 uCellV;    // x: passo deste nível, y: passo do seguinte, z..w: início e fim da passagem (m)
varying vec3 vWorld; varying vec3 vNormal;
void main() {
  vec2 xz = aOffset + position.xz;
  float m = uCellV.w > 0.0 ? smoothstep(uCellV.z, uCellV.w, distance(xz, uCameraPos.xz)) : 0.0;
  vec2 snapped = floor(xz / uCellV.y + 0.5) * uCellV.y;
  if (m >= 0.999) xz = snapped; else if (m > 0.0) xz = mix(xz, snapped, m);
  float h = duneHeight(xz);
  float e = max(m >= 0.999 ? uCellV.y : mix(uCellV.x, uCellV.y, m), 2.0);
  float hx = duneHeight(xz + vec2(e, 0.0)), hz = duneHeight(xz + vec2(0.0, e));
  vNormal = normalize(vec3(h - hx, e, h - hz));
  if (position.y < -0.5) h -= max(3.0, 2.0 * uCellV.y);
  vWorld = vec3(xz.x, h, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const TERRAIN_FRAG = /* glsl */ `
${NOISE}
${TNOISE}
${FAMILY_DEFINES}
${FOG}
${GAZE}
${LIGHTING}
${BUMP}
${TUBE_COMMON}
${GRADE}
uniform vec3 uSandColor; uniform float uRipple; uniform float uGlint; uniform float uRealTime; uniform float uBass;
uniform sampler2D uSandMap; uniform sampler2D uSandNormal; uniform float uHasSandMap; uniform float uSandMapScale;
varying vec3 vWorld; varying vec3 vNormal;
void main() {
  if (ghostDiscard(true)) discard;
  // Onde o nevoeiro já tapa tudo (longe), não vale a pena calcular a areia.
  if (fogAmount(vWorld) > 0.992) {
    gl_FragColor = vec4(glitchColour(applyFog(vec3(0.0), vWorld), vWorld), 1.0);
    ${GRADE_END}
    return;
  }
  vec3 n = normalize(vNormal);
  vec2 xz = vWorld.xz;
  vec3 V = normalize(uCameraPos - vWorld);
  float dist = length(uCameraPos - vWorld);
  float f1 = detailFade(xz, 9.0), f2 = detailFade(xz, 30.0), f3 = detailFade(xz, 90.0), f4 = detailFade(xz, 260.0);
  // Sulcos que se abrem onde se olha (família areia, propriedade part).
  float touch = gazeTouch(vWorld) * familyPresent(FAM_AREIA);
  float part = respond(FAM_AREIA, PR_PART) * touch;
  bool fine = f1 > 0.002 || part > 0.0, macro = dist < 60.0;
  float ripple = 0.0, patchy = 0.0, breakup = 0.0, macroH = 0.0;
  if (fine || macro) {
    vec2 rdir = normalize(vec2(0.82, 0.57) + (vec2(fbm2n(xz * 0.03), fbm2n(xz * 0.03 + 5.0)) - 0.5) * 0.9);
    float warp = fbm(xz * 0.9) * 9.0 + fbm2n(xz * 0.11) * 24.0;
    if (fine) {
      float saw = fract((dot(xz, rdir) * 48.0 + warp) / 6.2831853);
      ripple = saw < 0.72 ? saw / 0.72 : (1.0 - saw) / 0.28;
      patchy = smoothstep(0.3, 0.65, tfbm3n(xz * 0.35 + 2.0));
      breakup = smoothstep(0.3, 0.7, vnoise(xz * 1.6 + 31.0)) * (0.55 + 0.45 * vnoise(xz * 5.0));
    }
    if (macro) {
      float macroRip = smoothstep(0.55, 0.8, tfbm2n(xz * 0.05 + 17.0));
      macroH = 0.012 * sin(dot(xz, rdir) * 3.1 + warp * 0.25) * macroRip * (1.0 - smoothstep(25.0, 60.0, dist)) * uRipple;
    }
  }
  // Cascalho: pedrinhas de 1–3 cm espalhadas em manchas (centro sempre dentro da célula, sem cortes a direito).
  float pebble = 0.0, gr = 0.0;
  if (f2 > 0.002) {
    vec2 gc = xz * 14.0; vec2 gcell = floor(gc);
    float gravelZone = smoothstep(0.45, 0.75, tfbm2n(xz * 0.12 + 13.0));
    gr = hash12(gcell + 4.0);
    pebble = (1.0 - smoothstep(0.07, 0.24, length(fract(gc) - (0.24 + 0.52 * hash22(gcell))))) * step(1.0 - 0.35 * gravelZone - 0.04, gr) * f2;
  }
  float h = 0.0065 * ripple * patchy * breakup * uRipple * f1 * (1.0 + 2.5 * part) + macroH + 0.02 * fbm(xz * 2.2) * detailFade(xz, 2.2) + 0.008 * pebble;
  if (f1 > 0.002) h += 0.006 * fbm(xz * 7.0 + 9.0) * f1;
  if (f2 > 0.002) h += 0.004 * (vnoise(xz * 30.0) - 0.5) * f2;
  if (f3 > 0.002) h += 0.0015 * (vnoise(xz * 90.0) - 0.5) * f3;
  vec3 nn = bumpNormal(vWorld, n, h, 1.0);
  // De raspão (cristas ao longe) fica o normal da malha para evitar riscos escuros.
  nn = normalize(mix(n, nn, smoothstep(0.03, 0.25, abs(dot(n, V)))));
  float speck = 0.0;
  if (f3 > 0.002) speck = (hash12(floor(xz * 220.0)) - 0.5) * f4 + (hash12(floor(xz * 70.0) + 3.0) - 0.5) * 0.7 * f3;
  vec3 albedo = uSandColor * (0.72 + 0.5 * tfbm(xz * 0.21)) * (0.9 + 0.2 * tfbm3n(xz * 1.7 + 4.0));
  albedo *= 1.0 + 0.28 * speck;
  albedo *= mix(1.0, 0.9 + 0.1 * ripple, patchy * breakup * f1 * uRipple);
  albedo = mix(albedo, uSandColor * vec3(0.55, 0.5, 0.46) * (0.6 + 0.8 * gr), pebble);
  albedo = mix(albedo, albedo * vec3(0.92, 0.9, 0.95), smoothstep(0.55, 0.8, tfbm2n(xz * 0.06 + 21.0)));
  if (uHasSandMap > 0.5) {
    vec2 uvA = xz / uSandMapScale, uvB = xz / (uSandMapScale * 4.7) + 0.37;
    vec3 tex = mix(texture2D(uSandMap, uvA).rgb, texture2D(uSandMap, uvB).rgb, 0.35);
    float lum = dot(tex, vec3(0.299, 0.587, 0.114));
    albedo *= tex / max(0.18, 0.5 * lum + 0.25) * 0.6 + 0.4;
    vec3 tn = texture2D(uSandNormal, uvA).xyz * 2.0 - 1.0;
    nn = normalize(nn + vec3(tn.x, 0.0, -tn.y) * 0.6 * f1);
  }
  albedo *= 1.0 - 0.3 * part * ripple;
  vec3 col = lightAt(vWorld, nn, albedo, 0.15);
  col *= 0.8 + 0.2 * smoothstep(-0.2, 0.4, dot(nn, uLightDir));
  vec2 cell = floor(xz * 90.0);
  float glintNear = (1.0 - smoothstep(1.0, 5.0, dist)) * f4;
  if (hash12(cell) > 0.985 && glintNear > 0.0) {
    vec3 facet = normalize(n + (vec3(hash12(cell + 3.1), hash12(cell + 7.7), hash12(cell + 1.3)) - 0.5) * 1.4);
    float spark = pow(max(dot(facet, normalize(uLightDir + V)), 0.0), 120.0);
    float light = respond(FAM_AREIA, PR_LIGHT) * touch;
    col += uLightColor * spark * glintNear * uGlint * (0.8 + 5.0 * light);
  }
  col = glitchColour(applyFog(col, vWorld), vWorld);
  gl_FragColor = vec4(col, 1.0);
  ${GRADE_END}
}`;

// ---- pedras soltas gastas pelo vento e sombras de contacto (AO) ----
const SCATTER_VERT = /* glsl */ `
${NOISE}
${DUNES}
${LEVITATE}
attribute vec4 aInst;    // x, z, semente, escala
uniform vec3 uCameraPos; uniform float uTime; uniform float uRange;
varying vec3 vWorld; varying vec3 vNormal; varying float vSeed; varying float vHeight;
void main() {
  float edge = 1.0 - smoothstep(0.75 * uRange, 0.98 * uRange, distance(aInst.xy, uCameraPos.xz));
  float s = aInst.w * edge, a = aInst.z * 6.2831853;
  mat2 r = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec3 stretch = vec3(0.75 + 0.5 * fract(aInst.z * 13.7), 0.6 + 0.7 * fract(aInst.z * 29.3), 0.75 + 0.5 * fract(aInst.z * 41.9));
  vec3 p = position * stretch * s;
  p.xz = r * p.xz;
  vec3 nrm = normalize(normal / stretch); nrm.xz = r * nrm.xz;
  float lift = 0.0;
  float lev = levitateTime(aInst.xy, clamp(log(aInst.w / 0.025) / log(28.0), 0.0, 1.0), aInst.z);
  float aheadS = uCameraPos.z - aInst.y;
  lev *= aheadS > 0.0 ? 1.0 - smoothstep(0.3 * uRange, 0.8 * uRange, distance(aInst.xy, uCameraPos.xz)) : 1.0;
  if (lev > 0.0) {
    float sd = fract(aInst.z * 7.31 + 0.17);
    lift = uLevitateCfg.x * (0.55 + 0.6 * sd) * (1.0 - exp(-lev / uLevitateCfg.y));
    float wob = min(1.0, lev / 12.0) * uFloat;
    lift += wob * clamp(s * 1.5, 0.08, 0.5) * (sin(uTime * (0.6 + 0.4 * sd) + aInst.z * 40.0) + 0.4 * sin(uTime * (1.3 + 0.5 * sd) + aInst.z * 13.0));
    p.xz += wob * clamp(s * 0.8, 0.05, 0.3) * vec2(sin(uTime * (0.4 + 0.2 * sd) + aInst.z * 21.0), cos(uTime * (0.35 + 0.25 * sd) + aInst.z * 7.0));
    vec3 ax = normalize(vec3(sin(aInst.z * 91.0), 0.6, cos(aInst.z * 53.0)));
    float ang = lev * uLevitateCfg.z * (0.012 + 0.024 * sd) * (sd < 0.5 ? -1.0 : 1.0);
    float c = cos(ang), sn = sin(ang);
    vec3 cen = vec3(0.0, 0.25 * s, 0.0);
    vec3 q = p - cen;
    p = cen + q * c + cross(ax, q) * sn + ax * dot(ax, q) * (1.0 - c);
    nrm = nrm * c + cross(ax, nrm) * sn + ax * dot(ax, nrm) * (1.0 - c);
  }
  float h = duneHeight(aInst.xy) + lift;
  vWorld = vec3(aInst.x + p.x, h + p.y, aInst.y + p.z);
  vNormal = nrm; vSeed = aInst.z; vHeight = position.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const SCATTER_FRAG = /* glsl */ `
${NOISE}
${FAMILY_DEFINES}
${FOG}
${LIGHTING}
${BUMP}
${ROCK}
${TUBE_COMMON}
${GRADE}
uniform vec3 uColor; uniform vec3 uTint; uniform float uTintMix;
varying vec3 vWorld; varying vec3 vNormal; varying float vSeed; varying float vHeight;
void main() {
  if (ghostDiscard(true)) discard;
  vec3 n = normalize(vNormal);
  vec3 base = mix(uColor, uTint, uTintMix) * (0.75 + 0.5 * vSeed);
  RockSample r = rockSurface(vWorld * 3.0, n, base, vHeight * 4.0);
  vec3 col = lightAt(vWorld, r.n, r.albedo, 0.2);
  // Oclusão de ambiente junto à areia e nas faces viradas para baixo.
  float ao = mix(0.3, 1.0, smoothstep(-0.08, 0.32, vHeight)) * mix(0.55, 1.0, smoothstep(-0.6, 0.3, n.y));
  col *= ao;
  col = glitchColour(applyFog(col, vWorld), vWorld);
  gl_FragColor = vec4(col, 1.0);
  ${GRADE_END}
}`;

// Sombra de contacto das pedras soltas (shaders/scatter_ao.*): mancha escura na areia que apaga ao levitar.
const SCATTER_AO_VERT = /* glsl */ `
${NOISE}
${DUNES}
${LEVITATE}
attribute vec4 aInst;
uniform vec3 uCameraPos; uniform float uRange;
varying vec2 vUv; varying vec3 vWorld; varying float vFade;
void main() {
  vec2 c = position.xz;   // -1..1
  float edge = 1.0 - smoothstep(0.75 * uRange, 0.98 * uRange, distance(aInst.xy, uCameraPos.xz));
  float s = aInst.w * edge, a = aInst.z * 6.2831853;
  mat2 r = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec3 stretch = vec3(0.75 + 0.5 * fract(aInst.z * 13.7), 0.6 + 0.7 * fract(aInst.z * 29.3), 0.75 + 0.5 * fract(aInst.z * 41.9));
  vec2 xz = aInst.xy + r * (c * stretch.xz * s * 0.85);
  float fade = edge;
  float lev = levitateTime(aInst.xy, clamp(log(max(aInst.w, 0.001) / 0.025) / log(28.0), 0.0, 1.0), aInst.z);
  float aheadS = uCameraPos.z - aInst.y;
  lev *= aheadS > 0.0 ? 1.0 - smoothstep(0.3 * uRange, 0.8 * uRange, distance(aInst.xy, uCameraPos.xz)) : 1.0;
  if (lev > 0.0) {
    float sd = fract(aInst.z * 7.31 + 0.17);
    float lift = uLevitateCfg.x * (0.55 + 0.6 * sd) * (1.0 - exp(-lev / uLevitateCfg.y));
    fade *= exp(-lift / max(s * 0.6, 0.02));
  }
  vUv = c; vFade = fade;
  vWorld = vec3(xz.x, duneHeight(xz) + 0.004 + 0.02 * s, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const SCATTER_AO_FRAG = /* glsl */ `
${FOG}
${TUBE_COMMON}
varying vec2 vUv; varying vec3 vWorld; varying float vFade;
void main() {
  if (ghostDiscard(true)) discard;
  float d = length(vUv);
  if (d > 1.0 || vFade < 0.003) discard;
  float soft = pow(1.0 - smoothstep(0.3, 1.0, d), 1.6);
  float core = 1.0 - smoothstep(0.25, 0.6, d);
  float a = (0.5 * soft + 0.35 * core) * vFade * (1.0 - fogAmount(vWorld));
  if (a < 0.003) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`;

// Pedra de deserto gasta pelo vento (port de stoneGeometry em terrain.cpp).
function stoneNoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const h = (dx, dy, dz) => {
    const n = Math.sin((ix + dx) * 127.1 + (iy + dy) * 311.7 + (iz + dz) * 74.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const x00 = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * ux;
  const x10 = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * ux;
  const x01 = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * ux;
  const x11 = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * ux;
  const y0 = x00 + (x10 - x00) * uy, y1 = x01 + (x11 - x01) * uy;
  return (y0 + (y1 - y0) * uz) * 2 - 1;
}
function stoneGeometry(detail = 2) {
  const base = new THREE.IcosahedronGeometry(1, detail);
  const g = base.index ? base.toNonIndexed() : base;
  const p = g.attributes.position;
  const cutN = [new THREE.Vector3(0.75, 0.35, 0.2).normalize(), new THREE.Vector3(-0.3, 0.45, -0.8).normalize()];
  const cutD = [0.36, 0.4];
  const flat = new Float32Array(p.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; ++i) {
    v.fromBufferAttribute(p, i).normalize();
    const r = 0.5 * (1 + 0.2 * stoneNoise(v.x * 1.3 + 3, v.y * 1.3 + 3, v.z * 1.3 + 3)
      + 0.07 * stoneNoise(v.x * 4.1 + 11, v.y * 4.1 + 11, v.z * 4.1 + 11)
      + 0.022 * stoneNoise(v.x * 11 + 5, v.y * 11 + 5, v.z * 11 + 5));
    v.multiplyScalar(r);
    for (let c = 0; c < 2; ++c) {
      const s = v.dot(cutN[c]);
      if (s > cutD[c] - 0.04) {
        const over = s - (cutD[c] - 0.04), soft = over * over / (over + 0.04);
        v.addScaledVector(cutN[c], -(over - soft * 0.5));
        flat[i] = Math.max(flat[i], Math.min(1, over / 0.06));
        v.addScaledVector(cutN[c], 0.006 * stoneNoise(v.x * 9, v.y * 9, v.z * 9));
      }
    }
    v.y = v.y * 0.62 + 0.1;
    if (v.y < 0) v.y *= 0.35;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // Normais: suaves nas zonas gastas, planas nas fraturas.
  const key = (x, y, z) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
  const smooth = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
  const faceN = [];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    ab.subVectors(b, a); ac.subVectors(c, a); fn.crossVectors(ab, ac);
    faceN.push(fn.clone());
    for (let k = 0; k < 3; ++k) {
      const idx = i + k, ks = key(p.getX(idx), p.getY(idx), p.getZ(idx));
      let acc = smooth.get(ks);
      if (!acc) { acc = new THREE.Vector3(); smooth.set(ks, acc); }
      acc.add(fn);
    }
  }
  const nrm = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const f = faceN[i / 3];
    const fLen = f.length();
    if (fLen > 1e-12) f.divideScalar(fLen); else f.set(0, 1, 0);
    for (let k = 0; k < 3; ++k) {
      const idx = i + k, s = smooth.get(key(p.getX(idx), p.getY(idx), p.getZ(idx))).clone();
      const sLen = s.length();
      if (sLen > 1e-12) s.divideScalar(sLen); else s.copy(f);
      s.lerp(f, 0.8 * flat[idx]).normalize();
      nrm[3 * idx] = s.x; nrm[3 * idx + 1] = s.y; nrm[3 * idx + 2] = s.z;
    }
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.deleteAttribute('uv');
  return g;
}

function aoQuadGeometry() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  return g;
}

class Scatter {
  constructor(shared, geometry, { cell, chance, radius, scale, color, salt }) {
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
      uniforms: { ...shared, uColor: { value: new THREE.Color(color) }, uTint: { value: new THREE.Color() }, uTintMix: { value: 0.25 }, uRange: { value: radius } },
      vertexShader: SCATTER_VERT, fragmentShader: SCATTER_FRAG,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -20;
    // Sombra de contacto partilhando o mesmo buffer de instâncias.
    const aog = aoQuadGeometry();
    aog.setAttribute('aInst', this.attr);
    aog.instanceCount = 0;
    this.aoMaterial = new THREE.ShaderMaterial({
      uniforms: { ...shared, uRange: { value: radius } },
      vertexShader: SCATTER_AO_VERT, fragmentShader: SCATTER_AO_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.aoMesh = new THREE.Mesh(aog, this.aoMaterial);
    this.aoMesh.frustumCulled = false;
    this.aoMesh.renderOrder = -19;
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
      if (Math.abs(x) < Math.max(1.2, this.cell * 0.4)) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (d > this.radius) continue;
      const s = this.scale[0] + (this.scale[1] - this.scale[0]) * this.hash(i, j, 4) ** 2;
      this.data.set([x, z, this.hash(i, j, 5), s], 4 * n++);
    }
    this.mesh.geometry.instanceCount = n;
    this.aoMesh.geometry.instanceCount = n;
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
      const reach = L.radius + (LEVELS[li + 1]?.size ?? 0) * 1.5;
      const max = Math.ceil((2 * reach / L.size + 3) ** 2);
      const data = new Float32Array(max * 2);
      const attr = new THREE.InstancedBufferAttribute(data, 2); attr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aOffset', attr); g.instanceCount = 0;
      const cell = L.size / L.segments;
      const next = LEVELS[li + 1];
      const cellV = next
        ? new THREE.Vector4(cell, next.size / next.segments, L.radius * 0.72, L.radius - 2.0 - cell)
        : new THREE.Vector4(cell, cell, 0, 0);
      const m = new THREE.ShaderMaterial({ uniforms: { ...this.uniforms, uCellV: { value: cellV } }, vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
      mesh.renderOrder = -30 + li;
      this.group.add(mesh);
      return { ...L, data, attr, mesh, max };
    });
    this.scatter = [
      new Scatter(shared, stoneGeometry(1), { cell: 3, chance: 0.22, radius: 95, scale: [0.08, 0.7], color: '#5A5048', salt: 11 }),
      new Scatter(shared, stoneGeometry(1), { cell: 0.9, chance: 0.18, radius: 24, scale: [0.025, 0.09], color: '#4E463F', salt: 47 }),
    ];
    for (const s of this.scatter) { this.group.add(s.mesh, s.aoMesh); }
    this.key = '';
  }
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
  update(camera, params) {
    this.uniforms.uSandColor.value.setRGB(...params.sandColor);
    this.uniforms.uDustTint.value.setRGB(...params.sandColor);
    this.uniforms.uRipple.value = params.sandRipple; this.uniforms.uGlint.value = params.sandGlint;
    for (const s of this.scatter) {
      s.material.uniforms.uTint.value.setRGB(...params.sandColor);
      s.update(camera.x, camera.z);
    }
    const key = Math.floor(camera.x) + ',' + Math.floor(camera.z);
    if (key === this.key) return;
    this.key = key;
    const emit = (level, x0, z0, forced = false) => {
      const L = this.levels[level];
      const cx = x0 + L.size / 2, cz = z0 + L.size / 2;
      const inner = level > 0 ? this.levels[level - 1] : null;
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
    for (const L of this.levels) {
      const order = Array.from({ length: L.count }, (_, i) => [L.data[2 * i], L.data[2 * i + 1]])
        .sort((a, b) => Math.hypot(a[0] + L.size / 2 - camera.x, a[1] + L.size / 2 - camera.z) - Math.hypot(b[0] + L.size / 2 - camera.x, b[1] + L.size / 2 - camera.z));
      order.forEach((o, i) => { L.data[2 * i] = o[0]; L.data[2 * i + 1] = o[1]; });
      L.mesh.geometry.instanceCount = L.count; L.attr.needsUpdate = true;
    }
  }
  triangles() {
    let t = 0;
    for (const L of this.levels) t += L.count * (L.segments * L.segments * 2 + L.segments * 8);
    for (const s of this.scatter) t += s.mesh.geometry.instanceCount * (s.mesh.geometry.index ? s.mesh.geometry.index.count : s.mesh.geometry.attributes.position.count) / 3;
    return t;
  }
}
