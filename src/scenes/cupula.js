// Malha de luz na abóbada, centrada na lua (fase.dome no timeline.json). É uma geometria desenhada no céu, só
// em shader, como uma projeção numa cúpula: junto à lua, anéis concêntricos; depois anéis de escamas (arcos)
// em malha; e na orla as escamas abrem-se em linhas radiais finas que descem até ao horizonte.
// Animação: começa por fios radiais ténues, a malha cresce a partir da lua, e passam ondas de luz pelos anéis.
// Monocromático, branco-acinzentado frio. As linhas nunca ficam mais finas do que ~1,5 pixels (não cintilam).
// Fim (dome.break): em vez de se apagar, simplifica-se, sempre simétrica e por igual em todo o céu:
// 1) as escamas abrem-se e a malha passa a uma grelha polar de anéis e raios;
// 2) a grelha perde metade das linhas de cada vez (um anel e um raio sim, outro não; depois de 4 em 4, …);
// 3) o pouco que resta recolhe para a lua, rodando no sentido anti-horário, e apaga-se.
import * as THREE from 'three';
import { direction } from '../timeline.js';
import { TUBE_COMMON, GRADE, GRADE_END } from '../shaderlib.js';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}`;
const FRAG = /* glsl */ `
${TUBE_COMMON}
${GRADE}
uniform vec3 uCentre; uniform vec3 uU; uniform vec3 uV;
uniform float uEdge;      // até onde vai a malha de escamas (rad a partir da lua)
uniform float uReach;     // até onde vão as linhas radiais (rad)
uniform float uLevel;     // brilho geral
uniform float uWave;      // fase das ondas que passam nos anéis
uniform float uOpen;      // 0 escamas → 1 grelha de anéis e raios
uniform float uLevels;    // quantas vezes a grelha já perdeu metade das linhas (0..4)
uniform float uShrink;    // 0 no lugar → 1 recolhida para a lua
uniform float uSpin;      // rotação (rad) em torno da lua, positiva = contrária aos ponteiros do relógio
uniform float uBass; uniform float uRings; uniform float uCells; uniform vec3 uColor;
varying vec3 vDir;
const float PI = 3.14159265;
// Risco de luz: núcleo fino com um pouco de halo; d e w em radianos.
float stroke(float d, float w) { return (1.0 - smoothstep(w * 0.5, w * 1.5, d)) + 0.22 * (1.0 - 0.18 * uLevels) * exp(-d / (w * 3.5)); }
// Quanto fica a linha i na simplificação por metades: as ímpares vão no 1.º passo, as que não são múltiplas
// de 4 no 2.º, e assim por diante.
float keep(float i) {
  float w = 1.0;
  for (int j = 1; j <= 4; ++j) if (mod(i, exp2(float(j))) > 0.5) w *= 1.0 - clamp(uLevels - float(j - 1), 0.0, 1.0);
  return w;
}
void main() {
  if (ghostDiscard(true)) discard;
  vec3 d = normalize(vDir);
  float ct = clamp(dot(d, uCentre), -1.0, 1.0), th0 = acos(ct);
  // Ao recolher, o desenho encolhe para a lua: lê-se o padrão mais para fora do que o sítio real.
  float th = th0 * (1.0 + 3.5 * uShrink * uShrink);
  if (th > uReach + 0.05 || uLevel <= 0.001) discard;
  float phi = atan(dot(d, uV), dot(d, uU)) - uSpin;   // U aponta à direita e V para cima: phi cresce no sentido anti-horário
  float px = max(fwidth(th), 1e-5);                       // tamanho de um pixel em radianos
  // Anéis: mais apertados junto à lua, mais largos para fora.
  const float TMAX = 1.5;
  float rr = uRings * pow(th / TMAX, 0.72);
  float hr = TMAX / (uRings * 0.72) * pow(max(th, 1e-3) / TMAX, 0.28);   // altura de um anel (rad)
  float k = floor(rr), v = fract(rr);
  float wphi = 2.0 * PI * sin(th) / uCells;                // largura de uma escama (rad)
  float lw = max(0.0011, 1.5 * px);
  float half_ = 1.0 - clamp(uLevels, 0.0, 1.0);            // o que é «meia linha» vai logo no 1.º passo
  float grey = 0.3 * exp2(-uLevels);                        // cinzento onde as linhas são mais finas do que o pixel
  // 1) Junto à lua: anéis simples.
  float kr = floor(rr + 0.5);
  float plain = stroke(abs(rr - kr) * hr, lw * 1.4) * keep(kr);
  // 2) Escamas: arco com o topo virado para a lua e as pernas a abrir até ao anel seguinte, que está desfasado
  //    meia escama (malha de peixe), e um segundo arco, mais fino, por dentro. Ao abrir (uOpen), o arco
  //    endireita-se num anel, o desfasamento desaparece e as pernas ficam raios: uma grelha polar.
  float cellF = phi / (2.0 * PI) * uCells + 0.5 * mod(k, 2.0) * (1.0 - uOpen);
  float cu = fract(cellF) - 0.5;
  float bend = 4.0 * (1.0 - uOpen);
  float g = v - bend * cu * cu;
  float slope = sqrt(1.0 / (hr * hr) + (4.0 * bend * bend * cu * cu) / (wphi * wphi));
  float arch = (stroke(abs(g) / slope, lw) + 0.45 * stroke(abs(g - 0.3) / slope, lw * 0.8) * step(0.3, v) * (1.0 - uOpen)) * keep(k);
  float ce = floor(cellF + 0.5);
  float spoke = stroke((0.5 - abs(cu)) * wphi, lw) * uOpen * keep(ce);
  // Onde a escama é mais estreita do que ~3 pixels, passa a um cinzento médio (senão faz moiré).
  float fine = smoothstep(2.0 * px, 5.0 * px, wphi * exp2(uLevels));
  arch = mix(grey, max(arch, spoke), fine);
  float inner = smoothstep(4.0, 6.0, rr);
  float scales = mix(plain, arch, inner);
  // 3) Orla: linhas radiais, na continuação das pernas das escamas (e uma mais fina a meio, que vai primeiro).
  float cellL = phi / (2.0 * PI) * uCells, cl = fract(cellL) - 0.5;
  float lines = stroke((0.5 - abs(cl)) * wphi, lw * 0.9) * keep(floor(cellL + 0.5)) + 0.35 * half_ * stroke(abs(cl) * wphi, lw * 0.7);
  lines = mix(0.22 * exp2(-uLevels), lines, smoothstep(2.0 * px, 5.0 * px, wphi * exp2(uLevels)));
  float m = smoothstep(uEdge - 0.06, uEdge + 0.02, th);
  float fall = exp(-max(th - uEdge, 0.0) * 1.6) * (1.0 - smoothstep(uReach - 0.25, uReach, th));
  float pattern = mix(scales, lines * fall * 0.55, m);
  // Brilho: mais forte perto da lua; ondas a correr para fora nos anéis; os graves fazem-na respirar.
  // Quando já restam poucas linhas, perto da lua deixam de saturar (senão engrossam).
  float core = mix(mix(1.7, 0.8, uLevels / 4.0), 0.38, smoothstep(0.0, max(uEdge, 0.05), th));
  float wave = 0.72 + 0.28 * sin(rr * 0.85 - uWave) + 0.25 * pow(max(sin(rr * 0.21 - uWave * 0.37), 0.0), 8.0);
  float moon = smoothstep(0.02, 0.045, th0);                // deixa o disco da lua livre
  float horizon = smoothstep(-0.02, 0.07, d.y);
  vec3 col = uColor * pattern * core * wave * moon * horizon * uLevel * (0.88 + 0.24 * uBass);
  if (max(col.r, max(col.g, col.b)) < 0.0015) discard;
  gl_FragColor = vec4(col, 1.0);
  ${GRADE_END}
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
    this.uniforms = { uCentre: { value: centre }, uU: { value: U }, uV: { value: V }, uEdge: { value: 0 }, uReach: { value: 0 }, uLevel: { value: 0 }, uWave: { value: 0 }, uOpen: { value: 0 }, uLevels: { value: 0 }, uShrink: { value: 0 }, uSpin: { value: 0 },
      uBass: shared.uBass, uGrade: shared.uGrade, uTube: shared.uTube, uTube2: shared.uTube2, uRings: { value: c.rings ?? 34 }, uCells: { value: c.cells ?? 96 }, uColor: { value: new THREE.Color(c.color ?? '#DCE6F2') } };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.BackSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false;
    this.group.add(this.mesh);
  }
  update({ t }) {
    if (!this.cfg) return;
    const c = this.cfg, u = this.uniforms;
    const [b0, b1] = c.break ?? [c.full + (c.hold ?? 2), c.end - 4];
    // start→full: primeiro os fios radiais, depois a malha a crescer; b0→b1: simplifica-se (abre em grelha,
    // perde linhas por metades, recolhe para a lua); até end: o que resta apaga-se.
    // Fase final: a partir de s0 (dome.spinFrom) a marca roda no sentido anti-horário, recolhe para a lua e apaga-se, tudo junto.
    const s0 = c.spinFrom ?? b0 + (b1 - b0) * 0.35;
    const grow = smooth(c.start, c.full, t), out = 1 - smooth(s0, c.end, t);
    this.mesh.visible = t > c.start && t < c.end;
    if (!this.mesh.visible) return;
    u.uReach.value = 0.25 + 1.5 * smooth(c.start, c.start + (c.full - c.start) * 0.55, t);
    u.uEdge.value = (c.spread ?? 1.0) * Math.pow(smooth(c.start + (c.full - c.start) * 0.2, c.full, t), 1.3);
    const b = smooth(b0, b1, t);
    u.uOpen.value = smooth(0, 0.3, b);
    u.uLevels.value = 4 * smooth(0.22, 0.75, b);
    u.uShrink.value = smooth(s0, b1, t);
    u.uSpin.value = (c.spin ?? 1.6) * Math.pow(smooth(s0, c.end, t), 1.2);
    u.uLevel.value = (c.gain ?? 1) * (0.12 + 0.88 * grow * grow) * smooth(c.start, c.start + 3, t) * out;
    u.uWave.value = t * (c.waveSpeed ?? 2.2);
  }
}
