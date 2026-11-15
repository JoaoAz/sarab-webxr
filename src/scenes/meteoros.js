// Chuva de meteoritos da Quebra (fase.meteors no timeline.json). Só luz: riscos aditivos desenhados na esfera
// do céu (infinitamente longe, como os astros), todos a sair de um radiante perto da lua, em leque.
// - Três tempos: raros (start→build), dezenas por segundo (build→peak), centenas (peak→cut), e corte súbito.
// - Cor: cabeça branco-azulada, rasto de ciano a índigo, com grão e cintilação; bólidos maiores verde-azulados.
// - Os bólidos dão um clarão azul curto nas dunas e nas rochas: a luz da fase passa a vir do bólido enquanto
//   ele arde, por isso o relevo iluminado muda com ele (não há sombras projetadas).
// - Alguns riscos deixam um rasto de fumo ténue que fica uns segundos; dois bólidos caem atrás do horizonte e
//   deixam um brilho surdo que permanece.
// Tudo é gerado uma vez, com semente fixa, e depende só do tempo da faixa: saltar no tempo dá sempre o mesmo.
import * as THREE from 'three';
import { NOISE } from '../shaderlib.js';
import { direction } from '../timeline.js';

const VERT = /* glsl */ `
attribute vec4 aA;   // nascimento (s), vida (s), ângulo em torno do radiante, distância inicial ao radiante (rad)
attribute vec4 aB;   // comprimento do percurso (rad), largura (rad), tipo (0 risco, 1 com fumo, 2 bólido, 3 bólido que cai), semente
uniform float uTime; uniform vec3 uRadiant; uniform vec3 uAxisU; uniform vec3 uAxisV; uniform float uCut;
varying vec2 vQ; varying vec4 vInfo;   // vInfo: brilho, fumo (0/1), tipo, semente
varying float vUp;
void main() {
  float age = uTime - aA.x, life = aA.y, kind = aB.z;
  float smoke = kind > 0.5 ? (kind > 1.5 ? 7.0 : 3.5) : 0.0;          // segundos de rasto de fumo
  if (age < 0.0 || age > life + smoke) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float a = min(age / life, 1.0);
  bool after = age > life;
  // Percurso: círculo máximo que passa no radiante, a afastar-se dele.
  vec3 side0 = cos(aA.z) * uAxisU + sin(aA.z) * uAxisV;                // direção de afastamento, no plano tangente
  float head = aA.w + aB.x * (a * (2.0 - a) * 0.35 + a * 0.65);         // abranda um pouco ao arder
  float tail = after ? aB.x : min(head - aA.w, aB.x * (kind > 1.5 ? 0.55 : 0.4)) * (1.0 - smoothstep(0.75, 1.0, a) * 0.6);
  float th = (after ? aA.w + aB.x : head) - tail * position.x;
  vec3 c = cos(th) * uRadiant + sin(th) * side0;
  vec3 across = normalize(cross(uRadiant, side0));
  float width = aB.y * (after ? 2.2 + 2.5 * (age - life) / smoke : 1.0);
  vec3 dir = normalize(c + across * width * position.y);
  vUp = dir.y;
  vQ = vec2(position.x, position.y);
  float fadeIn = smoothstep(0.0, 0.08, a);
  float burn = fadeIn * (1.0 - smoothstep(0.82, 1.0, a));
  // Corte súbito: no instante do corte os riscos que ainda ardem apagam-se em 0,2 s; o fumo fica.
  float cut = 1.0 - smoothstep(uCut, uCut + 0.2, uTime);
  float k = after ? (age - life) / smoke : 0.0;
  vInfo = vec4(after ? (1.0 - k) * (1.0 - k) : burn * cut, after ? 1.0 : 0.0, kind, aB.w);
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}`;
const FRAG = /* glsl */ `
${NOISE}
uniform float uTime; uniform float uGain;
varying vec2 vQ; varying vec4 vInfo; varying float vUp;
void main() {
  float u = vQ.x, v = vQ.y, seed = vInfo.w, kind = vInfo.z;
  float horizon = smoothstep(-0.01, 0.06, vUp);
  vec3 col;
  if (vInfo.y > 0.5) {
    // Fumo: fio largo, partido, que se desfaz.
    float n = fbm(vec2(u * 9.0 + seed * 50.0, v * 0.8 + seed * 9.0 + uTime * 0.12));
    float a = exp(-v * v * 3.5) * smoothstep(0.28, 0.72, n) * vInfo.x * (0.4 + 0.6 * u);
    col = mix(vec3(0.10, 0.22, 0.42) * 0.5, vec3(0.08, 0.30, 0.30) * 0.3, step(1.5, kind)) * a;
  } else {
    float bolide = step(1.5, kind);
    float core = exp(-v * v * mix(7.0, 14.0, bolide));
    float glowWide = bolide * exp(-abs(v) * 3.0) * 0.25;
    float along = pow(1.0 - u, 1.6);
    float headGlow = exp(-u * mix(26.0, 12.0, bolide));
    // Grão e cintilação: o rasto arde aos bocados.
    float grain = 0.55 + 0.45 * hash12(vec2(floor(u * 46.0 + seed * 131.0), floor(uTime * 24.0) + seed * 17.0));
    float flick = 0.8 + 0.2 * sin(uTime * (40.0 + 30.0 * seed) + seed * 60.0);
    vec3 cyan = mix(vec3(0.25, 0.75, 1.0), vec3(0.2, 1.0, 0.72), bolide), indigo = mix(vec3(0.16, 0.14, 0.75), vec3(0.05, 0.4, 0.6), bolide);
    vec3 trail = mix(cyan, indigo, smoothstep(0.0, 0.7, u)) * along * grain;
    vec3 headCol = mix(vec3(0.82, 0.92, 1.0), vec3(0.8, 1.0, 0.92), bolide) * headGlow * mix(2.2, 5.0, bolide);
    col = (trail * (core + glowWide) + headCol * (core + glowWide * 2.0)) * vInfo.x * flick * mix(0.9, 2.2, bolide);
  }
  col *= horizon * uGain;
  if (max(col.r, max(col.g, col.b)) < 0.002) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Brilho surdo no horizonte depois de uma queda.
const GLOW_VERT = /* glsl */ `
uniform vec3 uDir; uniform vec2 uSize;
varying vec2 vQ;
void main() {
  vec3 right = normalize(cross(uDir, vec3(0.0, 1.0, 0.0))), up = vec3(0.0, 1.0, 0.0);
  vec3 dir = normalize(uDir + right * position.x * uSize.x + up * (position.y * uSize.y + uSize.y * 0.35));
  vQ = position.xy;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}`;
const GLOW_FRAG = /* glsl */ `
${NOISE}
uniform vec3 uColor; uniform float uIntensity; uniform float uTime; uniform float uSeed;
varying vec2 vQ;
void main() {
  float r = length(vQ * vec2(1.0, 1.25));
  if (r > 1.0) discard;
  float a = exp(-r * r * 4.5) * (1.0 - smoothstep(0.75, 1.0, r));
  a *= 0.75 + 0.25 * vnoise(vec2(vQ.x * 3.0 + uSeed, uTime * 0.4));
  gl_FragColor = vec4(uColor * uIntensity * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class MeteorShower {
  constructor({ shared, timeline }) {
    this.shared = shared;
    this.group = new THREE.Group();
    const phase = timeline.phases.find((p) => p.meteors);
    this.cfg = phase?.meteors || null;
    this.bolides = []; this.impacts = [];
    if (!this.cfg) return;
    const c = this.cfg, start = c.start, build = c.build, peak = c.peak, cut = c.cut;
    let seed = 90210;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const A = [], B = [];
    // Ritmo (meteoritos por segundo) ao longo dos três tempos.
    const rate = (t) => t < start || t >= cut ? 0
      : t < build ? 0.5 + 1.6 * (t - start) / (build - start)
      : t < peak ? 10 + 32 * ((t - build) / (peak - build)) ** 1.5
      : (c.peakRate ?? 300) * (0.38 + 0.62 * smooth(peak, cut - 1.5, t));
    for (let t = start; t < cut;) {
      t += -Math.log(1 - rnd() * 0.999) / Math.max(rate(t), 0.01);
      if (t >= cut) break;
      const bright = rnd();
      const life = 0.3 + 0.7 * rnd();
      A.push(t, life, rnd() * Math.PI * 2, 0.05 + 0.75 * rnd() ** 1.3);
      B.push(0.18 + 0.6 * rnd(), 0.0016 + 0.0028 * bright * bright, bright > 0.82 ? 1 : 0, rnd());
    }
    this.count = A.length / 4;
    // Bólidos: poucos, grandes, verde-azulados. Dois caem atrás do horizonte (impact: true).
    const radiant = new THREE.Vector3(...direction(c.radiant?.[0] ?? 5, c.radiant?.[1] ?? 28));
    const axisU = new THREE.Vector3().crossVectors(radiant, new THREE.Vector3(0, 1, 0)).normalize();   // horizontal, para a direita
    const axisV = new THREE.Vector3().crossVectors(axisU, radiant).normalize();                       // «para cima» no plano tangente
    const span = cut - start;
    const list = c.bolides ?? [0.18, 0.36, 0.47, 0.56, { at: 0.63, impact: -0.38 }, 0.7, 0.76, 0.82, { at: 0.86, impact: 0.3 }, 0.91, 0.955, 0.985];
    for (const b of list) {
      const at = start + span * (typeof b === 'number' ? b : b.at), impact = typeof b === 'object' ? b.impact : null;
      const life = impact !== null ? 2.4 : 1.3 + 0.9 * rnd();
      // Queda: ângulo para baixo (−π/2 em torno do radiante = para o horizonte), desviado para um dos lados.
      const phi = impact !== null ? -Math.PI / 2 + impact : (rnd() < 0.5 ? 0.2 + rnd() * 1.2 : Math.PI - 0.2 - rnd() * 1.2) * (rnd() < 0.75 ? 1 : -1);
      const d0 = impact !== null ? 0.08 : 0.1 + 0.3 * rnd(), len = impact !== null ? 0.62 : 0.5 + 0.5 * rnd();
      A.push(at, life, phi, d0); B.push(len, 0.011 + 0.006 * rnd(), impact !== null ? 3 : 2, rnd());
      const side = axisU.clone().multiplyScalar(Math.cos(phi)).addScaledVector(axisV, Math.sin(phi));
      const dirAt = (a) => { const th = d0 + len * (a * (2 - a) * 0.35 + a * 0.65); return radiant.clone().multiplyScalar(Math.cos(th)).addScaledVector(side, Math.sin(th)).normalize(); };
      const bol = { at, life, dirAt, impact: impact !== null, green: 1 };
      this.bolides.push(bol);
      if (bol.impact) this.impacts.push({ at: at + life * 0.86, dir: dirAt(1).setY(0).normalize(), seed: rnd() * 10 });
    }
    const g = new THREE.InstancedBufferGeometry();
    // Tira ao longo do rasto (x: 0 cabeça → 1 fim), com alguma subdivisão para seguir a curva.
    const pos = [], idx = [], SEG = 6;
    for (let i = 0; i <= SEG; ++i) pos.push(i / SEG, -1, 0, i / SEG, 1, 0);
    for (let i = 0; i < SEG; ++i) { const k = 2 * i; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    g.instanceCount = A.length / 4;
    this.uniforms = { uTime: shared.uTime, uRadiant: { value: radiant }, uAxisU: { value: axisU }, uAxisV: { value: axisV }, uCut: { value: cut }, uGain: { value: c.gain ?? 1 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
    this.group.add(this.mesh);
    this.glows = this.impacts.map((im) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { uDir: { value: im.dir }, uSize: { value: new THREE.Vector2(0.34, 0.13) }, uColor: { value: new THREE.Color(0.12, 0.42, 0.75) }, uIntensity: { value: 0 }, uTime: shared.uTime, uSeed: { value: im.seed } },
        vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.frustumCulled = false; m.renderOrder = 3; m.visible = false;
      this.group.add(m);
      return m;
    });
    this.end = phase.end; this.flashColor = new THREE.Color(); this.tmp = new THREE.Vector3();
    this.rate = rate;
  }
  // Clarão dos bólidos e das quedas ao tempo t: { energia, direção }.
  flash(t) {
    let energy = 0; const dir = this.tmp.set(0, 0, 0);
    for (const b of this.bolides) {
      const a = (t - b.at) / b.life;
      if (a < 0 || a > 1.25) continue;
      // Arde, e perto do fim rebenta (clarão de ~0,3 s com subida suave: nada de estroboscópio).
      const e = a <= 1 ? 0.3 * Math.sin(Math.PI * a) + (b.impact ? 0.25 : 1.0) * Math.exp(-(((a - 0.8) / 0.11) ** 2)) : 0;
      if (e > 0.001) { energy += e; dir.addScaledVector(b.dirAt(Math.min(a, 1)), e); }
    }
    for (const im of this.impacts) {
      const dt = t - im.at;
      if (dt < -0.3 || dt > 6) continue;
      const e = 1.5 * smooth(-0.3, 0.1, dt) * Math.exp(-Math.max(dt, 0) / 0.9);
      energy += e; dir.addScaledVector(im.dir, e).y += 0.25 * e;
    }
    return { energy, dir: energy > 0 ? dir.normalize() : null };
  }
  update({ t }) {
    if (!this.cfg) return;
    const c = this.cfg;
    const on = t > c.start - 0.5 && t < c.cut + 8;
    this.mesh.visible = on;
    for (const [i, im] of this.impacts.entries()) {
      const dt = t - im.at, m = this.glows[i];
      // Sobe com a queda, cai para um brilho surdo e fica até ao fim da fase, onde se apaga devagar.
      const v = dt < 0 ? 0 : (0.35 + 1.1 * Math.exp(-dt / 1.6)) * smooth(0, 0.25, dt) * (1 - smooth(this.end - 2, this.end + 10, t));
      m.visible = v > 0.002; m.material.uniforms.uIntensity.value = v * (c.glow ?? 1);
    }
    // Clarão nas dunas e nas rochas: a luz da fase passa a vir do bólido, em azul.
    const f = this.flash(t);
    if (f.energy > 0.002) {
      const s = this.shared, k = (c.flash ?? 1) * f.energy;
      const base = Math.max(s.uLightColor.value.r, s.uLightColor.value.g, s.uLightColor.value.b) + 0.02;
      this.flashColor.setRGB(0.22, 0.62, 1.0).multiplyScalar(0.9 * k);
      s.uLightDir.value.lerp(f.dir, Math.min(1, (0.9 * k) / (0.9 * k + base))).normalize();
      s.uLightColor.value.add(this.flashColor);
      s.uAmbientSky.value.add(this.flashColor.multiplyScalar(0.12));
    }
  }
}
