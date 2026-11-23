// Rochas digitalizadas (Poly Haven, CC0), com assentamento pela orla de baixo, passagem de profundidade
// (base sempre opaca, metade de baixo fundida na cor do chão), levitação escalonada que parte do chão
// ao aproximar e flutuação sem gravidade (port de sarab-native/src/scenes/rocks.cpp + shaders/rocks.*).
import * as THREE from 'three';
import { NOISE, DUNES, FOG, LIGHTING, LEVITATE, TUBE_COMMON, GRADE, GRADE_END } from '../shaderlib.js';
import { duneHeight } from '../dunes.js';

const VERT = /* glsl */ `
${NOISE}
${LEVITATE}
uniform vec3 uCameraPos; uniform float uTime;
varying vec3 vWorld; varying vec3 vNormal; varying vec2 vUv; varying float vBase; varying float vSize;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vec3 nw = mat3(m) * normal;
  vec3 base = m[3].xyz;
  float sd = hash12(floor(base.xz * 8.0));
  float lift = 0.0, lev = levitateTime(base.xz, 1.0, sd);
  // As rochas à frente ainda estão no chão e começam a subir quando nos aproximamos.
  float ahead = uCameraPos.z - base.z;
  lev *= ahead > 0.0 ? 1.0 - smoothstep(220.0, 650.0, ahead) : 1.0;
  if (lev > 0.0) {
    float fl = min(1.0, lev / 15.0) * uFloat, size = length(m[1].xyz);
    float amp = clamp(size * 0.06, 0.4, 1.6);
    lift = uLevitateCfg.x * (0.7 + 0.5 * sd) * (1.0 - exp(-lev / uLevitateCfg.y))
         + fl * amp * (sin(uTime * (0.42 + 0.2 * sd) + sd * 30.0) + 0.35 * sin(uTime * (0.97 + 0.3 * sd) + sd * 11.0));
    vec2 drift = fl * amp * 0.6 * vec2(sin(uTime * (0.27 + 0.1 * sd) + sd * 17.0), cos(uTime * (0.23 + 0.12 * sd) + sd * 5.0));
    float a = sd * 40.0;
    vec3 ax = normalize(vec3(cos(a), 0.8 + 0.8 * fract(sd * 13.0), sin(a)));
    float ang = lev * uLevitateCfg.z * (0.005 + 0.007 * sd) * (fract(sd * 7.0) < 0.5 ? -1.0 : 1.0);
    float c = cos(ang), sn = sin(ang);
    vec3 cen = base + vec3(0.0, 0.3 * size, 0.0);
    vec3 q = w.xyz - cen;
    q = q * c + cross(ax, q) * sn + ax * dot(ax, q) * (1.0 - c);
    nw = nw * c + cross(ax, nw) * sn + ax * dot(ax, nw) * (1.0 - c);
    vec3 tx = normalize(vec3(sin(sd * 23.0), 0.0, cos(sd * 23.0)));
    float tilt = fl * 0.07 * sin(uTime * (0.33 + 0.15 * sd) + sd * 9.0);
    float tc = cos(tilt), ts = sin(tilt);
    q = q * tc + cross(tx, q) * ts + tx * dot(tx, q) * (1.0 - tc);
    nw = nw * tc + cross(tx, nw) * ts + tx * dot(tx, nw) * (1.0 - tc);
    w.xyz = cen + q + vec3(drift.x, lift, drift.y);
  }
  vWorld = w.xyz; vNormal = normalize(nw); vUv = uv;
  vBase = base.y + lift; vSize = length(m[1].xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const DEPTH_FRAG = /* glsl */ `
${FOG}
${TUBE_COMMON}
varying vec3 vWorld;
void main() {
  if (ghostDiscard(true)) discard;
  float dist = length(vWorld - uCameraPos);
  if (dist > 1350.0) discard;
  gl_FragColor = vec4(0.0);
}`;

const FRAG = /* glsl */ `
${NOISE}
${DUNES}
${FOG}
${LIGHTING}
${TUBE_COMMON}
${GRADE}
uniform sampler2D uMap; uniform float uHasMap; uniform vec3 uDustTint; uniform vec3 uWarm;
varying vec3 vWorld; varying vec3 vNormal; varying vec2 vUv; varying float vBase; varying float vSize;
void main() {
  if (ghostDiscard(true)) discard;
  float dist = length(vWorld - uCameraPos);
  float far = 1.0 - smoothstep(750.0, 1350.0, dist);
  if (far < 0.004) discard;
  float amount = fogAmount(vWorld);
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = normalize(uCameraPos - vWorld);
  vec3 tex = uHasMap > 0.5 ? texture2D(uMap, vUv).rgb : vec3(0.35, 0.3, 0.26);
  float lum = dot(tex, vec3(0.3, 0.55, 0.15));
  vec3 albedo = mix(tex, lum * uWarm * 2.2, 0.55);
  float h = (vWorld.y - vBase) / max(vSize, 1.0);
  float dust = smoothstep(0.55, 0.95, n.y) * 0.6 + (1.0 - smoothstep(0.0, 0.08, h)) * 0.5;
  albedo = mix(albedo, uDustTint * (0.45 + 1.5 * lum), clamp(dust, 0.0, 0.6));
  float ao = mix(0.55, 1.0, smoothstep(0.0, 0.35, h));
  vec3 col = lightAt(vWorld, n, albedo, 0.05) * ao;
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  float back = 0.35 + 0.65 * max(dot(-V, uLightDir), 0.0);
  col += uLightColor * rim * back * 0.35 * (0.5 + 0.5 * max(dot(n, uLightDir), 0.0));
  col += uAmbientSky * rim * 0.12;
  col *= 1.35;
  vec3 fogged = mix(col, uFogColor, clamp(amount, 0.0, 1.0));
  // Dissolução suave só muito ao longe (por distância, sem cortar a rocha a meio pelo nevoeiro de altura).
  float g0 = duneHeight(vWorld.xz);
  float above = (vWorld.y - g0) / max(vSize, 1.0);
  float ghost = smoothstep(0.45, 0.85, above);
  float farFade = smoothstep(0.0, 0.35, far);
  float alpha = mix(1.0, 1.0 - 0.35 * rim * (1.0 - far), ghost) * farFade;
  // Pé fundido na cor do terreno abaixo de cada ponto.
  float foot = 1.0 - smoothstep(0.0, clamp(0.12 * vSize, 1.5, 6.0), vWorld.y - g0);
  vec2 gp = vWorld.xz;
  vec3 gn = normalize(vec3(g0 - duneHeight(gp + vec2(2.0, 0.0)), 2.0, g0 - duneHeight(gp + vec2(0.0, 2.0))));
  vec3 ground = applyFog(lightAt(vec3(gp.x, g0, gp.y), gn, uDustTint * 0.85, 0.15), vec3(gp.x, g0, gp.y));
  vec3 footCol = mix(fogged, ground, 0.9);
  vec3 finalCol = glitchColour(mix(mix(fogged, col, 0.15 * far), footCol, foot), vWorld);
  gl_FragColor = vec4(finalCol, alpha);
  ${GRADE_END}
}`;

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

// Quartil inferior de y na orla exterior (r > 0.8 * maxr), para enterrar a rocha até à orla.
function computeSink(pos, v) {
  let maxr = 0;
  for (let i = 0; i < v; ++i) maxr = Math.max(maxr, Math.hypot(pos[i * 3], pos[i * 3 + 2]));
  const ring = [];
  for (let i = 0; i < v; ++i) if (Math.hypot(pos[i * 3], pos[i * 3 + 2]) > 0.8 * maxr) ring.push(pos[i * 3 + 1]);
  if (!ring.length) return 0;
  ring.sort((a, b) => a - b);
  return ring[Math.floor(ring.length / 4)];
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
    if (e.tris > 30000) continue;
    if (e.dims && Math.min(...e.dims) / Math.max(...e.dims) < 0.2) continue;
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
      rocks.push({ ...e, geometry: g, map, front: openFront(pos, idx), sink: computeSink(pos, v) });
    } catch (err) { console.warn('rocha', e.slug, err); }
  }
  return rocks.length ? rocks : null;
}

const AHEAD = 1400, BEHIND = 500;

export class ScanRocks {
  constructor(shared, rocks, placements) {
    this.group = new THREE.Group();
    this.items = [];
    let seed = 4242;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const byRock = rocks.map(() => []);
    for (const p of placements) {
      const k = Math.min(rocks.length - 1, Math.floor(rnd() * rocks.length)), r = rocks[k];
      const widest = Math.max(r.dims[0], r.dims[2]);
      const s = p.size * 0.8 / widest;
      const want = p.size * (0.5 + 0.3 * rnd());
      const stretch = Math.min(1.8, Math.max(1, want / (r.dims[1] * s)));
      const rndYaw = rnd() * Math.PI * 2;
      const yaw = r.front === null ? rndYaw : Math.atan2(-p.x, 0.5 * Math.abs(p.x)) - r.front + (rndYaw / (Math.PI * 2) - 0.5) * 0.5;
      // Chão mais baixo debaixo de toda a pegada (centro + 2 anéis de 8 pontos).
      const reach = widest * s * 0.55;
      let ground = duneHeight(p.x, p.z);
      for (let ring = 1; ring <= 2; ++ring) for (let a = 0; a < 8; ++a) {
        const ang = a * 0.7853982 + ring * 0.39, d = reach * ring / 2;
        ground = Math.min(ground, duneHeight(p.x + Math.cos(ang) * d, p.z + Math.sin(ang) * d));
      }
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, ground - r.sink * s * stretch - p.size * 0.07, p.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
        new THREE.Vector3(s, s * stretch, s),
      );
      byRock[k].push({ m, z: p.z });
    }
    rocks.forEach((r, k) => {
      if (!byRock[k].length) return;
      const depthMat = new THREE.ShaderMaterial({
        uniforms: { ...shared }, vertexShader: VERT, fragmentShader: DEPTH_FRAG,
        side: THREE.DoubleSide, colorWrite: false, depthWrite: true, depthTest: true,
      });
      const colorMat = new THREE.ShaderMaterial({
        uniforms: { ...shared, uMap: { value: r.map }, uHasMap: { value: r.map ? 1 : 0 }, uWarm: { value: new THREE.Color('#C08A5C') } },
        vertexShader: VERT, fragmentShader: FRAG,
        side: THREE.DoubleSide, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth,
      });
      const prepass = new THREE.InstancedMesh(r.geometry, depthMat, byRock[k].length);
      const mesh = new THREE.InstancedMesh(r.geometry, colorMat, byRock[k].length);
      byRock[k].forEach((it, i) => { prepass.setMatrixAt(i, it.m); mesh.setMatrixAt(i, it.m); });
      prepass.frustumCulled = false; prepass.renderOrder = 0;
      mesh.frustumCulled = false; mesh.renderOrder = 1;
      this.group.add(prepass, mesh);
      this.items.push({ prepass, mesh, list: byRock[k] });
    });
    this.lastZ = Infinity;
  }
  update(cameraZ) {
    if (Math.abs(cameraZ - this.lastZ) < 10) return;
    this.lastZ = cameraZ;
    for (const { prepass, mesh, list } of this.items) {
      let n = 0;
      for (const it of list) if (it.z > cameraZ - AHEAD && it.z < cameraZ + BEHIND) {
        prepass.setMatrixAt(n, it.m);
        mesh.setMatrixAt(n, it.m);
        ++n;
      }
      prepass.count = mesh.count = n;
      prepass.visible = mesh.visible = n > 0;
      prepass.instanceMatrix.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
