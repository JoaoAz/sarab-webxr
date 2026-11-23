// Mãos e gestos em WebXR (port de sarab-native/src/hands.cpp + shaders/galaxy.*, wire.*, mote.*):
// - Hand tracking (XRHand): mãos anatómicas translúcidas (generic-hand .glb) com estrelas em 5 planos de
//   paralaxe e nebulosas 3D por dentro; antes do portal e no fim do túnel são simples e mudas.
// - Comandos: anel de 9 nós e fios por mão (gatilho = pinça, punho = fechar).
// - Mapa de fontes de som em miniatura à volta do peito (tetraedros de luz), proximidade + pinça-arrastar
//   com ducking, partículas que se soltam dos dedos e música das mãos (apontar + estalo).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { hexLinear } from './timeline.js';
import { HandMusic } from './hand-music.js';

const PALM = 0, WRIST = 1, THUMB_TIP = 5, INDEX_TIP = 10, MIDDLE_PROXIMAL = 12, MIDDLE_TIP = 15, RING_TIP = 20, LITTLE_TIP = 25;
const TIPS = [THUMB_TIP, INDEX_TIP, MIDDLE_TIP, RING_TIP, LITTLE_TIP];
const XR_JOINTS = [
  'wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip',
];
const JOINT_INDEX = Object.fromEntries(XR_JOINTS.map((n, i) => [n, i + 1]));

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const toward = (dt, tau) => (tau <= 1e-4 ? 1 : 1 - Math.exp(-dt / tau));

// ---- Shaders: Galaxy Hand, Wire, Mote ----
const GALAXY_VERT = /* glsl */ `
attribute vec3 aRest;
attribute vec4 aTurn;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vRest;
varying vec3 vRestView;
vec3 unturn(vec3 v, vec4 q) { vec3 u = -q.xyz; return v + 2.0 * cross(u, cross(u, v) + q.w * v); }
void main() {
  vWorld = position;
  vNormal = normal;
  vRest = aRest;
  vRestView = unturn(position - cameraPosition, aTurn);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const GALAXY_DEPTH_FRAG = /* glsl */ `
void main() { gl_FragColor = vec4(0.0); }`;

const GALAXY_FRAG = /* glsl */ `
uniform vec4 uA;      // rgb: cor fundo nebulosa, a: opacidade
uniform vec4 uB;      // rgb: cor clara dedos, a: estrelas
uniform vec4 uC;      // rgb: cor acento, a: brilho nebulosa
uniform vec4 uPalm;   // plano da palma em repouso
uniform vec4 uWrist;  // eixo do pulso para os dedos + corte
uniform vec4 uMisc;   // x: semente, y: presença, z: tempo, w: clarão nota
uniform float uBass;
uniform float uFade;
uniform vec4 uGrade;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vRest;
varying vec3 vRestView;

float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float fbm3(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; ++i) { s += a * noise3(p); p = p * 2.03 + vec3(17.1, 9.3, 4.7); a *= 0.5; } return s; }

vec3 starLayer(vec2 p, float cells, float seed, float px) {
  vec2 g = p * cells, id = floor(g) + seed * 31.7;
  vec2 f = fract(g) - 0.5 - (hash22(id) - 0.5) * 0.7;
  float h = hash12(id + 7.3);
  if (h < 0.58) return vec3(0.0);
  float big = pow(hash12(id + 19.1), 9.0);
  float r = mix(0.00016, 0.0009, big), rr = max(r, px * 0.8);
  float d = length(f) / cells;
  float core = (1.0 - smoothstep(rr * 0.35, rr, d)) * (r * r) / (rr * rr);
  float halo = big * 0.35 * exp(-d / (r * 2.2));
  float twinkle = 0.8 + 0.2 * sin(uMisc.z * (1.0 + 3.0 * h) + h * 60.0);
  float tone = hash12(id + 3.9);
  vec3 tint = tone < 0.12 ? vec3(1.0, 0.72, 0.45) : (tone < 0.3 ? vec3(0.55, 1.0, 0.9) : vec3(0.92, 0.95, 1.0));
  return tint * (core * (0.35 + 1.6 * big + 0.5 * h) + halo) * twinkle;
}

void main() {
  vec3 Vw = normalize(vWorld - cameraPosition);
  vec3 N = normalize(vNormal); if (dot(N, Vw) > 0.0) N = -N;
  vec3 V = normalize(vRestView);
  float facing = max(dot(N, -Vw), 0.0), rim = pow(1.0 - facing, 3.0);
  float seed = uMisc.x, time = uMisc.z;
  float along = dot(uWrist.xyz, vRest) - uWrist.w;
  float tips = smoothstep(0.09, 0.19, along);

  vec3 neb = vec3(0.0); float dens = 0.0;
  for (int i = 0; i < 2; ++i) {
    float fi = float(i);
    vec3 q = (vRest + V * (0.010 + 0.028 * fi)) * (i == 0 ? 26.0 : 17.0) + seed * 9.0 + vec3(0.0, time * 0.012, fi * 5.0);
    vec3 warp = vec3(noise3(q * 0.7 + 3.1), noise3(q * 0.7 + 11.7), noise3(q * 0.7 + 23.9)) - 0.5;
    float n = fbm3(q + warp * 1.8);
    float cloud = smoothstep(0.42, 0.8, n);
    float hue = noise3(q * 0.45 + 40.0), accent = pow(noise3(q * 0.8 + 70.0), 3.0);
    vec3 c = mix(uA.rgb, uB.rgb, smoothstep(0.35, 0.7, hue + 0.35 * tips)) + uC.rgb * accent * 1.6;
    neb += c * cloud * (i == 0 ? 0.6 : 0.4) * (0.25 + 1.1 * cloud * cloud);
    dens += cloud * 0.5;
  }
  neb *= uC.a * (0.85 + 0.3 * uBass);

  vec3 pn = uPalm.xyz;
  vec3 pu = normalize(cross(pn, abs(pn.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), pv = cross(pn, pu);
  float h0 = dot(pn, vRest) - uPalm.w, denom = dot(pn, V);
  float flat_ = smoothstep(0.22, 0.5, abs(denom));
  vec3 stars = vec3(0.0);
  if (flat_ > 0.0 && uB.a > 0.001) {
    float sgn = denom >= 0.0 ? 1.0 : -1.0;
    float dd = abs(denom) < 1e-4 ? 1e-4 : denom;
    for (int i = 0; i < 5; ++i) {
      float dep = i == 0 ? -0.006 : i == 1 ? 0.012 : i == 2 ? 0.034 : i == 3 ? 0.07 : 0.12;
      float t = (sgn * dep - h0) / dd;
      vec3 q = vRest + V * t;
      vec2 p2 = vec2(dot(q, pu), dot(q, pv));
      float px = length(fwidth(p2)) * 0.7071;
      stars += starLayer(p2, 230.0 + 110.0 * float(i), seed + float(i) * 1.37, px) * (1.0 - 0.13 * float(i)) * (1.0 - smoothstep(0.10, 0.22, abs(t)));
    }
  }
  stars *= flat_;
  if (flat_ < 1.0 && uB.a > 0.001) {
    vec3 an = abs(normalize(cross(dFdx(vRest), dFdy(vRest))));
    vec2 p2 = an.x > an.y && an.x > an.z ? vRest.yz : (an.y > an.z ? vRest.xz : vRest.xy);
    stars += starLayer(p2, 300.0, seed + 9.0, length(fwidth(p2)) * 0.7071) * (1.0 - flat_);
  }
  stars *= uB.a;

  vec3 edge = mix(mix(uA.rgb, uB.rgb, 0.5 + 0.5 * tips), vec3(1.0), 0.25) * rim * (0.35 + 0.55 * tips);
  vec3 glow = uB.rgb * tips * 0.10 * (0.4 + facing);

  float all = uMisc.y * uFade;
  float fade = smoothstep(0.005, 0.075, along), starFade = smoothstep(0.0, 0.03, along);
  float alpha = clamp(uA.a * (0.5 + 0.7 * dens) + rim * 0.3, 0.0, 0.92);
  float flash = uMisc.w;
  neb *= 1.0 + 1.8 * flash; stars *= 1.0 + 1.2 * flash; edge *= 1.0 + 1.5 * flash;
  vec3 rgb = ((neb + edge + glow) * fade + stars * starFade) * all;
  float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  rgb = mix(rgb, vec3(lum), uGrade.x);
  rgb = mix(rgb, vec3(1.0, 0.36, 0.2) * lum * 1.7, uGrade.z * 0.85);
  gl_FragColor = vec4(rgb, alpha * fade * all);
  #include <colorspace_fragment>
}`;

const WIRE_VERT = /* glsl */ `
attribute vec4 aA;       // xyz: ponta A, w: largura (m)
attribute vec4 aB;       // xyz: ponta B, w: brilho
attribute vec3 aColor;
uniform vec2 uViewport;
varying vec3 vColor;
varying vec2 vUv;
void main() {
  float end = position.x;   // 0 ou 1
  float side = position.y;  // -1 ou +1
  vec4 ca = projectionMatrix * viewMatrix * vec4(aA.xyz, 1.0);
  vec4 cb = projectionMatrix * viewMatrix * vec4(aB.xyz, 1.0);
  vec4 c = mix(ca, cb, end);
  float w = max(c.w, 1e-3);
  vec2 res = max(uViewport, vec2(1.0));
  vec2 d = (cb.xy / max(cb.w, 1e-3) - ca.xy / max(ca.w, 1e-3)) * res;
  d = dot(d, d) > 1e-8 ? normalize(d) : vec2(1.0, 0.0);
  float px = aA.w * abs(projectionMatrix[1][1]) / w * res.y * 0.5;
  float wide = max(px, 1.3);
  float halfW = 0.5 * wide + 1.0;
  c.xy += vec2(-d.y, d.x) * side * halfW / res * 2.0 * w;
  gl_Position = c;
  vUv = vec2(end, side * halfW / (0.5 * wide));
  vColor = aColor * aB.w * min(px / 1.3, 1.0);
}`;

const WIRE_FRAG = /* glsl */ `
uniform float uFade;
varying vec3 vColor;
varying vec2 vUv;
void main() {
  float a = 1.0 - smoothstep(0.55, 1.0 + fwidth(vUv.y), abs(vUv.y));
  gl_FragColor = vec4(vColor * a * uFade, 1.0);
  #include <colorspace_fragment>
}`;

const MOTE_VERT = /* glsl */ `
attribute vec4 aCentreSize;
attribute vec4 aColorIntensity;
attribute float aFalloff;
varying vec2 vUv;
varying vec3 vColor;
varying float vFalloff;
void main() {
  vUv = position.xy;
  vColor = aColorIntensity.rgb * aColorIntensity.a;
  vFalloff = aFalloff;
  vec4 mv = viewMatrix * vec4(aCentreSize.xyz, 1.0);
  mv.xy += position.xy * aCentreSize.w;
  gl_Position = projectionMatrix * mv;
}`;

const MOTE_FRAG = /* glsl */ `
uniform float uFade;
varying vec2 vUv;
varying vec3 vColor;
varying float vFalloff;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = exp(-r * vFalloff) * (1.0 - smoothstep(0.6, 1.0, r));
  gl_FragColor = vec4(vColor * a * uFade, 1.0);
  #include <colorspace_fragment>
}`;

const MAX_WIRES = 256, MAX_MOTES = 256;

export class Hands {
  constructor(shared) {
    this.shared = shared;
    this.group = new THREE.Group();
    this.music = new HandMusic();
    this.smooth = 0.14;
    this.zone0 = -0.55; this.zone1 = -0.38;
    this.near = 0.3; this.far = 0.62; this.grab = 0.12; this.ret = 0; this.duck = 0.6;
    this.handleGlow = 0.5; this.handleColor = hexLinear('#FFE2B8');
    this.handGlow = 0.55; this.rest = 0.45; this.particleAmount = 1.0; this.handColor = hexLinear('#BFD8FF');
    this.opacity = 0.45; this.stars = 1.0; this.nebulaGain = 1.0; this.useOrientations = true;
    this.nebula = [hexLinear('#7A3BFF'), hexLinear('#2FB6FF'), hexLinear('#FF4FC8')];
    this.nebulaNow = this.nebula.map((c) => [...c]);
    this.ambient = 0.8; this.ambientFrom = 100; this.ambientRamp = 20;
    this.afterPortal = 105; this.simEndFrom = 420.5; this.simEnd = 422;
    this.portalK = 0; this.duckNow = 0; this.time = 0;
    this.dolly = new THREE.Vector3();
    this.mappings = [];
    this.voices = [];
    this.names = [];
    this.seed = 20261118;

    this.hand = [0, 1].map(() => ({
      seen: false, joints: false, oriented: false,
      presence: 0, openness: 0, pinch: 0, height: 0, engaged: 0,
      pinching: false, grabbed: -1, nearest: -1, nearestDistance: 1e9,
      palm: new THREE.Vector3(), point: new THREE.Vector3(), lastPoint: new THREE.Vector3(),
      joint: Array.from({ length: 26 }, () => new THREE.Vector3()),
      rot: Array.from({ length: 26 }, () => new THREE.Quaternion()),
    }));

    this.particles = Array.from({ length: 96 }, () => ({
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(0, 1, 0),
      life: 0, span: 1, seed: 0,
    }));

    this.models = [null, null];
    this._setupWiresAndMotes();
  }

  _rand() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return (this.seed >>> 8) / 16777216;
  }

  _setupWiresAndMotes() {
    // Wires (instanced quads).
    const wg = new THREE.InstancedBufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    wg.setIndex([0, 1, 2, 0, 2, 3]);
    this.wireA = new Float32Array(MAX_WIRES * 4);
    this.wireB = new Float32Array(MAX_WIRES * 4);
    this.wireC = new Float32Array(MAX_WIRES * 3);
    this.wireAAttr = new THREE.InstancedBufferAttribute(this.wireA, 4); this.wireAAttr.setUsage(THREE.DynamicDrawUsage);
    this.wireBAttr = new THREE.InstancedBufferAttribute(this.wireB, 4); this.wireBAttr.setUsage(THREE.DynamicDrawUsage);
    this.wireCAttr = new THREE.InstancedBufferAttribute(this.wireC, 3); this.wireCAttr.setUsage(THREE.DynamicDrawUsage);
    wg.setAttribute('aA', this.wireAAttr);
    wg.setAttribute('aB', this.wireBAttr);
    wg.setAttribute('aColor', this.wireCAttr);
    wg.instanceCount = 0;
    this.wireUniforms = { uViewport: { value: new THREE.Vector2(1280, 720) }, uFade: this.shared.uFade };
    this.wireMesh = new THREE.Mesh(wg, new THREE.ShaderMaterial({
      uniforms: this.wireUniforms, vertexShader: WIRE_VERT, fragmentShader: WIRE_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.wireMesh.frustumCulled = false; this.wireMesh.renderOrder = 210;
    this.group.add(this.wireMesh);

    // Motes (instanced quads).
    const mg = new THREE.InstancedBufferGeometry();
    mg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    mg.setIndex([0, 1, 2, 0, 2, 3]);
    this.moteCS = new Float32Array(MAX_MOTES * 4);
    this.moteCI = new Float32Array(MAX_MOTES * 4);
    this.moteF = new Float32Array(MAX_MOTES);
    this.moteCSAttr = new THREE.InstancedBufferAttribute(this.moteCS, 4); this.moteCSAttr.setUsage(THREE.DynamicDrawUsage);
    this.moteCIAttr = new THREE.InstancedBufferAttribute(this.moteCI, 4); this.moteCIAttr.setUsage(THREE.DynamicDrawUsage);
    this.moteFAttr = new THREE.InstancedBufferAttribute(this.moteF, 1); this.moteFAttr.setUsage(THREE.DynamicDrawUsage);
    mg.setAttribute('aCentreSize', this.moteCSAttr);
    mg.setAttribute('aColorIntensity', this.moteCIAttr);
    mg.setAttribute('aFalloff', this.moteFAttr);
    mg.instanceCount = 0;
    this.moteMesh = new THREE.Mesh(mg, new THREE.ShaderMaterial({
      uniforms: { uFade: this.shared.uFade }, vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.moteMesh.frustumCulled = false; this.moteMesh.renderOrder = 211;
    this.group.add(this.moteMesh);
  }

  async load(assets, audio) {
    const all = audio.voices;
    this.voices = all.map((v) => ({
      placed: v.anchor !== 'none',
      vis: 0, shown: false, nearness: 0,
      handle: new THREE.Vector3(), offset: new THREE.Vector3(),
      gain: 1, cutoff: 20000, pitch: 1,
    }));
    this.names = all.map((v) => v.id);

    // Carregar gestos.json.
    let doc = null;
    try {
      const r = await fetch(assets + 'data/gestos.json', { cache: 'no-cache' });
      if (r.ok && !(r.headers.get('content-type') || '').includes('text/html')) doc = await r.json();
    } catch { /* sem gestos */ }
    if (doc) {
      this.smooth = doc.smooth ?? this.smooth;
      if (Array.isArray(doc.zone) && doc.zone.length === 2) { this.zone0 = doc.zone[0]; this.zone1 = doc.zone[1]; }
      if (doc.handles) {
        const h = doc.handles;
        this.near = h.near ?? this.near; this.far = Math.max(this.near + 0.05, h.far ?? this.far);
        this.grab = h.grab ?? this.grab; this.ret = h.return ?? this.ret; this.duck = h.duck ?? this.duck;
        this.handleGlow = h.glow ?? this.handleGlow;
        if (h.color) this.handleColor = hexLinear(h.color);
      }
      if (doc.hands) {
        const h = doc.hands;
        this.handGlow = h.glow ?? this.handGlow; this.rest = h.rest ?? this.rest;
        this.particleAmount = h.particles ?? this.particleAmount;
        if (h.color) this.handColor = hexLinear(h.color);
        this.opacity = h.opacity ?? this.opacity; this.stars = h.stars ?? this.stars;
        this.nebulaGain = h.nebula ?? this.nebulaGain;
        this.useOrientations = h.orientations ?? this.useOrientations;
        if (Array.isArray(h.colors) && h.colors.length === 3) {
          this.nebula = h.colors.map(hexLinear);
          this.nebulaNow = this.nebula.map((c) => [...c]);
        }
        this.ambient = h.ambient ?? this.ambient; this.ambientFrom = h.ambientFrom ?? this.ambientFrom;
        this.ambientRamp = h.ambientRamp ?? this.ambientRamp; this.afterPortal = h.afterPortal ?? this.afterPortal;
        this.simEndFrom = h.simEndFrom ?? this.simEndFrom; this.simEnd = h.simEnd ?? this.simEnd;
      }
      await this.music.load(doc.music || {}, assets, audio);
      const find = (id) => this.names.indexOf(id);
      this.mappings = [];
      for (const m of doc.mappings ?? []) {
        const g = m.gesture, p = m.param || 'gain', h = m.hand || 'ambas', c = m.curve || 'lin';
        if (!['proximidade', 'abertura', 'altura', 'pinca', 'pinca-arrastar'].includes(g)) continue;
        const mp = {
          gesture: g, param: g === 'pinca-arrastar' ? 'position' : p,
          hands: h === 'esquerda' ? 1 : h === 'direita' ? 2 : 3, curve: c,
          in0: m.in?.[0] ?? 0, in1: m.in?.[1] ?? 1, out0: m.out?.[0] ?? 0, out1: m.out?.[1] ?? 1,
          target: 'list', voices: [],
        };
        const ids = Array.isArray(m.target) ? m.target : [m.target || 'fontes'];
        for (const id of ids) {
          if (id === 'proxima') mp.target = 'nearest';
          else if (id === 'fontes' || id === '*') mp.target = 'sources';
          else if (id === 'musica') mp.target = 'music';
          else { const i = find(id); if (i >= 0) mp.voices.push(i); }
        }
        if (mp.target === 'list' && !mp.voices.length) continue;
        for (let i = 0; i < all.length; ++i) {
          if (mp.target === 'music' && !this.voices[i].placed) mp.voices.push(i);
          if ((mp.target === 'sources' || mp.target === 'nearest') && this.voices[i].placed) mp.voices.push(i);
        }
        this.mappings.push(mp);
      }
    }

    // Carregar modelos anatómicos left.glb e right.glb.
    const loader = new GLTFLoader();
    await Promise.all([0, 1].map((h) => this._loadHandModel(loader, h, assets + `models/hand/${h === 0 ? 'left' : 'right'}.glb`)));
  }

  async _loadHandModel(loader, h, url) {
    try {
      const gltf = await loader.loadAsync(url);
      let skinned = null;
      gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
      if (!skinned) return;
      const g = skinned.geometry;
      const posAttr = g.attributes.position, norAttr = g.attributes.normal;
      const jAttr = g.attributes.skinIndex, wAttr = g.attributes.skinWeight;
      const count = posAttr.count;
      const restPos = new Float32Array(posAttr.array);
      const restNor = new Float32Array(norAttr.array);
      const joints = new Uint8Array(count * 4);
      const weights = new Float32Array(count * 4);
      for (let v = 0; v < count; ++v) {
        const j0 = jAttr.getX(v), j1 = jAttr.getY(v), j2 = jAttr.getZ(v), j3 = jAttr.getW(v);
        joints[v * 4] = j0; joints[v * 4 + 1] = j1; joints[v * 4 + 2] = j2; joints[v * 4 + 3] = j3;
        let w0 = wAttr.getX(v), w1 = wAttr.getY(v), w2 = wAttr.getZ(v), w3 = wAttr.getW(v);
        const s = w0 + w1 + w2 + w3 || 1;
        weights[v * 4] = w0 / s; weights[v * 4 + 1] = w1 / s; weights[v * 4 + 2] = w2 / s; weights[v * 4 + 3] = w3 / s;
      }
      const skel = skinned.skeleton;
      const boneCount = skel.bones.length;
      const xrJoint = new Int32Array(boneCount);
      const invBind = skel.boneInverses.map((m) => m.clone());
      const restPosition = Array.from({ length: 26 }, () => new THREE.Vector3());
      const restRotation = Array.from({ length: 26 }, () => new THREE.Quaternion());
      const invRestRotation = Array.from({ length: 26 }, () => new THREE.Quaternion());
      const tmp = new THREE.Matrix4(), sTmp = new THREE.Vector3();
      for (let k = 0; k < boneCount; ++k) {
        const j = JOINT_INDEX[skel.bones[k].name] ?? -1;
        xrJoint[k] = j;
        if (j >= 0) {
          tmp.copy(invBind[k]).invert();
          tmp.decompose(restPosition[j], restRotation[j], sTmp);
          restRotation[j].normalize();
          invRestRotation[j].copy(restRotation[j]).invert();
        }
      }
      restPosition[PALM].lerpVectors(restPosition[WRIST], restPosition[MIDDLE_PROXIMAL], 0.5);
      // Plano da palma e eixo do pulso em repouso.
      const n = new THREE.Vector3().subVectors(restPosition[7], restPosition[WRIST])
        .cross(new THREE.Vector3().subVectors(restPosition[22], restPosition[WRIST])).normalize();
      const palmMid = new THREE.Vector3().lerpVectors(restPosition[WRIST], restPosition[MIDDLE_PROXIMAL], 0.6);
      const palmPlane = new THREE.Vector4(n.x, n.y, n.z, n.dot(palmMid));
      const axis = new THREE.Vector3().subVectors(restPosition[MIDDLE_PROXIMAL], restPosition[WRIST]).normalize();
      let cut = 1e9;
      const vp = new THREE.Vector3();
      for (let v = 0; v < count; ++v) { vp.set(restPos[3 * v], restPos[3 * v + 1], restPos[3 * v + 2]); cut = Math.min(cut, axis.dot(vp)); }
      const wristAxis = new THREE.Vector4(axis.x, axis.y, axis.z, cut);

      // Geometria dinâmica para skinning no CPU + paralaxe no shader.
      const dg = new THREE.BufferGeometry();
      const worldArr = new Float32Array(count * 3);
      const normArr = new Float32Array(count * 3);
      const turnArr = new Float32Array(count * 4);
      const worldAttr = new THREE.BufferAttribute(worldArr, 3); worldAttr.setUsage(THREE.DynamicDrawUsage);
      const normAttr = new THREE.BufferAttribute(normArr, 3); normAttr.setUsage(THREE.DynamicDrawUsage);
      const turnAttr = new THREE.BufferAttribute(turnArr, 4); turnAttr.setUsage(THREE.DynamicDrawUsage);
      dg.setAttribute('position', worldAttr);
      dg.setAttribute('normal', normAttr);
      dg.setAttribute('aRest', new THREE.BufferAttribute(restPos, 3));
      dg.setAttribute('aTurn', turnAttr);
      dg.setIndex(g.index.clone());

      const uniforms = {
        uA: { value: new THREE.Vector4() }, uB: { value: new THREE.Vector4() }, uC: { value: new THREE.Vector4() },
        uPalm: { value: palmPlane }, uWrist: { value: wristAxis }, uMisc: { value: new THREE.Vector4() },
        uBass: this.shared.uBass, uFade: this.shared.uFade, uGrade: this.shared.uGrade,
      };
      const depthMesh = new THREE.Mesh(dg, new THREE.ShaderMaterial({
        uniforms, vertexShader: GALAXY_VERT, fragmentShader: GALAXY_DEPTH_FRAG,
        side: THREE.DoubleSide, colorWrite: false, depthWrite: true, depthTest: true,
      }));
      const colorMesh = new THREE.Mesh(dg, new THREE.ShaderMaterial({
        uniforms, vertexShader: GALAXY_VERT, fragmentShader: GALAXY_FRAG,
        side: THREE.DoubleSide, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }));
      depthMesh.frustumCulled = colorMesh.frustumCulled = false;
      depthMesh.renderOrder = 200; colorMesh.renderOrder = 201;
      depthMesh.visible = colorMesh.visible = false;
      this.group.add(depthMesh, colorMesh);

      this.models[h] = {
        count, restPos, restNor, joints, weights, boneCount, xrJoint, invBind,
        restPosition, restRotation, invRestRotation,
        worldArr, normArr, turnArr, worldAttr, normAttr, turnAttr,
        uniforms, depthMesh, colorMesh,
        boneMats: Array.from({ length: boneCount }, () => new THREE.Matrix4()),
        boneQuats: Array.from({ length: boneCount }, () => new THREE.Quaternion()),
      };
    } catch (e) { console.warn('Mãos: erro ao carregar modelo', url, e); }
  }

  _skin(h, alpha) {
    const m = this.models[h], s = this.hand[h];
    if (!m) return;
    if (alpha < 0.004) { m.depthMesh.visible = m.colorMesh.visible = false; return; }
    const rot = Array.from({ length: 26 }, () => new THREE.Quaternion());
    if (s.oriented && this.useOrientations) {
      for (let j = 0; j < 26; ++j) rot[j].copy(s.rot[j]);
    } else {
      const frame = (J) => {
        const x = new THREE.Vector3().subVectors(J[7], J[22]).add(new THREE.Vector3(1e-6, 0, 0)).normalize();
        const z = new THREE.Vector3().crossVectors(x, new THREE.Vector3().subVectors(J[MIDDLE_PROXIMAL], J[WRIST])).add(new THREE.Vector3(0, 0, 1e-6)).normalize();
        const y = new THREE.Vector3().crossVectors(z, x);
        return new THREE.Matrix4().makeBasis(x, y, z);
      };
      const fCur = frame(s.joint), fRest = frame(m.restPosition).transpose();
      const palm = new THREE.Quaternion().setFromRotationMatrix(fCur.multiply(fRest)).normalize();
      const base = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), delta = new THREE.Quaternion();
      for (let j = 1; j < 26; ++j) {
        const tip = j === 5 || j === 10 || j === 15 || j === 20 || j === 25;
        const a = tip ? j - 1 : j, b = a + 1;
        base.copy(palm).multiply(m.restRotation[j]);
        if (j === WRIST) rot[j].copy(base);
        else {
          va.subVectors(m.restPosition[b], m.restPosition[a]).applyQuaternion(palm).normalize();
          vb.subVectors(s.joint[b], s.joint[a]).normalize();
          delta.setFromUnitVectors(va, vb);
          rot[j].copy(delta).multiply(base);
        }
      }
    }
    const pos = new THREE.Vector3(), scale1 = new THREE.Vector3(1, 1, 1);
    for (let k = 0; k < m.boneCount; ++k) {
      const j = m.xrJoint[k];
      if (j < 0) continue;
      pos.copy(s.joint[j]).add(this.dolly);
      m.boneMats[k].compose(pos, rot[j], scale1).multiply(m.invBind[k]);
      m.boneQuats[k].copy(rot[j]).multiply(m.invRestRotation[j]);
    }
    const rp = m.restPos, rn = m.restNor, jb = m.joints, wb = m.weights;
    const wa = m.worldArr, na = m.normArr, ta = m.turnArr;
    for (let v = 0; v < m.count; ++v) {
      const v3 = v * 3, v4 = v * 4;
      const rx = rp[v3], ry = rp[v3 + 1], rz = rp[v3 + 2];
      let wx = 0, wy = 0, wz = 0;
      let qx = 0, qy = 0, qz = 0, qw = 0;
      const fQ = m.boneQuats[jb[v4]];
      for (let c = 0; c < 4; ++c) {
        const w = wb[v4 + c];
        if (w <= 0) continue;
        const k = jb[v4 + c], e = m.boneMats[k].elements, q = m.boneQuats[k];
        wx += w * (e[0] * rx + e[4] * ry + e[8] * rz + e[12]);
        wy += w * (e[1] * rx + e[5] * ry + e[9] * rz + e[13]);
        wz += w * (e[2] * rx + e[6] * ry + e[10] * rz + e[14]);
        const sign = (q.x * fQ.x + q.y * fQ.y + q.z * fQ.z + q.w * fQ.w) < 0 ? -w : w;
        qx += q.x * sign; qy += q.y * sign; qz += q.z * sign; qw += q.w * sign;
      }
      const ql = Math.hypot(qx, qy, qz, qw) || 1;
      qx /= ql; qy /= ql; qz /= ql; qw /= ql;
      wa[v3] = wx; wa[v3 + 1] = wy; wa[v3 + 2] = wz;
      // Rodar normal por q: v + 2*cross(q.xyz, cross(q.xyz, v) + q.w*v).
      const nx = rn[v3], ny = rn[v3 + 1], nz = rn[v3 + 2];
      const tx = qy * nz - qz * ny + qw * nx, ty = qz * nx - qx * nz + qw * ny, tz = qx * ny - qy * nx + qw * nz;
      na[v3] = nx + 2 * (qy * tz - qz * ty);
      na[v3 + 1] = ny + 2 * (qz * tx - qx * tz);
      na[v3 + 2] = nz + 2 * (qx * ty - qy * tx);
      ta[v4] = qx; ta[v4 + 1] = qy; ta[v4 + 2] = qz; ta[v4 + 3] = qw;
    }
    m.worldAttr.needsUpdate = m.normAttr.needsUpdate = m.turnAttr.needsUpdate = true;
    const basic = [0.42, 0.45, 0.5], pk = this.portalK;
    const mix3 = (a, b, x) => [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x, a[2] + (b[2] - a[2]) * x];
    const c0 = mix3(basic, this.nebulaNow[0], pk);
    const c1 = mix3(basic.map((v) => v * 1.2), this.nebulaNow[1], pk);
    const c2 = this.nebulaNow[2];
    m.uniforms.uA.value.set(c0[0], c0[1], c0[2], this.opacity);
    m.uniforms.uB.value.set(c1[0], c1[1], c1[2], this.stars * pk);
    m.uniforms.uC.value.set(c2[0], c2[1], c2[2], this.nebulaGain * pk);
    m.uniforms.uMisc.value.set(h ? 0.63 : 0.17, alpha, this.time, this.music.flash[h]);
    m.depthMesh.visible = m.colorMesh.visible = true;
  }

  setEnvironment(trackTime, p) {
    const w = this.ambient * sstep(this.ambientFrom, this.ambientFrom + Math.max(this.ambientRamp, 0.01), trackTime);
    const tint = (c, ref) => {
      const r0 = Math.max(c[0], 0), g0 = Math.max(c[1], 0), b0 = Math.max(c[2], 0);
      const m = Math.max(r0, g0, b0, 1e-4);
      let r = r0 / m, g = g0 / m, b = b0 / m;
      const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
      r = Math.max(0, lum + (r - lum) * 1.8); g = Math.max(0, lum + (g - lum) * 1.8); b = Math.max(0, lum + (b - lum) * 1.8);
      const m2 = Math.max(r, g, b, 1e-4), refMax = Math.max(ref[0], ref[1], ref[2]);
      return [r / m2 * refMax, g / m2 * refMax, b / m2 * refMax];
    };
    const mix3 = (a, b, x) => [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x, a[2] + (b[2] - a[2]) * x];
    const env = [
      mix3([p.skyHorizon[0] + p.fogColor[0], p.skyHorizon[1] + p.fogColor[1], p.skyHorizon[2] + p.fogColor[2]], p.skyGlow, 0.5),
      mix3(p.lightColor, p.sandColor, 0.5),
      p.skyGlow,
    ];
    for (let c = 0; c < 3; ++c) this.nebulaNow[c] = mix3(this.nebula[c], tint(env[c], this.nebula[c]), w);
  }

  handleRadius(distance) { return this.near + (this.far - this.near) * (1 - Math.exp(-distance / 40)); }
  handleDistance(radius) {
    const u = Math.min(0.9995, Math.max(0, (radius - this.near) / (this.far - this.near)));
    return Math.min(300, Math.max(1, -40 * Math.log(1 - u)));
  }

  // Lê as mãos (XRHand ou comandos) de um XRFrame no espaço do mundo.
  readXR(xrFrame, xrSpace, session) {
    const out = [{ active: false }, { active: false }];
    if (!xrFrame || !xrSpace || !session) return out;
    for (const src of session.inputSources ?? []) {
      const h = src.handedness === 'left' ? 0 : src.handedness === 'right' ? 1 : -1;
      if (h < 0) continue;
      if (src.hand && xrFrame.getJointPose) {
        const joint = Array.from({ length: 26 }, () => new THREE.Vector3());
        const rot = Array.from({ length: 26 }, () => new THREE.Quaternion());
        let ok = true;
        for (const name of XR_JOINTS) {
          const space = src.hand.get(name);
          const pose = space ? xrFrame.getJointPose(space, xrSpace) : null;
          if (!pose) { ok = false; break; }
          const j = JOINT_INDEX[name], p = pose.transform.position, q = pose.transform.orientation;
          joint[j].set(p.x, p.y, p.z);
          rot[j].set(q.x, q.y, q.z, q.w);
        }
        if (ok) {
          joint[PALM].lerpVectors(joint[WRIST], joint[MIDDLE_PROXIMAL], 0.5);
          rot[PALM].copy(rot[WRIST]);
          out[h] = {
            active: true, joints: true, oriented: true, joint, rot,
            palm: joint[PALM].clone(),
            pinchPoint: new THREE.Vector3().lerpVectors(joint[THUMB_TIP], joint[INDEX_TIP], 0.5),
          };
          continue;
        }
      }
      if (src.gripSpace) {
        const pose = xrFrame.getPose(src.gripSpace, xrSpace);
        if (pose) {
          const p = pose.transform.position, q = pose.transform.orientation;
          const palm = new THREE.Vector3(p.x, p.y, p.z);
          const quat = new THREE.Quaternion(q.x, q.y, q.z, q.w);
          const pinchPoint = new THREE.Vector3(0, -0.02, -0.07).applyQuaternion(quat).add(palm);
          const btns = src.gamepad?.buttons ?? [];
          out[h] = {
            active: true, joints: false, oriented: false, palm, pinchPoint,
            trigger: btns[0]?.value ?? 0, squeeze: btns[1]?.value ?? 0,
          };
        }
      }
    }
    return out;
  }

  // Mãos sintéticas para ensaio em desktop (?maos).
  synthetic(worldFromHead, time) {
    const out = [{ active: true, joints: true, oriented: false }, { active: true, joints: true, oriented: false }];
    const p4 = new THREE.Vector3();
    for (let h = 0; h < 2; ++h) {
      const side = h ? 1 : -1;
      const curl = h === 0 ? 0.5 - 0.5 * Math.cos(time * 1.3) : 0.15;
      const pinch = h === 0 ? 0 : sstep(0.2, 0.5, Math.sin(time * 0.9));
      const wrist = h === 0
        ? new THREE.Vector3(-0.2, -0.2 + 0.05 * Math.sin(time * 0.5), -0.42)
        : new THREE.Vector3(0.2 + 0.08 * Math.sin(time * 0.7), -0.3 + 0.22 * Math.sin(time * 0.45), -0.4);
      const fwd = new THREE.Vector3(-0.15 * side, 0.45, -1).normalize();
      const right = new THREE.Vector3(side, 0, 0);
      const down = new THREE.Vector3().crossVectors(fwd, right).multiplyScalar(side).normalize();
      const j = Array.from({ length: 26 }, () => new THREE.Vector3());
      j[WRIST].copy(wrist);
      j[PALM].copy(wrist).addScaledVector(fwd, 0.05);
      const spread = [-0.028, -0.008, 0.012, 0.03], len = [0.04, 0.045, 0.041, 0.032];
      for (let f = 0; f < 4; ++f) {
        const base = 6 + f * 5;
        let c = curl; if (f === 0) c = Math.max(c, pinch * 0.75);
        const p = wrist.clone().addScaledVector(fwd, 0.03).addScaledVector(right, spread[f] * 0.5);
        j[base].copy(p);
        p.copy(wrist).addScaledVector(fwd, 0.09).addScaledVector(right, spread[f]);
        j[base + 1].copy(p);
        let angle = 0;
        for (let k = 0; k < 3; ++k) {
          angle += c * 1.35;
          const seg = len[f] * (k === 0 ? 1 : k === 1 ? 0.65 : 0.5);
          p.addScaledVector(fwd, Math.cos(angle) * seg).addScaledVector(down, Math.sin(angle) * seg);
          j[base + 2 + k].copy(p);
        }
      }
      const inner = right.clone().negate();
      j[2].copy(wrist).addScaledVector(fwd, 0.015).addScaledVector(inner, 0.02);
      const open = fwd.clone().multiplyScalar(0.6).addScaledVector(inner, 0.8).addScaledVector(down, 0.2).normalize();
      j[3].copy(j[2]).addScaledVector(open, 0.04);
      j[4].copy(j[3]).addScaledVector(open, 0.032);
      j[5].copy(j[4]).addScaledVector(open, 0.026);
      const mid3 = j[3].clone().lerp(j[INDEX_TIP], 0.6);
      j[4].lerp(mid3, pinch);
      j[5].lerp(j[INDEX_TIP].clone().addScaledVector(down, 0.004), pinch);
      for (let i = 0; i < 26; ++i) { p4.copy(j[i]).applyMatrix4(worldFromHead); j[i].copy(p4); }
      out[h].joint = j;
      out[h].rot = Array.from({ length: 26 }, () => new THREE.Quaternion());
      out[h].palm = j[PALM].clone();
      out[h].pinchPoint = j[THUMB_TIP].clone().lerp(j[INDEX_TIP], 0.5);
    }
    return out;
  }

  update(dt, realTime, inWorld, headWorld, dollyVec, trackTime, audio, viewport) {
    this.time = realTime;
    this.wireUniforms.uViewport.value.set(viewport[0], viewport[1]);
    this.portalK = sstep(this.afterPortal - 1, this.afterPortal + 4, trackTime) * (1 - sstep(this.simEndFrom, this.simEnd, trackTime));
    const awakened = this.portalK > 0.5;
    this.dolly.copy(dollyVec);
    for (const m of this.models) if (m) m.depthMesh.visible = m.colorMesh.visible = false;

    const head = new THREE.Vector3().subVectors(headWorld, dollyVec);
    const chest = head.clone().add(new THREE.Vector3(0, -0.22, 0));
    const k = toward(dt, this.smooth), kFast = toward(dt, 0.04);
    const all = audio.voices;
    if (this.voices.length !== all.length) return;

    // Converter inputs para o espaço do dolly.
    const inp = inWorld.map((raw) => {
      if (!raw?.active) return { active: false };
      return {
        active: true, joints: !!raw.joints, oriented: !!raw.oriented,
        palm: raw.palm.clone().sub(dollyVec),
        pinchPoint: raw.pinchPoint.clone().sub(dollyVec),
        joint: raw.joint ? raw.joint.map((v) => v.clone().sub(dollyVec)) : null,
        rot: raw.rot || null, trigger: raw.trigger ?? 0, squeeze: raw.squeeze ?? 0,
      };
    });

    // 1. Gestos por mão.
    for (let h = 0; h < 2; ++h) {
      const s = this.hand[h], i = inp[h];
      s.presence += ((i.active ? 1 : 0) - s.presence) * toward(dt, 0.2);
      if (!i.active) {
        s.engaged += -s.engaged * k; s.pinch += -s.pinch * k;
        if (s.presence < 0.01) s.seen = false;
        continue;
      }
      let openness, pinch, point;
      if (i.joints && i.joint) {
        const size = Math.max(0.05, i.joint[WRIST].distanceTo(i.joint[MIDDLE_PROXIMAL]));
        let reach = 0;
        for (let t = 1; t < 5; ++t) reach += i.joint[TIPS[t]].distanceTo(i.joint[WRIST]);
        openness = clamp01((reach / (4 * size) - 0.95) / (1.9 - 0.95));
        const gap = i.joint[THUMB_TIP].distanceTo(i.joint[INDEX_TIP]);
        pinch = 1 - clamp01((gap - 0.015) / (0.07 - 0.015));
        point = new THREE.Vector3().lerpVectors(i.joint[THUMB_TIP], i.joint[INDEX_TIP], 0.5);
      } else {
        openness = 1 - clamp01(i.squeeze); pinch = clamp01(i.trigger); point = i.pinchPoint;
      }
      if (!s.seen) {
        s.seen = true; s.openness = openness; s.pinch = pinch;
        s.palm.copy(i.palm); s.point.copy(point); s.lastPoint.copy(point);
        s.height = i.palm.y - head.y;
        if (i.joint) for (let j = 0; j < 26; ++j) { s.joint[j].copy(i.joint[j]); if (i.rot) s.rot[j].copy(i.rot[j]); }
      }
      s.joints = i.joints; s.oriented = i.oriented;
      s.openness += (openness - s.openness) * k;
      s.pinch += (pinch - s.pinch) * toward(dt, this.smooth * 0.4);
      s.palm.lerp(i.palm, kFast); s.lastPoint.copy(s.point); s.point.lerp(point, kFast);
      if (i.joint) {
        for (let j = 0; j < 26; ++j) {
          s.joint[j].lerp(i.joint[j], kFast);
          if (i.oriented && i.rot) s.rot[j].slerp(i.rot[j], kFast);
        }
      }
      s.height += ((s.palm.y - head.y) - s.height) * k;
      s.engaged += (sstep(this.zone0, this.zone1, s.palm.y - head.y) - s.engaged) * k;
      const was = s.pinching;
      s.pinching = s.pinching ? s.pinch > 0.5 : s.pinch > 0.8;
      if (was && !s.pinching && s.grabbed >= 0) s.grabbed = -1;
    }

    // 1b. Música das mãos (apontar + estalo).
    const mh = [0, 1].map((h) => ({
      active: awakened && inp[h].active && this.hand[h].grabbed < 0,
      joints: inp[h].joints,
      joint: inp[h].joint ? inp[h].joint.map((v) => [v.x, v.y, v.z]) : null,
      palm: inp[h].active ? [inp[h].palm.x, inp[h].palm.y, inp[h].palm.z] : [0, 0, 0],
      openness: this.hand[h].openness,
    }));
    this.music.update(realTime, dt, mh, [head.x, head.y, head.z], audio);

    // 2. Pontos das fontes à volta do peito.
    const tmp = new THREE.Vector3();
    for (let v = 0; v < all.length; ++v) {
      const vs = this.voices[v], a = all[v];
      vs.vis += ((vs.placed && a.level > 0.003 ? 1 : 0) - vs.vis) * toward(dt, vs.vis < 0.5 ? 0.3 : 2.5);
      vs.shown = vs.vis > 0.03 && this.portalK > 0.01;
      vs.nearness = 0;
      if (!vs.shown) continue;
      tmp.set(a.worldPos[0] - dollyVec.x, a.worldPos[1] - dollyVec.y, a.worldPos[2] - dollyVec.z).sub(head);
      const d = Math.max(tmp.length(), 0.01);
      vs.handle.copy(chest).addScaledVector(tmp, this.handleRadius(d) / d);
    }
    const nearest = [-1, -1], nearestD = [1e9, 1e9];
    for (let h = 0; h < 2; ++h) {
      const s = this.hand[h];
      if (s.presence < 0.5) continue;
      for (let v = 0; v < all.length; ++v) {
        if (!this.voices[v].shown) continue;
        const d = this.voices[v].handle.distanceTo(s.point);
        if (d < nearestD[h]) { nearestD[h] = d; nearest[h] = v; }
        this.voices[v].nearness = Math.max(this.voices[v].nearness, s.engaged * (1 - sstep(this.grab, this.grab * 3.5, d)));
      }
      s.nearest = nearest[h]; s.nearestDistance = nearestD[h];
    }

    // 3. Ligações gesto → som.
    const gain = new Float32Array(all.length).fill(1);
    const cutoff = new Float32Array(all.length).fill(20000);
    const pitch = new Float32Array(all.length).fill(1);
    if (!awakened) { this.hand[0].grabbed = -1; this.hand[1].grabbed = -1; }
    for (const m of (awakened ? this.mappings : [])) {
      for (let h = 0; h < 2; ++h) {
        const s = this.hand[h];
        if (!(m.hands & (1 << h)) || s.presence < 0.5) continue;
        if (m.gesture === 'pinca-arrastar') {
          if (s.pinching && s.grabbed < 0 && s.engaged > 0.3 && nearest[h] >= 0 && nearestD[h] < this.grab &&
              all[nearest[h]].anchor !== 'astro' && m.voices.includes(nearest[h]) && this.hand[1 - h].grabbed !== nearest[h]) {
            s.grabbed = nearest[h];
          }
          if (s.grabbed >= 0 && s.pinching) {
            const vs = this.voices[s.grabbed], a = all[s.grabbed];
            const rel = new THREE.Vector3().subVectors(s.point, chest);
            const r = Math.max(rel.length(), 0.05);
            const wanted = head.clone().addScaledVector(rel, this.handleDistance(r) / r);
            const off = new THREE.Vector3();
            if (a.anchor === 'mundo') {
              off.set(wanted.x + dollyVec.x - a.position[0], wanted.y + dollyVec.y - a.position[1], wanted.z + dollyVec.z - a.position[2]);
            } else {
              const ang = (a.orbit * Math.PI / 180) * trackTime, c = Math.cos(ang), sn = Math.sin(ang);
              off.set(wanted.x * c - wanted.z * sn - a.position[0], wanted.y - a.position[1], wanted.x * sn + wanted.z * c - a.position[2]);
            }
            vs.offset.lerp(off, toward(dt, 0.12));
            vs.nearness = 1;
          }
          continue;
        }
        if (s.engaged < 0.002) continue;
        for (const v of m.voices) {
          const vs = this.voices[v];
          let w = s.engaged, x = 0;
          if (m.gesture === 'proximidade') { if (!vs.shown) continue; x = vs.handle.distanceTo(s.point); }
          else if (m.gesture === 'abertura') x = s.openness;
          else if (m.gesture === 'altura') x = s.height;
          else x = s.pinch;
          if (m.target === 'nearest') {
            if (!vs.shown) continue;
            w *= s.grabbed === v ? 1 : 1 - sstep(this.grab * 1.2, this.grab * 3.0, vs.handle.distanceTo(s.point));
          }
          if (w < 0.002) continue;
          let u = clamp01((x - m.in0) / (m.in1 - m.in0 || 1e-6));
          if (m.curve === 'suave') u = u * u * (3 - 2 * u);
          const out = m.curve === 'exp' && m.out0 > 0 && m.out1 > 0 ? m.out0 * Math.pow(m.out1 / m.out0, u) : m.out0 + (m.out1 - m.out0) * u;
          if (m.param === 'gain') gain[v] *= 1 + (out - 1) * w;
          else if (m.param === 'pitch') pitch[v] *= Math.pow(Math.max(out, 0.05), w);
          else if (m.param === 'cutoff') cutoff[v] = Math.min(cutoff[v], 20000 * Math.pow(Math.min(20000, Math.max(60, out)) / 20000, w));
        }
      }
    }
    if (this.duck > 0) {
      const held = this.hand[0].grabbed >= 0 ? this.hand[0].grabbed : this.hand[1].grabbed;
      this.duckNow += ((held >= 0 ? 1 : 0) - this.duckNow) * toward(dt, held >= 0 ? 0.15 : 0.6);
      for (let v = 0; v < all.length; ++v) {
        const mine = this.hand[0].grabbed === v || this.hand[1].grabbed === v;
        if (!mine) gain[v] *= 1 - this.duck * this.duckNow * (all[v].layer ? 0.5 : 1);
      }
    }
    const anyGrab = this.hand[0].grabbed >= 0 || this.hand[1].grabbed >= 0;
    for (let v = 0; v < all.length; ++v) {
      const vs = this.voices[v], a = all[v];
      vs.gain += (gain[v] - vs.gain) * k;
      vs.pitch += (pitch[v] - vs.pitch) * k;
      vs.cutoff *= Math.pow(cutoff[v] / vs.cutoff, k);
      a.gain = vs.gain; a.cutoff = vs.cutoff; a.pitch = vs.pitch;
      if (this.ret > 0 && !(anyGrab && (this.hand[0].grabbed === v || this.hand[1].grabbed === v))) vs.offset.multiplyScalar(Math.exp(-dt / this.ret));
      a.offset[0] = vs.offset.x; a.offset[1] = vs.offset.y; a.offset[2] = vs.offset.z;
    }

    // 4. Desenho: mãos, fios, partículas e pontos das fontes.
    let wCount = 0, mCount = 0;
    const addWire = (a, b, col, intensity, width = 0.0012) => {
      if (intensity < 0.003 || wCount >= MAX_WIRES) return;
      const i4 = wCount * 4, i3 = wCount * 3;
      this.wireA[i4] = a.x + dollyVec.x; this.wireA[i4 + 1] = a.y + dollyVec.y; this.wireA[i4 + 2] = a.z + dollyVec.z; this.wireA[i4 + 3] = width;
      this.wireB[i4] = b.x + dollyVec.x; this.wireB[i4 + 1] = b.y + dollyVec.y; this.wireB[i4 + 2] = b.z + dollyVec.z; this.wireB[i4 + 3] = intensity;
      this.wireC[i3] = col[0]; this.wireC[i3 + 1] = col[1]; this.wireC[i3 + 2] = col[2];
      ++wCount;
    };
    const addMote = (p, size, col, intensity, falloff = 2.6) => {
      if (intensity < 0.002 || mCount >= MAX_MOTES) return;
      const i4 = mCount * 4;
      this.moteCS[i4] = p.x + dollyVec.x; this.moteCS[i4 + 1] = p.y + dollyVec.y; this.moteCS[i4 + 2] = p.z + dollyVec.z; this.moteCS[i4 + 3] = size;
      this.moteCI[i4] = col[0]; this.moteCI[i4 + 1] = col[1]; this.moteCI[i4 + 2] = col[2]; this.moteCI[i4 + 3] = intensity;
      this.moteF[mCount] = falloff;
      ++mCount;
    };

    let anyEngaged = 0;
    for (let h = 0; h < 2; ++h) {
      const s = this.hand[h];
      if (s.presence < 0.01) continue;
      anyEngaged = Math.max(anyEngaged, s.engaged * s.presence);
      const glow = this.handGlow * s.presence * (this.rest + (1 - this.rest) * s.engaged);
      const flicker = 0.9 + 0.1 * Math.sin(realTime * 7 + h * 2.1);
      if (s.joints) {
        this._skin(h, clamp01(s.presence * (this.rest + (1 - this.rest) * s.engaged) * 1.15));
      } else {
        const radius = 0.035 + 0.03 * s.openness;
        let prev = null, first = null;
        for (let j = 0; j < 9; ++j) {
          const a = (Math.PI * 2 * j) / 9 + realTime * 0.3;
          const p = s.palm.clone().add(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * 0.8 * radius, Math.sin(a * 2) * 0.25 * radius));
          addMote(p, 0.0025, this.handColor, glow * flicker * 1.6, 2.2);
          if (prev) addWire(prev, p, this.handColor, glow * 0.6); else first = p;
          if (j % 3 === 0) addWire(p, s.palm, this.handColor, glow * 0.3);
          prev = p;
        }
        if (prev && first) addWire(prev, first, this.handColor, glow * 0.6);
      }
      addMote(s.point, 0.006 + 0.008 * s.pinch, this.handColor, glow * s.pinch * 0.9, 3.5);
      const speed = s.point.distanceTo(s.lastPoint) / Math.max(dt, 1e-3);
      const rate = this.portalK * this.particleAmount * s.presence * (this.rest + s.engaged) * Math.min(speed * 60, 90);
      for (let n = Math.floor(rate * dt + this._rand()); n > 0; --n) {
        const p = this.particles.find((q) => q.life <= 0);
        if (!p) break;
        const from = s.joints ? s.joint[TIPS[Math.floor(this._rand() * 4.999)]] : s.palm;
        p.pos.set(from.x + (this._rand() - 0.5) * 0.012, from.y + (this._rand() - 0.5) * 0.012, from.z + (this._rand() - 0.5) * 0.012);
        const vx = (s.point.x - s.lastPoint.x) / Math.max(dt, 1e-3), vy = (s.point.y - s.lastPoint.y) / Math.max(dt, 1e-3), vz = (s.point.z - s.lastPoint.z) / Math.max(dt, 1e-3);
        p.vel.set(vx * 0.12 + (this._rand() - 0.5) * 0.05, vy * 0.12 + this._rand() * 0.03, vz * 0.12 + (this._rand() - 0.5) * 0.05);
        p.span = p.life = 0.7 + 0.9 * this._rand();
        p.axis.set(this._rand() - 0.5, this._rand() - 0.5, this._rand() - 0.5);
        p.seed = this._rand();
      }
    }

    const ax = new THREE.Vector3(), ay = new THREE.Vector3(), upRef = new THREE.Vector3(0.3, 1.0, 0.2);
    const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt; p.vel.multiplyScalar(Math.exp(-dt * 1.6)); p.vel.y -= 0.035 * dt; p.pos.addScaledVector(p.vel, dt);
      const f = clamp01(p.life / p.span), light = this.handGlow * 1.4 * f;
      if (p.seed > 0.3) { addMote(p.pos, 0.0018 + 0.001 * p.seed, this.handColor, light, 2.2); continue; }
      ax.crossVectors(p.axis, upRef);
      if (ax.lengthSq() > 1e-12) ax.normalize(); else ax.set(1, 0, 0);
      ay.crossVectors(ax, p.axis).addScalar(1e-6).normalize();
      const turn = realTime * 1.5 * (p.seed * 6 - 0.9), size = 0.004 + 0.012 * p.seed;
      for (let c = 0; c < 3; ++c) {
        const a = turn + 2.0943951 * c + (c === 1 ? 0.5 : 0);
        tri[c].copy(p.pos).addScaledVector(ax, Math.cos(a) * size).addScaledVector(ay, Math.sin(a) * size);
        addMote(tri[c], 0.0014, this.handColor, light, 2.2);
      }
      for (let c = 0; c < 3; ++c) addWire(tri[c], tri[(c + 1) % 3], this.handColor, light * 0.45);
    }

    const tet = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let v = 0; v < all.length; ++v) {
      const vs = this.voices[v];
      if (!vs.shown) continue;
      const level = Math.min(1, all[v].level * 4);
      const held = this.hand[0].grabbed === v || this.hand[1].grabbed === v;
      const light = this.portalK * this.handleGlow * vs.vis * (0.04 + 0.3 * anyEngaged + 0.9 * vs.nearness + (held ? 0.8 : 0)) * (0.5 + 0.5 * level);
      const size = 0.009 + 0.007 * level + 0.005 * vs.nearness, turn = realTime * 0.35 + v * 1.7;
      for (let c = 0; c < 3; ++c) {
        const a = turn + 2.0943951 * c;
        tet[c].set(vs.handle.x + Math.cos(a) * 0.94 * size, vs.handle.y - 0.33 * size, vs.handle.z + Math.sin(a) * 0.94 * size);
      }
      tet[3].set(vs.handle.x, vs.handle.y + size, vs.handle.z);
      for (let a = 0; a < 4; ++a) for (let b = a + 1; b < 4; ++b) addWire(tet[a], tet[b], this.handleColor, light * 1.1);
      addMote(vs.handle, 0.003 + 0.002 * vs.nearness, this.handleColor, light * 3.0, 2.2);
      addMote(vs.handle, 0.02 + 0.012 * vs.nearness, this.handleColor, light * 0.2, 3.2);
      if (held) for (let h = 0; h < 2; ++h) if (this.hand[h].grabbed === v) addWire(this.hand[h].point, vs.handle, this.handleColor, light * 0.8);
    }

    this.wireMesh.geometry.instanceCount = wCount;
    this.wireMesh.visible = wCount > 0;
    if (wCount > 0) { this.wireAAttr.needsUpdate = this.wireBAttr.needsUpdate = this.wireCAttr.needsUpdate = true; }
    this.moteMesh.geometry.instanceCount = mCount;
    this.moteMesh.visible = mCount > 0;
    if (mCount > 0) { this.moteCSAttr.needsUpdate = this.moteCIAttr.needsUpdate = this.moteFAttr.needsUpdate = true; }
  }

  anyActive() { return this.hand[0].presence > 0.5 || this.hand[1].presence > 0.5; }

  debugLine() {
    let line = '';
    for (let h = 0; h < 2; ++h) {
      const s = this.hand[h], tag = h ? 'D' : 'E';
      if (s.presence < 0.5) line += `${tag} -  `;
      else {
        const lbl = s.grabbed >= 0 ? ` > ${this.names[s.grabbed]}` : s.nearest >= 0 ? ` ${this.names[s.nearest]} ${s.nearestDistance.toFixed(2)}m` : '';
        line += `${tag}${s.engaged > 0.5 ? '*' : ''} ab ${s.openness.toFixed(2)} pi ${s.pinch.toFixed(2)} al ${s.height >= 0 ? '+' : ''}${s.height.toFixed(2)}${lbl}  `;
      }
    }
    return line.trim();
  }
}
