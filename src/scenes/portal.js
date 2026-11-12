// F3: muralha de lajes verticais de pedra escura, erodida e irregular, com veios dourados finos, e um portal
// em cápsula cuja luz sai da própria pedra: a borda da abertura acende por dentro, como uma fenda, sem tubo de
// néon. Vê-se ao longe desde o Limiar como uma fenda de luz; acende-se entre portal.igniteStart e igniteEnd;
// a travessia (portal.crossing) muda de fase sem salto: o interior do portal mostra o céu da fase seguinte,
// com o mesmo shader do céu, por isso quando a câmara atravessa o plano o céu de trás já é o que se via pela
// abertura. Uma ligeira refração faz tremer o interior.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, FOG, GAZE, LIGHTING, FAMILY_DEFINES, BUMP, ROCK } from '../shaderlib.js';
import { SKY_FUNCTION, skyUniforms, setSkyParams } from '../sky.js';
import { makeHalo } from '../glow.js';
import { smooth } from '../timeline.js';

const W = 4.4, H = 9.6, R = W / 2, BASE = -0.7;      // cápsula: largura, altura total, raio, base (m)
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
// Ruído determinístico por posição (os vértices repetidos entre faces deslocam-se igual: sem rachas).
export function hash3(x, y, z) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
// Laje: caixa subdividida, deformada por ruído (faces onduladas, arestas gastas) e com o topo partido.
export function slab(w, h, d, rnd, detail = 1) {
  const box = detail >= 1
    ? new THREE.BoxGeometry(w, h, d, Math.max(2, Math.round(w / 0.7)), Math.max(4, Math.round(h / 0.9)), 2)
    : new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / 0.7 * detail)), Math.max(2, Math.round(h / 0.9 * detail)), 1);
  const p = box.attributes.position, seed = rnd() * 100, top = h / 2;
  for (let i = 0; i < p.count; ++i) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Topo partido: cada coluna de vértices do topo baixa uma quantidade diferente.
    if (y > top - 1e-3) y -= 0.3 + 2.2 * noise3(x * 0.9 + seed, 0, z * 0.5) ** 1.5 + 0.6 * noise3(x * 3.1 + seed, 5, z * 2);
    const k = 0.9;
    x += (noise3(x * k + seed, y * k * 0.6, z * k) - 0.5) * 0.22;
    z += (noise3(x * k + 7 + seed, y * k * 0.6, z * k) - 0.5) * 0.3 + (noise3(x * 0.25, y * 0.12 + seed, 3) - 0.5) * 0.35;
    y += (noise3(x * k, y * k + seed, z * k + 3) - 0.5) * 0.12;
    p.setXYZ(i, x, y, z);
  }
  return box.toNonIndexed();
}
// Painéis: uma laje central com a abertura em cápsula e lajes à volta, com alturas, recuos e inclinações variados.
function wallGeometry() {
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const parts = [];
  const centre = new THREE.Shape();
  const cw = 6.2, ch = 30;
  // Topo da laje central irregular, como pedra partida.
  centre.moveTo(-cw, -5); centre.lineTo(cw, -5); centre.lineTo(cw, ch - 1.2);
  for (let i = 1; i < 12; ++i) { const x = cw - (2 * cw * i) / 12; centre.lineTo(x, ch - 1.5 * rnd() - (i % 3 === 0 ? 1.4 * rnd() : 0)); }
  centre.lineTo(-cw, ch - 2.0); centre.lineTo(-cw, -5);
  centre.holes.push(capsuleShape());
  const g = new THREE.ExtrudeGeometry(centre, { depth: THICK, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2, curveSegments: 40 });
  g.translate(0, 0, -THICK / 2);
  parts.push(g.index ? g.toNonIndexed() : g);
  for (const side of [-1, 1]) {
    let x = cw + 0.1;
    for (let i = 0; i < 16; ++i) {
      const w = 2.4 + rnd() * 2.4;
      const falloff = Math.max(0.25, 1 - i / 18);
      const h = (14 + rnd() * 16) * falloff + 4;
      const box = slab(w, h + 5, THICK * (0.8 + rnd() * 0.6), rnd);
      box.rotateZ((rnd() - 0.5) * 0.035);
      box.rotateY((rnd() - 0.5) * 0.06);
      box.translate(side * (x + w / 2), (h + 5) / 2 - 5, (rnd() - 0.5) * 1.1 + i * 0.12);
      parts.push(box);
      x += w + 0.05 + rnd() * 0.25;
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
uniform vec3 uVeinColor; uniform float uVeinBase; uniform float uIgnite; uniform float uBeat; uniform float uBeatGain;
uniform vec3 uRimColor; uniform float uRim; uniform float uRealTime; uniform vec3 uOrigin; uniform vec4 uCapsule;
varying vec3 vWorld; varying vec3 vNormal;
void main() {
  vec3 n = normalize(vNormal);
  vec3 local = vWorld - uOrigin;
  // Basalto escuro e gasto (nada de espelho): cinzento-acastanhado, com pó de areia em baixo.
  RockSample r = rockSurface(vWorld, n, vec3(0.13, 0.12, 0.108), vWorld.y + 0.3);
  vec3 col = lightAt(vWorld, r.n, r.albedo, 0.1);
  // Brilho baço apenas onde a pedra está mais lisa (sem reflexo do céu).
  vec3 V = normalize(uCameraPos - vWorld);
  float fres = pow(1.0 - max(dot(r.n, V), 0.0), 5.0);
  col += mix(uAmbientGround, uAmbientSky, 0.6) * fres * 0.12 * (1.0 - r.cavity);
  // Veios dourados finos e interrompidos, metidos nas fissuras.
  vec2 uv = abs(n.z) > abs(n.x) ? vWorld.xy : vWorld.zy;
  vec2 q = uv * vec2(0.55, 0.3) + vec2(fbm(uv * 0.25), fbm(uv * 0.25 + 3.0)) * 1.8;
  float e1 = voronoiEdge(q);
  float vein = (1.0 - smoothstep(0.0, 0.012, e1)) * smoothstep(0.6, 0.78, fbm(uv * 0.3 + 2.0)) * smoothstep(0.35, 0.6, vnoise(uv * 3.0));
  float touch = gazeTouch(vWorld) * familyPresent(FAM_MURALHA);
  float gazeLight = respond(FAM_MURALHA, PR_LIGHT) * touch;
  float lit = uVeinBase + 0.12 * uIgnite + uBeatGain * uBeat + 1.0 * gazeLight;
  col += uVeinColor * vein * lit;
  // Luz do portal a sair da pedra: a borda da abertura acende por dentro, irregular e a tremeluzir.
  vec2 p = local.xy; p.y = (p.y - uCapsule.y) / uCapsule.w + uCapsule.y;
  float d = length(p - vec2(0.0, clamp(p.y, uCapsule.y, uCapsule.z))) - uCapsule.x;   // < 0 dentro da abertura
  float flick = 0.75 + 0.25 * vnoise(vec2(atan(p.x, p.y - (uCapsule.y + uCapsule.z) * 0.5) * 6.0, uRealTime * 1.5));
  float broken = 0.55 + 0.45 * fbm(vec2(atan(p.x, p.y - (uCapsule.y + uCapsule.z) * 0.5) * 9.0, abs(local.z) * 2.0));
  float rim = exp(-max(d, 0.0) / 0.09) * broken * flick;
  rim *= 1.0 - 0.5 * r.cavity;
  // Luz rasante da abertura sobre a pedra à volta: mostra o relevo (poros, lascas, fissuras).
  vec2 closest = vec2(0.0, clamp(p.y, uCapsule.y, uCapsule.z));
  vec2 dir2 = closest - p; float dl = length(dir2);
  vec3 L = normalize(vec3(dir2 / max(dl, 1e-3) * (1.0 - step(d, 0.0)), 0.18));
  float rake = max(dot(r.n, L), 0.0) / (1.0 + pow(max(d, 0.0) / 0.9, 2.0));
  col += uRimColor * r.albedo * rake * uRim * 1.6 * flick;
  col += uRimColor * rim * uRim * (1.0 + 0.4 * uBeat * uBeatGain) * (0.5 + 0.5 * smoothstep(0.2, 0.0, d));
  col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Auréola da cápsula: distância ao contorno, aditiva.
const AURA_VERT = /* glsl */ `
varying vec2 vLocal; varying vec3 vWorld;
void main() { vLocal = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const AURA_FRAG = /* glsl */ `
${NOISE}
${FOG}
uniform float uRealTime;
uniform vec3 uColor; uniform float uIntensity; uniform float uWidth; uniform vec4 uCapsule; // raio, y0, y1, esticar
varying vec2 vLocal; varying vec3 vWorld;
void main() {
  vec2 p = vLocal; p.y = (p.y - uCapsule.y) / uCapsule.w + uCapsule.y;
  float d = abs(length(p - vec2(0.0, clamp(p.y, uCapsule.y, uCapsule.z))) - uCapsule.x);
  // Luz baça, partida por poeira em suspensão (nada de contorno limpo).
  float dust = 0.55 + 0.45 * fbm(vLocal * 1.3 + vec2(uRealTime * 0.15, -uRealTime * 0.05));
  float g = (exp(-d / uWidth) * 0.5 + exp(-d / (uWidth * 4.0)) * 0.3) * dust;
  vec3 fogged = applyFog(vec3(1.0), vWorld);
  float keep = clamp(1.0 - 0.6 * length(fogged - vec3(1.0)), 0.3, 1.0);
  // Ao atravessar, a auréola apaga-se para não encher a vista de branco.
  keep *= smoothstep(2.5, 12.0, length(uCameraPos - vWorld));
  gl_FragColor = vec4(uColor * uIntensity * g * keep, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Interior: o céu da fase do outro lado, visto pela abertura; antes de acender só uma fenda vertical.
const INNER_VERT = /* glsl */ `
varying vec2 vLocal; varying vec3 vWorld;
void main() { vLocal = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const INNER_FRAG = /* glsl */ `
${NOISE}
${FAMILY_DEFINES}
${GAZE}
${SKY_FUNCTION}
uniform vec3 uCameraPos; uniform float uSeam; uniform float uRealTime; uniform float uOpen; uniform vec3 uSeamColor; uniform float uShimmer;
uniform vec3 uVeilColor; uniform float uVeil;
varying vec2 vLocal; varying vec3 vWorld;
void main() {
  vec3 dir = normalize(vWorld - uCameraPos);
  // Refração ligeira: o ar treme como sobre areia quente.
  vec2 w = vec2(vnoise(vLocal * 1.3 + vec2(0.0, uRealTime * 0.7)), vnoise(vLocal * 1.3 + vec2(5.0, -uRealTime * 0.6))) - 0.5;
  dir = normalize(dir + vec3(w, 0.0) * 0.018 * uShimmer);
  vec3 beyond = skyColour(dir);
  // Abaixo do horizonte: chão de areia do outro lado (manchas, dunas baixas, grão), a fundir-se na bruma.
  if (dir.y < 0.0) {
    float tg = 1.6 / max(-dir.y, 0.004);
    vec2 gp = uCameraPos.xz + dir.xz * tg;
    float sand = 0.78 + 0.32 * fbm(gp * 0.08) + 0.18 * (fbm(gp * 0.9) - 0.5) + 0.12 * (vnoise(gp * 9.0) - 0.5) * exp(-tg * 0.08);
    float shade = 0.85 + 0.25 * (fbm(gp * 0.03 + 7.0) - 0.5);
    beyond = mix(beyond * sand * shade, beyond, 1.0 - exp(-tg * 0.012));
  }
  // Fenda: abre do centro para fora; à volta da fenda o interior ainda é pedra escura.
  float half_ = mix(0.04, ${(R + 0.05).toFixed(2)}, uOpen);
  float x = abs(vLocal.x);
  float inside = 1.0 - smoothstep(half_ - 0.03, half_, x);
  float edge = exp(-abs(x - half_) * 22.0) * (1.0 - uOpen * 0.7);
  vec3 stone = vec3(0.01, 0.011, 0.014);
  // Nos últimos segundos antes da travessia, o outro lado enche-se da bruma em que se vai entrar.
  beyond = mix(beyond, uVeilColor, uVeil);
  vec3 col = mix(stone, beyond * (0.85 + 0.15 * uSeam), inside) + uSeamColor * edge * uSeam * 1.6;
  // Bordo lascado: a pedra entra pela abertura em dentes irregulares, escura contra a luz e com o fio quente.
  float dc = length(vLocal - vec2(0.0, clamp(vLocal.y, ${(BASE + R).toFixed(2)}, ${(BASE + H - R).toFixed(2)}))) - ${R.toFixed(2)};
  float chip = 0.03 + 0.2 * smoothstep(0.35, 0.8, fbm(vLocal * 1.7 + 4.0)) + 0.05 * vnoise(vLocal * 9.0);
  float rockEdge = smoothstep(-chip - 0.008, -chip + 0.008, dc);
  vec3 backlit = uSeamColor * uSeam * (0.05 + 0.08 * fbm(vLocal * 6.0));
  col = mix(col, backlit, rockEdge * uOpen);
  col += uSeamColor * exp(-abs(dc + chip) * 60.0) * uSeam * 0.5 * uOpen;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class PortalScene {
  constructor({ shared, timeline }) {
    this.timeline = timeline;
    const phase = timeline.byId('portal');
    this.cfg = phase.portal;
    this.next = timeline.phases[phase.index + 1];
    this.prev = phase;
    this.z = -timeline.travelled(this.cfg.crossing);     // o plano do portal
    this.group = new THREE.Group();
    this.group.position.set(0, 0, this.z);
    this.shared = shared;

    const sky = skyUniforms();   // o shader da pedra já não reflete o céu, mas partilha estes nomes
    this.stoneUniforms = { ...shared, ...sky, uVeinColor: { value: new THREE.Color('#E8A858') }, uVeinBase: { value: 0.02 }, uIgnite: { value: 0 }, uBeat: shared.uBeat, uBeatGain: { value: 0 },
      uRimColor: { value: new THREE.Color('#FFD6A0') }, uRim: { value: 0 }, uOrigin: { value: new THREE.Vector3(0, 0, this.z) },
      uCapsule: { value: new THREE.Vector4(R, BASE + R, BASE + H - R, 1) } };
    this.wall = new THREE.Mesh(wallGeometry(), new THREE.ShaderMaterial({ uniforms: this.stoneUniforms, vertexShader: STONE_VERT, fragmentShader: STONE_FRAG }));
    this.group.add(this.wall);

    this.auraUniforms = { ...shared, uColor: { value: new THREE.Color('#FFE2B8') }, uIntensity: { value: 0 }, uWidth: { value: 0.35 },
      uCapsule: { value: new THREE.Vector4(R, BASE + R, BASE + H - R, 1) } };
    const auraMat = new THREE.ShaderMaterial({ uniforms: this.auraUniforms, vertexShader: AURA_VERT, fragmentShader: AURA_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const auraGeo = new THREE.PlaneGeometry(W + 14, H + 14); auraGeo.translate(0, BASE + H / 2, 0);
    this.auras = [THICK / 2 + 0.12, -THICK / 2 - 0.12].map((z) => {
      const m = new THREE.Mesh(auraGeo, auraMat); m.position.z = z; m.renderOrder = 31; this.group.add(m); return m;
    });

    this.innerUniforms = { ...shared, ...skyUniforms(), uSeam: { value: 0 }, uOpen: { value: 0 }, uSeamColor: { value: new THREE.Color('#FFD9A0') }, uShimmer: { value: 1 }, uVeilColor: { value: new THREE.Color() }, uVeil: { value: 0 } };
    this.inner = new THREE.Mesh(new THREE.ShapeGeometry(capsuleShape(-0.02), 40),
      new THREE.ShaderMaterial({ uniforms: this.innerUniforms, vertexShader: INNER_VERT, fragmentShader: INNER_FRAG, side: THREE.DoubleSide }));
    this.group.add(this.inner);

    // Halo em sprite no topo do aro, visível de longe.
    this.halo = makeHalo(shared, { color: '#FFE2B8', intensity: 0, size: 9, falloff: 3.2 });
    this.halo.position.set(0, BASE + H * 0.55, THICK / 2 + 0.3);
    this.group.add(this.halo);
  }
  get centre() { return [0, BASE + H / 2, this.z]; }
  // frame: { t, params, beat (0..1), cameraZ, respond (Float32Array 68) }
  update({ t, params, cameraZ, respond }) {
    const c = this.cfg;
    this.group.visible = t < c.crossing + 25;
    if (!this.group.visible) return;
    const ignite = smooth(c.igniteStart, c.igniteEnd, t);
    const beatGain = t >= c.igniteStart && t < c.crossing ? 0.35 : 0.08;
    const after = t < c.crossing ? 1 : 1 - 0.7 * smooth(c.crossing, c.crossing + 3, t);
    setSkyParams(this.stoneUniforms, params);
    this.stoneUniforms.uIgnite.value = ignite;
    this.stoneUniforms.uBeatGain.value = beatGain;
    // Gaze: widen alarga a auréola, stretch estica a borda acesa (família muralha).
    const widen = respond[8 + 6], stretch = respond[8 + 3];
    const s = 1 + 0.05 * stretch;
    this.stoneUniforms.uRim.value = (0.4 + 1.25 * ignite) * after;
    this.stoneUniforms.uCapsule.value.w = s;
    this.auraUniforms.uIntensity.value = (0.14 + 0.26 * ignite) * after;
    this.auraUniforms.uWidth.value = 0.3 * (1 + 1.5 * widen);
    this.auraUniforms.uCapsule.value.w = s;
    this.halo.material.uniforms.uIntensity.value = (0.04 + 0.08 * ignite) * after;
    // Do lado de cá vê-se a fase seguinte; depois de atravessar, olhando para trás, vê-se a anterior.
    const before = cameraZ > this.z;
    setSkyParams(this.innerUniforms, before ? this.next.params : this.prev.params);
    {
      const veiled = this.timeline.params(c.crossing + 0.01);
      this.innerUniforms.uVeilColor.value.setRGB(...veiled.fogColor);
      this.innerUniforms.uVeil.value = before ? smooth(c.crossing - 6, c.crossing - 0.5, t) : 0;
    }
    this.innerUniforms.uOpen.value = before ? 0.5 + 0.5 * smooth(c.igniteStart, c.igniteStart + 20, t) : 1;   // já entreaberto desde o início
    this.innerUniforms.uSeam.value = 0.8 + 0.4 * ignite;
    // Luz que vem do portal: ilumina o chão e as lajes à frente.
    const L = this.shared.uLocalLight.value;
    L.set(0, BASE + H * 0.45, this.z + (before ? 2.5 : -2.5), (0.4 + 3.2 * ignite) * after * (t < c.crossing + 8 ? 1 : 1 - smooth(c.crossing + 8, c.crossing + 20, t)));
    this.shared.uLocalColor.value.set('#FFD8A8').convertSRGBToLinear();
  }
}
