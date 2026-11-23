// Muralha de lajes verticais de basalto escuro (meio quilómetro para cada lado, assente nas dunas),
// com fotografia de rocha em projeção triplanar, sulcos talhados com paralaxe e portal em cápsula
// fechado por uma membrana líquida ondulante (port de sarab-native/src/scenes/portal.cpp + shaders/portal_*).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, FOG, GAZE, LIGHTING, FAMILY_DEFINES, BUMP, ROCK, GRADE, GRADE_END } from '../shaderlib.js';
import { skyUniforms, setSkyParams } from '../sky.js';
import { duneHeight } from '../dunes.js';
import { smooth } from '../timeline.js';

const W = 4.4, H = 9.6, R = W / 2, BASE = -0.7;
const THICK = 1.4;

function capsuleShape(inset = 0) {
  const r = R - inset, y0 = BASE + R, y1 = BASE + H - R;
  const s = new THREE.Shape();
  s.moveTo(r, y0); s.lineTo(r, y1);
  s.absarc(0, y1, r, 0, Math.PI, false);
  s.lineTo(-r, y0);
  s.absarc(0, y0, r, Math.PI, Math.PI * 2, false);
  return s;
}

export function hash3(x, y, z) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

export function slab(w, h, d, rnd, lod = 1) {
  const box = new THREE.BoxGeometry(w, h, d, Math.max(3, Math.round(w / 0.7 * Math.max(lod, 0.6))), Math.max(4, Math.round(h / 0.9 * lod)), 2);
  const p = box.attributes.position, seed = rnd() * 100, top = h / 2;
  for (let i = 0; i < p.count; ++i) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > top - 1e-3) y -= 0.3 + 2.6 * noise3(x * 0.9 + seed, 0, z * 0.5) ** 1.5 + 0.9 * noise3(x * 3.1 + seed, 5, z * 2) + 1.2 * (x / w + 0.5) * (noise3(seed, 2, 0) - 0.5) * 2.0;
    const k = 0.9;
    x += (noise3(x * k + seed, y * k * 0.6, z * k) - 0.5) * 0.22;
    z += (noise3(x * k + 7 + seed, y * k * 0.6, z * k) - 0.5) * 0.3 + (noise3(x * 0.25, y * 0.12 + seed, 3) - 0.5) * 0.35;
    y += (noise3(x * k, y * k + seed, z * k + 3) - 0.5) * 0.12;
    p.setXYZ(i, x, y, z);
  }
  return box.toNonIndexed();
}

function wallGeometry(zWorld) {
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const parts = [];
  const centre = new THREE.Shape();
  const cw = 6.2, ch = 30;
  centre.moveTo(-cw, -5); centre.lineTo(cw, -5); centre.lineTo(cw, ch - 1.2);
  for (let i = 1; i < 12; ++i) { const x = cw - (2 * cw * i) / 12; centre.lineTo(x, ch - 1.5 * rnd() - (i % 3 === 0 ? 1.4 * rnd() : 0)); }
  centre.lineTo(-cw, ch - 2.0); centre.lineTo(-cw, -5);
  centre.holes.push(capsuleShape());
  const g = new THREE.ExtrudeGeometry(centre, { depth: THICK, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2, curveSegments: 40 });
  g.translate(0, 0, -THICK / 2);
  parts.push(g.index ? g.toNonIndexed() : g);
  // Muralha contínua por meio quilómetro para cada lado, assente nas dunas.
  for (const side of [-1, 1]) {
    let x = cw + 0.1;
    for (let i = 0; x < 540; ++i) {
      const w = (2.4 + rnd() * 2.4) * (1 + Math.min(x / 110, 1.8));
      const ground = Math.min(duneHeight(side * x, zWorld), duneHeight(side * (x + w * 0.5), zWorld), duneHeight(side * (x + w), zWorld));
      const end = 1 - smooth(360, 540, x);
      let h = 19 + 13 * noise3(x * 0.011 + side * 31, 1.5, 0) + 6 * noise3(x * 0.06, 7.5, side) + 7 * Math.exp(-x / 35);
      h = (h + (rnd() - 0.5) * 1.6) * end + 2.5;
      if (rnd() < 0.1) h *= 0.9;
      const depth = THICK * (0.8 + rnd() * 0.6) * (1 + Math.min(x / 200, 1));
      const bury = 6.0;
      const lod = x < 50 ? 0.8 : (x < 160 ? 0.45 : 0.25);
      const box = slab(w, h + bury, depth, rnd, lod);
      box.rotateZ((rnd() - 0.5) * 0.035);
      box.rotateY((rnd() - 0.5) * 0.06);
      box.translate(side * (x + w / 2), ground - bury + (h + bury) / 2, (rnd() - 0.5) * 1.2 + 5 * Math.sin(x * 0.012 + side * 1.3) * Math.min(x / 80, 1));
      parts.push(box);
      x += w - 0.15 + rnd() * 0.2;
    }
  }
  const merged = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }));
  merged.computeVertexNormals();
  return merged;
}

const STONE_VERT = /* glsl */ `
varying vec3 vWorld; varying vec3 vNormal;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz; vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const STONE_FRAG = /* glsl */ `
${NOISE}
${FAMILY_DEFINES}
${FOG}
${GAZE}
${LIGHTING}
${BUMP}
${ROCK}
${GRADE}
uniform sampler2D uStone; uniform float uHasStone; uniform vec3 uStoneMean;
uniform vec3 uVeinColor; uniform float uVeinBase; uniform float uIgnite; uniform float uBeat; uniform float uBeatGain;
uniform vec3 uRimColor; uniform float uRim; uniform float uRealTime; uniform vec3 uOrigin; uniform vec4 uCapsule;
varying vec3 vWorld; varying vec3 vNormal;

const float GROOVE_W = 0.034;
const float GROOVE_D = 0.11;
const vec2 GROOVE_SCALE = vec2(0.55, 0.3);

vec3 stonePhoto(vec3 p, vec3 w, float scale) {
  p *= scale;
  return texture2D(uStone, p.zy).rgb * w.x + texture2D(uStone, p.xz).rgb * w.y + texture2D(uStone, p.xy).rgb * w.z;
}
float grooveField(vec2 uv) { return voronoiEdge(uv * GROOVE_SCALE + vec2(fbm(uv * 0.25), fbm(uv * 0.25 + 3.0)) * 1.8); }
float grooveDepth(float e) { float t = 1.0 - smoothstep(0.0, GROOVE_W, e); return GROOVE_D * sqrt(t); }

void main() {
  vec3 n = normalize(vNormal);
  vec3 local = vWorld - uOrigin;
  vec3 V = normalize(uCameraPos - vWorld);
  float dist = length(uCameraPos - vWorld);

  RockSample r = rockSurface(vWorld, n, vec3(0.13, 0.12, 0.108), vWorld.y + 0.3);
  vec3 albedo = r.albedo;
  vec3 nn = r.n;
  float cavity = r.cavity;
  float lum = 1.0;
  if (uHasStone > 0.5) {
    vec3 tw = pow(abs(n), vec3(4.0)); tw /= max(tw.x + tw.y + tw.z, 1e-4);
    vec3 mean = max(uStoneMean, vec3(0.05));
    vec3 fine = stonePhoto(vWorld, tw, 0.21), broad = stonePhoto(vWorld + 13.7, tw, 0.047);
    vec3 photo = fine * broad / max(mean * mean, vec3(1e-3));
    lum = dot(fine, vec3(0.3, 0.5, 0.2)) / max(dot(mean, vec3(0.3, 0.5, 0.2)), 1e-3);
    albedo *= clamp(mix(vec3(1.0), photo, 0.85), 0.25, 2.6);
    float photoFade = 1.0 - smoothstep(25.0, 90.0, dist);
    nn = bumpNormal(vWorld, r.n, 0.035 * lum * photoFade, 1.0);
    cavity = clamp(r.cavity + (1.0 - smoothstep(0.35, 0.8, lum)) * 0.5 * photoFade, 0.0, 1.0);
  }

  // Sulcos talhados na pedra com paralaxe por passos.
  bool faceZ = abs(n.z) > abs(n.x);
  vec2 uv = faceZ ? vWorld.xy : vWorld.zy;
  float e0 = grooveField(uv);
  float region = smoothstep(0.5, 0.62, fbm(uv * 0.12 + 2.0)) * step(abs(n.y), 0.6);
  float px = fwidth(e0);
  float touch = gazeTouch(vWorld) * familyPresent(FAM_MURALHA);
  float gazeLight = respond(FAM_MURALHA, PR_LIGHT) * touch;
  float lit = uVeinBase + 0.16 * uIgnite + uBeatGain * uBeat + 0.5 * gazeLight;
  vec3 glow = vec3(0.0);
  if (region > 0.01 && e0 < GROOVE_W * 3.0 + px * 2.0) {
    if (px < GROOVE_W * 0.9) {
      vec2 vt = faceZ ? vec2(V.x, V.y) / max(abs(V.z), 0.25) : vec2(V.z, V.y) / max(abs(V.x), 0.25);
      vec2 hitUv = uv; float hitE = e0, depth = 0.0;
      if (e0 < GROOVE_W) {
        for (int i = 1; i <= 6; ++i) {
          float d = GROOVE_D * float(i) / 6.0;
          vec2 u2 = uv - vt * d;
          float e = grooveField(u2);
          hitUv = u2; hitE = e; depth = d;
          if (grooveDepth(e) <= d) break;
        }
      }
      float inside = clamp(depth / GROOVE_D, 0.0, 1.0);
      float ex = grooveField(hitUv + vec2(0.012, 0.0)), ey = grooveField(hitUv + vec2(0.0, 0.012));
      vec2 grad = vec2(ex - hitE, ey - hitE) / 0.012;
      float wall = (1.0 - smoothstep(GROOVE_W * 0.9, GROOVE_W * 1.25, hitE)) * smoothstep(GROOVE_W * 0.12, GROOVE_W * 0.4, hitE);
      vec3 tilt = faceZ ? vec3(grad.x, grad.y, 0.0) : vec3(0.0, grad.y, grad.x);
      nn = normalize(nn + tilt * 6.0 * wall * region);
      float shade = mix(1.0, 0.18, max(inside, wall * 0.6) * region);
      albedo *= shade; cavity = max(cavity, inside * region);
      albedo *= 1.0 + 0.08 * region * smoothstep(GROOVE_W * 0.9, GROOVE_W * 1.1, e0) * (1.0 - smoothstep(GROOVE_W * 1.1, GROOVE_W * 1.6, e0));
      float ember = 0.75 + 0.25 * vnoise(hitUv * 2.3 + uRealTime * 0.25);
      float core = (1.0 - smoothstep(GROOVE_W * 0.08, GROOVE_W * 0.3, hitE)) * inside;
      float spill = (1.0 - smoothstep(0.0, GROOVE_W, hitE)) * inside * inside * 0.22;
      glow = uVeinColor * (core * 1.6 + spill) * ember * lit * region;
    } else {
      float w = max(GROOVE_W, 1.5 * px);
      float line = (1.0 - smoothstep(0.0, w, e0)) * (GROOVE_W / w) * region;
      albedo *= 1.0 - 0.35 * line;
      glow = uVeinColor * line * 0.5 * lit;
    }
  }

  vec3 col = lightAt(vWorld, nn, albedo, 0.1) * (1.0 - 0.45 * cavity);
  float fres = pow(1.0 - max(dot(nn, V), 0.0), 5.0);
  col += mix(uAmbientGround, uAmbientSky, 0.6) * fres * 0.12 * (1.0 - cavity);
  col += glow;

  // Luz discreta na borda da abertura.
  vec2 p = local.xy; p.y = (p.y - uCapsule.y) / uCapsule.w + uCapsule.y;
  float d = length(p - vec2(0.0, clamp(p.y, uCapsule.y, uCapsule.z))) - uCapsule.x;
  if (d < 30.0) {
    float ang = atan(p.x, p.y - (uCapsule.y + uCapsule.z) * 0.5);
    float flick = 0.75 + 0.25 * vnoise(vec2(ang * 6.0, uRealTime * 1.5));
    float broken = 0.55 + 0.45 * fbm(vec2(ang * 9.0, abs(local.z) * 2.0));
    float rw = max(0.09, 2.0 * fwidth(d));
    float rim = exp(-max(d, 0.0) / rw) * sqrt(0.09 / rw) * broken * flick;
    rim *= 1.0 - 0.5 * cavity;
    vec2 closest = vec2(0.0, clamp(p.y, uCapsule.y, uCapsule.z));
    vec2 dir2 = closest - p; float dl = length(dir2);
    vec3 L = normalize(vec3(dir2 / max(dl, 1e-3) * (1.0 - step(d, 0.0)), 0.18));
    float rake = max(dot(nn, L), 0.0) / (1.0 + pow(max(d, 0.0) / 0.9, 2.0));
    col += uRimColor * albedo * rake * uRim * 1.6 * flick;
    float reveal = 1.0 - smoothstep(0.5, 0.9, abs(n.z));
    rim *= mix(1.0, 0.22 * clamp(lum, 0.3, 1.6), reveal);
    col += uRimColor * rim * uRim * (1.0 + 0.4 * uBeat * uBeatGain) * (0.5 + 0.5 * smoothstep(max(0.2, 2.0 * rw), 0.0, d));
  }
  col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
  ${GRADE_END}
}`;

// Interior do portal: membrana líquida ondulante presa à pedra lascada do aro (port de portal_inner.frag).
const INNER_VERT = /* glsl */ `
varying vec2 vLocal; varying vec3 vWorld;
void main() { vLocal = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const INNER_FRAG = /* glsl */ `
${NOISE}
${FOG}
${LIGHTING}
${GRADE}
uniform vec3 uOrigin; uniform float uSeam; uniform float uOpen; uniform vec3 uShape;
uniform float uRealTime; uniform float uBeat;
uniform vec3 uSkyHorizon; uniform vec3 uSkyZenith; uniform vec3 uSkyGlow;
varying vec2 vLocal; varying vec3 vWorld;

float waves(vec2 p, float t, float beat) {
  vec2 c = vec2(0.0, 0.5 * (uShape.y + uShape.z));
  float r = length(p - c);
  float rings = sin(r * 3.2 - t * 1.4) * exp(-r * 0.3) * (0.7 + 0.9 * beat);
  float flow = fbm(p * 0.45 + vec2(0.0, -t * 0.1)) * 2.0 + fbm(p * 1.1 + vec2(t * 0.06, t * 0.04)) * 0.35;
  float drift = sin(p.y * 1.3 + t * 0.5 + sin(p.x * 0.9 + t * 0.3) * 1.5);
  return 0.03 * rings + 0.06 * flow + 0.03 * drift;
}

void main() {
  float R = uShape.x;
  float half_ = mix(0.04, R + 0.05, uOpen);
  float x = abs(vLocal.x);
  float px = max(fwidth(vLocal.x), fwidth(vLocal.y));
  float inside = 1.0 - smoothstep(half_ - max(0.03, 1.5 * px), half_, x);
  float dc = length(vLocal - vec2(0.0, clamp(vLocal.y, uShape.y, uShape.z))) - R;
  float chip = 0.03 + 0.2 * smoothstep(0.35, 0.8, fbm(vLocal * 1.7 + 4.0)) + 0.05 * vnoise(vLocal * 9.0) * (1.0 - smoothstep(0.015, 0.06, px));
  float cw = max(0.008, 1.2 * px);
  float rockEdge = smoothstep(-chip - cw, -chip + cw, dc) * uOpen;
  vec3 stone = vec3(0.01, 0.011, 0.014);
  float solid = max(1.0 - inside, rockEdge);

  float t = uRealTime;
  float e = 0.02;
  float h0 = waves(vLocal, t, uBeat), hx = waves(vLocal + vec2(e, 0.0), t, uBeat), hy = waves(vLocal + vec2(0.0, e), t, uBeat);
  float rim = -(dc + chip);
  float men = exp(-max(rim, 0.0) / 0.12);
  vec2 grad = vec2(hx - h0, hy - h0) / e;
  float side = uCameraPos.z >= uOrigin.z ? 1.0 : -1.0;
  vec3 n = normalize(vec3(-grad * 1.6, side));
  vec3 V = normalize(uCameraPos - vWorld);
  float cosV = clamp(abs(dot(n, V)), 0.0, 1.0);
  float F = 0.22 + 0.78 * pow(1.0 - cosV, 5.0);
  vec3 r = reflect(-V, n);
  vec3 sky = mix(uFogColor * 1.3, uSkyHorizon * 1.2 + uSkyZenith * 0.5, smoothstep(-0.1, 0.6, r.y));
  sky *= 0.75 + 0.5 * fbm(r.xy * 1.2 + vec2(t * 0.02, 0.0));
  sky += uSkyGlow * 0.6 * exp(-abs(r.y) * 8.0);
  vec3 spec = uLightColor * pow(max(dot(r, uLightDir), 0.0), 120.0) * 2.0 + uLocalColor * uLocalLight.w * pow(max(dot(r, normalize(uLocalLight.xyz - vWorld)), 0.0), 40.0) * 0.08;
  vec3 tint = vec3(0.035, 0.03, 0.028) + uFogColor * 0.15;
  float clarity = (0.3 + 0.2 * cosV) * (1.0 - men * 0.85);
  vec3 film = tint * (1.0 - clarity) + sky * F + spec;
  film += (uFogColor + uLightColor * 0.2) * smoothstep(0.35, 1.0, length(grad) * 2.5) * 0.35;
  float alpha = clamp(1.0 - clarity + F * 0.5, 0.0, 0.97);
  float near = smoothstep(0.4, 1.6, length(uCameraPos - vWorld));
  alpha *= near;
  float on = inside * (1.0 - rockEdge);
  vec3 col = mix(stone, film, on);
  float a = max(solid, alpha * on);
  if (a < 0.003) discard;
  col += sky * 0.3 * exp(-abs(dc + chip) / max(0.02, 2.0 * px)) * uOpen;
  gl_FragColor = vec4(applyFog(col, vWorld), a);
  ${GRADE_END}
}`;

export class PortalScene {
  constructor({ shared, timeline, assets = './' }) {
    this.timeline = timeline;
    const phase = timeline.byId('portal');
    this.cfg = phase.portal;
    this.veins = this.cfg.veins ?? 0.0;
    this.z = -timeline.travelled(this.cfg.crossing);
    this.group = new THREE.Group();
    this.group.position.set(0, 0, this.z);
    this.shared = shared;

    const sky = skyUniforms();
    this.stoneUniforms = {
      ...shared, ...sky,
      uStone: { value: null }, uHasStone: { value: 0 }, uStoneMean: { value: new THREE.Vector3(0.45, 0.42, 0.38) },
      uVeinColor: { value: new THREE.Color('#E8A858').multiplyScalar(this.veins) },
      uVeinBase: { value: 0.02 }, uIgnite: { value: 0 }, uBeat: shared.uBeat, uBeatGain: { value: 0 },
      uRimColor: { value: new THREE.Color('#FFD6A0') }, uRim: { value: 0 },
      uOrigin: { value: new THREE.Vector3(0, 0, this.z) },
      uCapsule: { value: new THREE.Vector4(R, BASE + R, BASE + H - R, 1) },
    };
    this.wall = new THREE.Mesh(wallGeometry(this.z), new THREE.ShaderMaterial({ uniforms: this.stoneUniforms, vertexShader: STONE_VERT, fragmentShader: STONE_FRAG }));
    this.group.add(this.wall);

    // Fotografia de rocha (a mesma de uma das rochas digitalizadas) para a cor e o grão da pedra.
    new THREE.TextureLoader().load(assets + 'models/rocks/namaqualand_cliff_02_diff.jpg', (tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      this.stoneUniforms.uStone.value = tex;
      this.stoneUniforms.uHasStone.value = 1;
      // Estimar cor média linear da imagem para normalização.
      try {
        const c = document.createElement('canvas'); c.width = c.height = 16;
        const ctx = c.getContext('2d'); ctx.drawImage(tex.image, 0, 0, 16, 16);
        const d = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0; const n = 256;
        const lin = (x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
        for (let i = 0; i < d.length; i += 4) { r += lin(d[i]); g += lin(d[i + 1]); b += lin(d[i + 2]); }
        this.stoneUniforms.uStoneMean.value.set(r / n, g / n, b / n);
      } catch { /* fallback */ }
    }, undefined, () => {});

    this.innerUniforms = {
      ...shared,
      uOrigin: { value: new THREE.Vector3(0, 0, this.z) },
      uSeam: { value: 0 }, uOpen: { value: 0 },
      uShape: { value: new THREE.Vector3(R, BASE + R, BASE + H - R) },
      uSkyHorizon: { value: new THREE.Color() }, uSkyZenith: { value: new THREE.Color() }, uSkyGlow: { value: new THREE.Color() },
    };
    this.inner = new THREE.Mesh(
      new THREE.ShapeGeometry(capsuleShape(-0.02), 40),
      new THREE.ShaderMaterial({ uniforms: this.innerUniforms, vertexShader: INNER_VERT, fragmentShader: INNER_FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
    );
    this.inner.renderOrder = 30;
    this.group.add(this.inner);
  }
  get centre() { return [0, BASE + H / 2, this.z]; }
  update({ t, params, cameraZ, respond }) {
    const c = this.cfg;
    this.group.visible = t < c.crossing + 90;
    if (!this.group.visible) return;
    const ignite = smooth(c.igniteStart, c.igniteEnd, t);
    const near = smooth(2, 28, Math.abs(cameraZ - this.z));
    const after = (t < c.crossing ? 1 : 1 - 0.7 * smooth(c.crossing, c.crossing + 3, t)) * (0.25 + 0.75 * near);
    const before = cameraZ > this.z;
    setSkyParams(this.stoneUniforms, params);
    this.stoneUniforms.uIgnite.value = ignite;
    this.stoneUniforms.uBeatGain.value = t >= c.igniteStart && t < c.crossing ? 0.12 : 0.04;
    const stretch = respond[8 + 3];
    this.stoneUniforms.uRim.value = (0.05 + 0.1 * ignite) * after;
    this.stoneUniforms.uCapsule.value.w = 1 + 0.05 * stretch;
    this.innerUniforms.uOpen.value = before ? 0.5 + 0.5 * smooth(c.igniteStart, c.igniteStart + 20, t) : 1;
    this.innerUniforms.uSeam.value = 0.45 + 0.2 * ignite;
    this.innerUniforms.uSkyHorizon.value.setRGB(...params.skyHorizon);
    this.innerUniforms.uSkyZenith.value.setRGB(...params.skyZenith);
    this.innerUniforms.uSkyGlow.value.setRGB(...params.skyGlow);
    const fadeOut = t < c.crossing + 8 ? 1 : 1 - smooth(c.crossing + 8, c.crossing + 20, t);
    const L = this.shared.uLocalLight.value;
    L.set(0, BASE + H * 0.45, this.z + (before ? 2.5 : -2.5), (0.1 + 0.35 * ignite) * after * fadeOut);
    this.shared.uLocalColor.value.set('#FF9A5A').convertSRGBToLinear();
  }
}
