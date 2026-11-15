// Malha de luz na abóbada, centrada na lua (fase.dome no timeline.json). É uma geometria desenhada no céu, só
// em shader, como uma projeção numa cúpula: junto à lua, anéis concêntricos; depois anéis de escamas (arcos)
// em malha; e na orla as escamas abrem-se em linhas radiais finas que descem até ao horizonte.
// Animação: começa por fios radiais ténues, a malha cresce a partir da lua, e passam ondas de luz pelos anéis.
// Monocromático, branco-acinzentado frio. As linhas nunca ficam mais finas do que ~1,5 pixels (não cintilam).
// Fim: em vez de se apagar, desconstrói-se (dome.break): as escamas soltam-se uma a uma, de fora para dentro,
// escorregam para fora do seu lugar e partem-se em pedaços; os anéis partem-se em arcos que rodam e caem; as
// linhas radiais quebram-se em traços que se vão apagando.
import * as THREE from 'three';
import { direction } from '../timeline.js';
import { NOISE } from '../shaderlib.js';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}`;
const FRAG = /* glsl */ `
${NOISE}
uniform vec3 uCentre; uniform vec3 uU; uniform vec3 uV;
uniform float uEdge;      // até onde vai a malha de escamas (rad a partir da lua)
uniform float uReach;     // até onde vão as linhas radiais (rad)
uniform float uLevel;     // brilho geral
uniform float uWave;      // fase das ondas que passam nos anéis
uniform float uBreak;     // 0 inteira → 1 desfeita
uniform float uBass; uniform float uRings; uniform float uCells; uniform vec3 uColor;
varying vec3 vDir;
const float PI = 3.14159265;
// Risco de luz: núcleo fino com um pouco de halo; d e w em radianos.
float stroke(float d, float w) { return (1.0 - smoothstep(w * 0.5, w * 1.5, d)) + 0.22 * exp(-d / (w * 3.5)); }
void main() {
  vec3 d = normalize(vDir);
  float ct = clamp(dot(d, uCentre), -1.0, 1.0), th = acos(ct);
  if (th > uReach + 0.05 || uLevel <= 0.001) discard;
  float phi = atan(dot(d, uV), dot(d, uU));
  float px = max(fwidth(th), 1e-5);                       // tamanho de um pixel em radianos
  // Anéis: mais apertados junto à lua, mais largos para fora.
  const float TMAX = 1.5;
  float rr = uRings * pow(th / TMAX, 0.72);
  float hr = TMAX / (uRings * 0.72) * pow(max(th, 1e-3) / TMAX, 0.28);   // altura de um anel (rad)
  float k = floor(rr), v = fract(rr);
  float wphi = 2.0 * PI * sin(th) / uCells;                // largura de uma escama (rad)
  float lw = max(0.0011, 1.5 * px);
  // 1) Junto à lua: anéis simples.
  // Desconstrução: cada peça tem a sua hora de se soltar (ao acaso, mas de fora para dentro) e s vai de 0
  // (no lugar) a 1 (desfeita).
  float order = 1.0 - clamp(rr / (uRings * 0.75), 0.0, 1.0);
  #define RELEASE(h) (0.06 + 0.62 * (h) + 0.3 * order)
  float ringSeg = floor((phi / (2.0 * PI) + 0.5) * (6.0 + k * 1.5));
  float sr = clamp((uBreak - RELEASE(hash12(vec2(k, ringSeg)))) / 0.16, 0.0, 1.0);
  // O arco do anel roda um pouco e desce para fora ao soltar-se.
  float plain = stroke(abs(v - 0.5 - 0.9 * sr * sr) * hr, lw * 1.4) * (1.0 - sr) * (1.0 - sr);
  // 2) Escamas: arco com o topo virado para a lua e as pernas a abrir até ao anel seguinte, que está desfasado
  //    meia escama (malha de peixe). Um segundo arco, mais fino, por dentro.
  float cellF = phi / (2.0 * PI) * uCells + 0.5 * mod(k, 2.0);
  float cu = fract(cellF) - 0.5, ci = floor(cellF);
  float hc = hash12(vec2(k * 1.7 + 3.1, ci));
  float sc = clamp((uBreak - RELEASE(hc)) / 0.2, 0.0, 1.0);
  // A escama escorrega para fora do seu lugar (e sai pela borda da célula), inclina-se e parte-se em pedaços.
  float tilt = (hash12(vec2(ci, k)) - 0.5) * 1.6 * sc;
  float g = v - 1.15 * sc * sc - 4.0 * cu * cu - tilt * cu;
  float slope = sqrt(1.0 / (hr * hr) + (64.0 * cu * cu) / (wphi * wphi));
  float arch = stroke(abs(g) / slope, lw) + 0.45 * stroke(abs(g - 0.3) / slope, lw * 0.8) * step(0.3, v) * (1.0 - sc);
  float shards = step(sc * 1.1, vnoise(vec2(cu * 9.0 + hc * 40.0, k * 3.0 + v * 2.0)));
  arch *= mix(1.0, shards, smoothstep(0.0, 0.25, sc)) * (1.0 - sc * sc);
  // Onde a escama é mais estreita do que ~3 pixels, passa a um cinzento médio (senão faz moiré).
  float fine = smoothstep(2.0 * px, 5.0 * px, wphi);
  // Onde as escamas já são só um cinzento (mais finas do que o pixel), esse cinzento apaga-se de forma contínua,
  // em manchas suaves, para não abrir buracos quadrados.
  float greyGone = smoothstep(0.0, 0.35, uBreak * 1.5 - 0.45 * order - 0.35 * vnoise(vec2(phi * 3.0, th * 6.0)));
  arch = mix(0.3 * (1.0 - greyGone), arch, fine);
  float inner = smoothstep(4.0, 6.0, rr);
  float scales = mix(plain, arch, inner);
  // 3) Orla: linhas radiais, na continuação das pernas das escamas.
  float cl = fract(phi / (2.0 * PI) * uCells) - 0.5;
  float lines = stroke((0.5 - abs(cl)) * wphi, lw * 0.9) + 0.35 * stroke(abs(cl) * wphi, lw * 0.7);
  lines = mix(0.22, lines, smoothstep(2.0 * px, 5.0 * px, wphi));
  // As linhas partem-se em traços que se apagam um a um, as de fora primeiro.
  float lineId = floor(phi / (2.0 * PI) * uCells + 0.5), dash = floor(th * 22.0);
  float sl = clamp((uBreak - (0.02 + 0.55 * hash12(vec2(lineId, dash)) + 0.25 * (1.0 - smoothstep(0.3, 1.6, th)))) / 0.12, 0.0, 1.0);
  lines *= (1.0 - sl) * (0.7 + 0.3 * step(0.18 * smoothstep(0.0, 0.3, uBreak), fract(th * 22.0)));
  float m = smoothstep(uEdge - 0.06, uEdge + 0.02, th);
  float fall = exp(-max(th - uEdge, 0.0) * 1.6) * (1.0 - smoothstep(uReach - 0.25, uReach, th));
  float pattern = mix(scales, lines * fall * 0.55, m);
  // Brilho: mais forte perto da lua; ondas a correr para fora nos anéis; os graves fazem-na respirar.
  float core = mix(1.7, 0.38, smoothstep(0.0, max(uEdge, 0.05), th));
  float wave = 0.72 + 0.28 * sin(rr * 0.85 - uWave) + 0.25 * pow(max(sin(rr * 0.21 - uWave * 0.37), 0.0), 8.0);
  float moon = smoothstep(0.02, 0.045, th);                // deixa o disco da lua livre
  float horizon = smoothstep(-0.02, 0.07, d.y);
  vec3 col = uColor * pattern * core * wave * moon * horizon * uLevel * (0.88 + 0.24 * uBass);
  if (max(col.r, max(col.g, col.b)) < 0.0015) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Dome {
  constructor({ shared, timeline }) {
    this.group = new THREE.Group();
    const phase = timeline.phases.find((p) => p.dome);
    this.cfg = phase?.dome || null;
    if (!this.cfg) return;
    const c = this.cfg, a = phase.astro || {};
    const centre = new THREE.Vector3(...direction(c.centre?.[0] ?? a.azimuth ?? 0, c.centre?.[1] ?? a.elevation ?? 20));
    const U = new THREE.Vector3().crossVectors(centre, new THREE.Vector3(0, 1, 0)).normalize();
    const V = new THREE.Vector3().crossVectors(U, centre).normalize();
    this.uniforms = { uCentre: { value: centre }, uU: { value: U }, uV: { value: V }, uEdge: { value: 0 }, uReach: { value: 0 }, uLevel: { value: 0 }, uWave: { value: 0 }, uBreak: { value: 0 },
      uBass: shared.uBass, uRings: { value: c.rings ?? 34 }, uCells: { value: c.cells ?? 96 }, uColor: { value: new THREE.Color(c.color ?? '#DCE6F2') } };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.BackSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false;
    this.group.add(this.mesh);
  }
  update({ t }) {
    if (!this.cfg) return;
    const c = this.cfg, u = this.uniforms;
    const [b0, b1] = c.break ?? [c.full + (c.hold ?? 2), c.end - 4];
    // start→full: primeiro os fios radiais, depois a malha a crescer; b0→b1: desconstrói-se; até end: o que
    // resta (poucos pedaços) apaga-se.
    const grow = smooth(c.start, c.full, t), out = 1 - smooth(b1 - 2, c.end, t);
    this.mesh.visible = t > c.start && t < c.end;
    if (!this.mesh.visible) return;
    u.uReach.value = 0.25 + 1.5 * smooth(c.start, c.start + (c.full - c.start) * 0.55, t);
    u.uEdge.value = (c.spread ?? 1.0) * Math.pow(smooth(c.start + (c.full - c.start) * 0.2, c.full, t), 1.3);
    u.uBreak.value = smooth(b0, b1, t) ** 0.8;
    u.uLevel.value = (c.gain ?? 1) * (0.12 + 0.88 * grow * grow) * smooth(c.start, c.start + 3, t) * out;
    u.uWave.value = t * (c.waveSpeed ?? 2.2);
  }
}
