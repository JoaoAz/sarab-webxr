// Chuva de meteoritos da Quebra (fase.meteors no timeline.json). Só luz: riscos aditivos desenhados na esfera
// do céu (infinitamente longe, como os astros).
// - Riscos longos, finos e quase paralelos, a cair do alto para o horizonte a toda a volta. Não há um ponto
//   comum à vista: o radiante fica quase no zénite e cada risco tem o seu, um pouco desviado.
// - Poucos de cada vez e sem faísca: a escala vem do comprimento e da lentidão, não da quantidade.
// - Três tempos: raros (start→build), alguns por segundo (build→peak), o céu riscado (peak→cut).
// - Cor: cabeça branco-azulada, rasto azul a índigo. Uns poucos bólidos maiores, mais lentos, que atravessam
//   meio céu e dão um clarão azul surdo nas dunas e nas rochas (a luz da fase passa a vir deles).
// - Alguns batem no chão ao longe (impacts): o risco desce até ao ponto, há um clarão no sítio e fica um
//   brilho no chão até ao fim da fase.
// Tudo é gerado uma vez, com semente fixa, e depende só do tempo da faixa: saltar no tempo dá sempre o mesmo.
import * as THREE from 'three';
import { NOISE } from '../shaderlib.js';
import { direction } from '../timeline.js';
import { duneHeight } from '../dunes.js';
import { makeHalo } from '../glow.js';

const VERT = /* glsl */ `
attribute vec4 aA;   // nascimento (s), vida (s), distância inicial ao radiante (rad), comprimento do percurso (rad)
attribute vec4 aB;   // largura (rad), tipo (0 risco, 2 bólido, 3 bólido que bate no chão), semente, fração do percurso que o rasto ocupa
attribute vec3 aR;   // radiante deste risco
attribute vec3 aS;   // direção de afastamento (perpendicular ao radiante)
uniform float uTime; uniform float uCut;
varying vec2 vQ; varying vec4 vInfo;   // vInfo: brilho, —, tipo, semente
varying float vUp;
void main() {
  float age = uTime - aA.x, life = aA.y, kind = aB.y;
  if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float a = age / life;
  float head = aA.z + aA.w * a;
  // O rasto cresce atrás da cabeça até ao seu comprimento e encolhe no fim (o risco apaga-se da cauda para a cabeça).
  float tail = min(head - aA.z, aA.w * aB.w) * (1.0 - smoothstep(0.7, 1.0, a) * (kind > 2.5 ? 0.0 : 0.85));
  float th = head - tail * position.x;
  vec3 c = cos(th) * aR + sin(th) * aS;
  vec3 across = normalize(cross(aR, aS));
  // Afila para a cauda.
  float width = aB.x * (1.0 - 0.6 * position.x);
  vec3 dir = normalize(c + across * width * position.y);
  vUp = dir.y;
  vQ = position.xy;
  float burn = smoothstep(0.0, 0.12, a) * (1.0 - smoothstep(kind > 2.5 ? 0.97 : 0.8, 1.0, a));
  // No corte, os que ainda ardem apagam-se em meio segundo.
  float cut = 1.0 - smoothstep(uCut, uCut + 0.5, uTime);
  vInfo = vec4(burn * cut, 0.0, kind, aB.z);
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}`;
const FRAG = /* glsl */ `
${NOISE}
uniform float uTime; uniform float uGain;
varying vec2 vQ; varying vec4 vInfo; varying float vUp;
void main() {
  float u = vQ.x, v = vQ.y, seed = vInfo.w, kind = vInfo.z;
  float bolide = step(1.5, kind);
  // Perto do horizonte a atmosfera come o risco (os que batem no chão vão até lá abaixo).
  float horizon = kind > 2.5 ? 1.0 : smoothstep(0.0, 0.14, vUp);
  float core = exp(-v * v * 5.0);
  float along = pow(1.0 - u, 0.8);
  float headGlow = exp(-u * mix(40.0, 16.0, bolide));
  // Grão muito leve ao longo do rasto: não cintila.
  float grain = 0.85 + 0.15 * vnoise(vec2(u * 30.0 + seed * 131.0, seed * 17.0));
  vec3 near = mix(vec3(0.50, 0.72, 1.0), vec3(0.45, 0.85, 0.95), bolide), far = mix(vec3(0.14, 0.2, 0.7), vec3(0.08, 0.32, 0.62), bolide);
  vec3 trail = mix(near, far, smoothstep(0.0, 0.8, u)) * along * grain;
  vec3 headCol = vec3(0.86, 0.93, 1.0) * headGlow * mix(1.1, 2.6, bolide);
  vec3 col = (trail * mix(0.9, 1.2, bolide) + headCol) * core * vInfo.x * horizon * uGain * (0.55 + 0.45 * seed);
  if (max(col.r, max(col.g, col.b)) < 0.002) discard;
  gl_FragColor = vec4(col, 1.0);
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
    const c = this.cfg, start = c.start, build = c.build, peak = c.peak, cut = c.cut, span = cut - start;
    let seed = 90210;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const A = [], B = [], R = [], S = [];
    const R0 = new THREE.Vector3(...direction(c.radiant?.[0] ?? 0, c.radiant?.[1] ?? 76));
    const U = new THREE.Vector3().crossVectors(R0, new THREE.Vector3(0, 0, -1)).normalize();
    const V = new THREE.Vector3().crossVectors(U, R0).normalize();
    const spread = Math.tan(THREE.MathUtils.degToRad(c.spread ?? 16));
    const push = (birth, life, r, s, d0, len, width, kind, tailFrac) => {
      A.push(birth, life, d0, len); B.push(width, kind, rnd(), tailFrac); R.push(r.x, r.y, r.z); S.push(s.x, s.y, s.z);
    };
    // Um risco: radiante próprio (o comum, desviado dentro de um cone) e direção de queda ao acaso.
    const fall = () => {
      const jr = Math.sqrt(rnd()) * spread, ja = rnd() * Math.PI * 2;
      const r = R0.clone().addScaledVector(U, jr * Math.cos(ja)).addScaledVector(V, jr * Math.sin(ja)).normalize();
      const phi = rnd() * Math.PI * 2;
      const s = U.clone().multiplyScalar(Math.cos(phi)).addScaledVector(V, Math.sin(phi));
      s.addScaledVector(r, -s.dot(r)).normalize();
      return { r, s };
    };
    // Ritmo (riscos por segundo) ao longo dos três tempos.
    const rate = (t) => t < start || t >= cut ? 0
      : t < build ? 0.4 + 1.2 * (t - start) / (build - start)
      : t < peak ? 3 + 11 * ((t - build) / (peak - build)) ** 1.4
      : (c.peakRate ?? 45) * (0.4 + 0.6 * smooth(peak, cut - 2, t));
    for (let t = start; t < cut;) {
      t += -Math.log(1 - rnd() * 0.999) / Math.max(rate(t), 0.01);
      if (t >= cut) break;
      const { r, s } = fall();
      const len = 0.28 + 0.6 * rnd() ** 1.4, speed = 0.2 + 0.18 * rnd();
      push(t, len / speed, r, s, 0.2 + 0.85 * rnd(), len, 0.0014 + 0.0016 * rnd() ** 2, 0, 0.85 + 0.15 * rnd());
    }
    this.count = A.length / 4;
    // Bólidos: poucos, lentos, atravessam meio céu.
    for (const b of c.bolides ?? [0.3, 0.55, 0.72, 0.86, 0.96]) {
      const at = start + span * b, { r, s } = fall();
      const d0 = 0.25 + 0.3 * rnd(), len = 0.8 + 0.35 * rnd(), life = 2.6 + 1.2 * rnd();
      push(at, life, r, s, d0, len, 0.0045 + 0.002 * rnd(), 2, 0.6);
      const dirAt = (a) => { const th = d0 + len * a; return r.clone().multiplyScalar(Math.cos(th)).addScaledVector(s, Math.sin(th)).normalize(); };
      this.bolides.push({ at, life, dirAt, peak: 0.7, power: 0.55 });
    }
    // Os que batem no chão: [fração do tempo, x (m, lado), distância à frente (m)]. O risco acaba no ponto de impacto.
    const eye = timeline.eyeHeight ?? 1.6;
    this.end = phase.end;
    for (const [frac, x, ahead] of c.impacts ?? [[0.5, -150, 330], [0.78, 210, 420], [0.93, -60, 520]]) {
      const life = 2.2, hit = start + span * frac, at = hit - life;
      const cam = new THREE.Vector3(0, eye, -timeline.travelled(hit));
      const z = cam.z - ahead, ground = new THREE.Vector3(x, duneHeight(x, z), z);
      const e = ground.clone().sub(cam).normalize();
      // Vem de cima e de lado: o radiante deste fica 50° acima do ponto, inclinado para o lado de onde cai.
      const lean = (x < 0 ? 1 : -1) * 0.35;
      const up = new THREE.Vector3(Math.sin(lean), Math.cos(lean), 0);
      const r = e.clone().multiplyScalar(Math.cos(0.9)).addScaledVector(up.addScaledVector(e, -up.dot(e)).normalize(), Math.sin(0.9)).normalize();
      const s = e.clone().addScaledVector(r, -e.dot(r)).normalize();
      const total = Math.acos(THREE.MathUtils.clamp(r.dot(e), -1, 1)), d0 = 0.12;
      push(at, life, r, s, d0, total - d0, 0.005, 3, 0.5);
      const halo = makeHalo(shared, { color: '#5FA8FF', intensity: 0, size: 30, falloff: 3.4 });
      halo.position.copy(ground).add(new THREE.Vector3(0, 3, 0)); halo.visible = false;
      this.group.add(halo);
      const dirAt = (a) => { const th = d0 + (total - d0) * a; return r.clone().multiplyScalar(Math.cos(th)).addScaledVector(s, Math.sin(th)).normalize(); };
      this.bolides.push({ at, life, dirAt, peak: 2, power: 0.3 });   // sem rebentamento no ar: o clarão é o do chão
      this.impacts.push({ at: hit, dir: e.clone().setY(0).normalize(), halo, distance: ahead });
    }
    const g = new THREE.InstancedBufferGeometry();
    // Tira ao longo do rasto (x: 0 cabeça → 1 fim), subdividida para seguir a curva.
    const pos = [], idx = [], SEG = 8;
    for (let i = 0; i <= SEG; ++i) pos.push(i / SEG, -1, 0, i / SEG, 1, 0);
    for (let i = 0; i < SEG; ++i) { const k = 2 * i; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    g.setAttribute('aR', new THREE.InstancedBufferAttribute(new Float32Array(R), 3));
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(S), 3));
    g.instanceCount = A.length / 4;
    this.uniforms = { uTime: shared.uTime, uCut: { value: cut }, uGain: { value: c.gain ?? 1 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
    this.group.add(this.mesh);
    this.flashColor = new THREE.Color(); this.tmp = new THREE.Vector3();
  }
  // Clarão dos bólidos e dos impactos ao tempo t: { energia, direção }.
  flash(t) {
    let energy = 0; const dir = this.tmp.set(0, 0, 0);
    for (const b of this.bolides) {
      const a = (t - b.at) / b.life;
      if (a < 0 || a > 1) continue;
      // Sobe e desce devagar (segundos, não décimas): um clarão surdo, nunca um relâmpago.
      const e = b.power * (0.5 * Math.sin(Math.PI * a) + 0.5 * Math.exp(-(((a - b.peak) / 0.2) ** 2)));
      if (e > 0.001) { energy += e; dir.addScaledVector(b.dirAt(a), e); }
    }
    for (const im of this.impacts) {
      const dt = t - im.at;
      if (dt < -0.2 || dt > 8) continue;
      const e = 1.1 * smooth(-0.2, 0.15, dt) * Math.exp(-Math.max(dt, 0) / 1.3);
      energy += e; dir.addScaledVector(im.dir, e).y += 0.3 * e;
    }
    return { energy, dir: energy > 0 ? dir.normalize() : null };
  }
  update({ t }) {
    if (!this.cfg) return;
    const c = this.cfg;
    this.mesh.visible = t > c.start - 0.5 && t < c.cut + 5;
    for (const im of this.impacts) {
      const dt = t - im.at, u = im.halo.material.uniforms;
      // Clarão largo no sítio, que cai para um brilho no chão e fica até ao fim da fase.
      const stay = 1 - smooth(this.end - 3, this.end + 8, t);
      const v = dt < 0 ? 0 : (0.16 + 1.5 * Math.exp(-dt / 0.8)) * smooth(0, 0.12, dt) * stay * (c.glow ?? 1);
      im.halo.visible = v > 0.002;
      u.uIntensity.value = v; u.uSize.value = im.distance * (0.07 + 0.2 * Math.exp(-Math.max(dt, 0) / 1.0));
    }
    // Clarão nas dunas e nas rochas: a luz da fase passa a vir do bólido ou do impacto, em azul.
    const f = this.flash(t);
    if (f.energy > 0.002) {
      const s = this.shared, k = (c.flash ?? 1) * f.energy;
      const base = Math.max(s.uLightColor.value.r, s.uLightColor.value.g, s.uLightColor.value.b) + 0.02;
      this.flashColor.setRGB(0.22, 0.55, 1.0).multiplyScalar(0.8 * k);
      s.uLightDir.value.lerp(f.dir, Math.min(1, (0.8 * k) / (0.8 * k + base))).normalize();
      s.uLightColor.value.add(this.flashColor);
      s.uAmbientSky.value.add(this.flashColor.multiplyScalar(0.1));
    }
  }
}
