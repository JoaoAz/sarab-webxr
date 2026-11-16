// Rochas digitalizadas (Poly Haven, CC0), descarregadas por tools/fetch-rocks.mjs para public/models/rocks/.
// Cada rocha vem simplificada, com a base em y = 0 e tamanho máximo 1; aqui desenha-se por instâncias (uma
// malha por rocha), nos mesmos sítios que o campo de formações calculou. A textura de cor é a da digitalização,
// aquecida para o tom do deserto; pó nas faces viradas para cima e junto ao chão; luz lateral e contraluz nas
// bordas para as formas terem volume mesmo dentro do nevoeiro.
import * as THREE from 'three';
import { NOISE, FOG, LIGHTING } from '../shaderlib.js';
import { duneHeight } from '../dunes.js';

const VERT = /* glsl */ `
varying vec3 vWorld; varying vec3 vNormal; varying vec2 vUv; varying float vBase; varying float vSize;
uniform float uLevitate; uniform float uTime; uniform vec3 uLevitateCfg;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vec3 nw = mat3(m) * normal;
  vec3 base = m[3].xyz;
  float lift = 0.0;
  // Levitação: a rocha inteira sobe até à sua altura (~uLevitateCfg.x), cada vez mais devagar, e roda
  // lentamente em torno do seu centro, num eixo inclinado (como sem gravidade).
  if (uLevitate > 0.0) {
    float sd = fract(sin(dot(base.xz, vec2(12.9898, 78.233))) * 43758.5453);
    lift = uLevitateCfg.x * (0.7 + 0.5 * sd) * (1.0 - exp(-uLevitate / uLevitateCfg.y))
         + min(1.0, uLevitate / 15.0) * 0.5 * sin(uTime * (0.12 + 0.1 * sd) + sd * 30.0);
    float a = sd * 40.0;
    vec3 ax = normalize(vec3(cos(a), 0.8 + 0.8 * fract(sd * 13.0), sin(a)));
    float ang = uLevitate * uLevitateCfg.z * (0.0025 + 0.0035 * sd) * (fract(sd * 7.0) < 0.5 ? -1.0 : 1.0);
    float c = cos(ang), sn = sin(ang);
    vec3 cen = base + vec3(0.0, 0.3 * length(m[1].xyz), 0.0);
    vec3 q = w.xyz - cen;
    w.xyz = cen + q * c + cross(ax, q) * sn + ax * dot(ax, q) * (1.0 - c) + vec3(0.0, lift, 0.0);
    nw = nw * c + cross(ax, nw) * sn + ax * dot(ax, nw) * (1.0 - c);
  }
  vWorld = w.xyz; vNormal = normalize(nw); vUv = uv;
  vBase = base.y + lift; vSize = length(m[1].xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */ `
${NOISE}
${FOG}
${LIGHTING}
uniform sampler2D uMap; uniform float uHasMap; uniform vec3 uDustTint; uniform vec3 uWarm;
varying vec3 vWorld; varying vec3 vNormal; varying vec2 vUv; varying float vBase; varying float vSize;
void main() {
  // As digitalizações abertas (falésias) veem-se dos dois lados: por dentro, a normal vira-se para quem olha.
  float amount = fogAmount(vWorld);
  float far = 1.0 - smoothstep(0.62, 0.93, amount);
  if (far < 0.004) discard;
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = normalize(uCameraPos - vWorld);
  vec3 tex = uHasMap > 0.5 ? texture2D(uMap, vUv).rgb : vec3(0.35, 0.3, 0.26);
  // Aquecer a pedra para o deserto, sem perder o desenho da digitalização.
  float lum = dot(tex, vec3(0.3, 0.55, 0.15));
  vec3 albedo = mix(tex, lum * uWarm * 2.2, 0.55);
  float h = (vWorld.y - vBase) / max(vSize, 1.0);
  float dust = smoothstep(0.55, 0.95, n.y) * 0.6 + (1.0 - smoothstep(0.0, 0.08, h)) * 0.5;
  // O pó tinge mas não tapa o desenho da pedra.
  albedo = mix(albedo, uDustTint * (0.45 + 1.5 * lum), clamp(dust, 0.0, 0.6));
  float ao = mix(0.55, 1.0, smoothstep(0.0, 0.35, h));
  vec3 col = lightAt(vWorld, n, albedo, 0.05) * ao;
  // Contraluz: as bordas viradas para a luz acendem; dá volume à silhueta.
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  float back = 0.35 + 0.65 * max(dot(-V, uLightDir), 0.0);
  col += uLightColor * rim * back * 0.35 * (0.5 + 0.5 * max(dot(n, uLightDir), 0.0));
  col += uAmbientSky * rim * 0.12;
  col *= 1.35;
  // O nevoeiro nunca apaga a pedra toda: fica ~15% do relevo para não ler como um recorte plano.
  // Muito ao longe a pedra dissolve-se no ar em vez de ficar um recorte liso da cor do nevoeiro.
  // O nevoeiro da pedra não leva o clarão do astro (senão a pedra ao longe fica mais clara do que o céu atrás).
  vec3 fogged = mix(col, uFogColor, clamp(amount, 0.0, 1.0));
  gl_FragColor = vec4(mix(fogged, col, 0.15), far);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Uma digitalização fechada tem a soma das normais (pesadas pela área) ≈ 0; numa aberta, a soma aponta para o
// lado que existe (o contrário do buraco). Devolve essa direção em xz, ou null se a malha for fechada.
function openFront(pos, idx) {
  let sx = 0, sz = 0, total = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < idx.length; i += 3) {
    a.fromArray(pos, idx[i] * 3); b.fromArray(pos, idx[i + 1] * 3); c.fromArray(pos, idx[i + 2] * 3);
    b.sub(a); c.sub(a); b.cross(c);
    sx += b.x; sz += b.z; total += b.length();
  }
  const open = Math.hypot(sx, sz) / Math.max(total, 1e-9);
  return open > 0.04 ? Math.atan2(sx, sz) : null;
}

export async function loadScanRocks(base = 'models/rocks/') {
  let index;
  try {
    const r = await fetch(base + 'index.json');
    if (!r.ok) return null;
    index = await r.json();
  } catch { return null; }
  const loader = new THREE.TextureLoader();
  const rocks = [];
  for (const e of index.rocks ?? []) {
    if (e.tris > 30000) { console.warn('rocha pesada demais para o Quest, salto:', e.slug, e.tris); continue; }
    // Lajes finas (faces de falésia digitalizadas só de um lado) leem como cartão recortado: fora.
    if (e.dims && Math.min(...e.dims) / Math.max(...e.dims) < 0.2) { console.warn('rocha demasiado plana, salto:', e.slug); continue; }
    try {
      const buf = await (await fetch(base + e.slug + '.bin')).arrayBuffer();
      const v = e.verts, t = e.tris;
      const pos = new Float32Array(buf, 0, v * 3), nor = new Float32Array(buf, v * 12, v * 3), uv = new Float32Array(buf, v * 24, v * 2);
      const idx = new Uint32Array(buf, v * 32, t * 3);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      let map = null;
      if (e.texture) {
        map = await loader.loadAsync(base + e.texture);
        map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      }
      rocks.push({ ...e, geometry: g, map, front: openFront(pos, idx) });
    } catch (err) { console.warn('rocha', e.slug, err); }
  }
  return rocks.length ? rocks : null;
}

// Alcance: para lá de ~700 m até o nevoeiro mais ralo da peça já as dissolveu por completo.
const AHEAD = 700, BEHIND = 300;

export class ScanRocks {
  // placements: [{ x, z, size, monument }]; size = maior dimensão em metros.
  constructor(shared, rocks, placements) {
    this.group = new THREE.Group();
    this.items = [];
    let seed = 4242;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const byRock = rocks.map(() => []);
    for (const p of placements) {
      const k = Math.floor(rnd() * rocks.length), r = rocks[k];
      // Algumas mais altas do que largas (esticadas um pouco na vertical) para lerem como torres de pedra.
      // Largura até ~0,8 do tamanho; altura alvo 0,5–0,8 do tamanho (as digitalizações são mais largas do que
      // altas), com a vertical esticada no máximo 1,8×.
      const s = p.size * 0.8 / Math.max(r.dims[0], r.dims[2]);
      const want = p.size * (0.5 + 0.3 * rnd());
      const stretch = Math.min(1.8, Math.max(1, want / (r.dims[1] * s)));
      // As abertas viram a face que existe para o caminho, um pouco para quem vem (o buraco fica escondido atrás).
      const rndYaw = rnd() * Math.PI * 2;
      const yaw = r.front === null ? rndYaw : Math.atan2(-p.x, 0.5 * Math.abs(p.x)) - r.front + (rndYaw / (Math.PI * 2) - 0.5) * 0.5;
      const half = Math.max(r.dims[0], r.dims[2]) * s * 0.35;
      let ground = Infinity;
      for (const [dx, dz] of [[0, 0], [half, 0], [-half, 0], [0, half], [0, -half]]) ground = Math.min(ground, duneHeight(p.x + dx, p.z + dz));
      const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x, ground - p.size * 0.03, p.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(s, s * stretch, s));
      byRock[k].push({ m, z: p.z });
    }
    rocks.forEach((r, k) => {
      if (!byRock[k].length) return;
      const mat = new THREE.ShaderMaterial({
        uniforms: { ...shared, uMap: { value: r.map }, uHasMap: { value: r.map ? 1 : 0 }, uWarm: { value: new THREE.Color('#C08A5C') } },
        vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: true,
      });
      const mesh = new THREE.InstancedMesh(r.geometry, mat, byRock[k].length);
      byRock[k].forEach((it, i) => mesh.setMatrixAt(i, it.m));
      mesh.frustumCulled = false; mesh.renderOrder = 1;
      this.group.add(mesh);
      this.items.push({ mesh, list: byRock[k] });
    });
    this.lastZ = Infinity;
  }
  // Só se desenham as que estão ao alcance do nevoeiro (as outras nem vão para a placa gráfica).
  update(cameraZ) {
    if (Math.abs(cameraZ - this.lastZ) < 20) return;
    this.lastZ = cameraZ;
    for (const { mesh, list } of this.items) {
      let n = 0;
      for (const it of list) if (it.z > cameraZ - AHEAD && it.z < cameraZ + BEHIND) mesh.setMatrixAt(n++, it.m);
      mesh.count = n; mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
