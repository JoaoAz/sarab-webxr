// O olhar na Sarāb. Port do src/gaze.js do prysmatic-journey (ResponseProfile, PointTrail, Gaze), que por sua
// vez é o port de interaction/response_profile.cpp e point_trail.cpp do Prismatic. Mudanças:
// - famílias, tetos (CEILINGS) e rotações (ROTATION) passam às da Sarāb (tabela «Famílias da Sarāb» do plano);
// - familyPresent segue as fases do timeline.json;
// - em VR o olhar é a direção da cabeça e fica ativo por velocidade angular: acima de ~8°/s começa a mexer,
//   abaixo de ~3°/s durante 0,5 s conta como parado; depois de parar continua ativo 1,5 s, como no desktop;
// - espaço do mundo three.js, em metros, com −z em frente (o original usava cm e +z).
// Lógica pura: não depende do three.js.
export const CONE_COS = 0.985;           // ~10° de meia abertura
const EPISODE_DEGREES = 30;              // um olhar que se afasta mais do que isto começa um episódio novo
export const ACTIVE_SECONDS = 1.5;       // o olhar conta como «a apontar» até 1,5 s depois de parar
export const VR_MOVE_DEG_S = 8, VR_STILL_DEG_S = 3, VR_STILL_SECONDS = 0.5;
export const SUBTLE = 0.45;              // degrau subtil (hand_response.subtle_scale)

// ---- ResponseProfile ----
export const FAMILIES = ['monolitos', 'muralha', 'areia', 'bruma', 'ondas', 'brasas', 'portoes', 'astros'];
export const PROPERTIES = ['light', 'levitate', 'grow', 'stretch', 'rotate', 'part', 'widen'];
export const P = Object.fromEntries(PROPERTIES.map((n, i) => [n, i]));
export const F = Object.fromEntries(FAMILIES.map((n, i) => [n, i]));
// Tetos por família, em fração do efeito máximo que cada shader define (0..1). Gestos de matéria subtis.
const CEILINGS = [
  //light levitate grow stretch rotate part widen
  [1, 0.8, 0, 0, 0, 0.7, 0],        // monólitos: fendas acendem; areia sobe na base; a poeira afasta-se
  [1, 0, 0, 0.5, 0, 0, 0.8],        // muralha e portal: veios dourados; o aro estica; o halo alarga
  [1, 0.8, 0, 0, 0, 0.6, 0],        // areia do chão: brilho dos grãos; rajadas; sulcos que se abrem
  [1, 0, 0, 0, 0, 0.9, 0.6],        // bruma e poeira: luz difusa; abre-se na direção do olhar; alarga
  [1, 0.6, 0, 0.6, 0, 0, 0],        // ondas de pedra: estratos acendem; grãos soltam-se; sombra estica
  [1, 0, 0.6, 0, 0.8, 0, 0],        // brasas: avivam; redemoinho de faíscas; o anel incha
  [1, 0, 0, 0, 0, 0.7, 0.6],        // portões: arestas vermelhas; o seguinte acende antes; alarga
  [1, 0, 0.5, 0, 0, 0, 0],          // astros: mais intensos; halo cresce; sem movimento
].map((r) => r.map(Math.fround));
const ROTATION = [
  [P.levitate, P.part],
  [P.widen, P.stretch],
  [P.levitate, P.part],
  [P.part, P.widen],
  [P.stretch, P.levitate],
  [P.rotate, P.grow],
  [P.widen, P.part],
  [P.grow],
];
// Em que fases (ids do timeline.json) cada família existe.
const FAMILY_PHASES = [
  ['monolitos', 'amanhecer'],
  ['limiar', 'portal'],
  null, null,                       // areia e bruma: todas
  ['ondas'],
  ['fogo'],
  ['arcos'],
  null,                             // astros: todas
];
function mix(x) {
  x = (x ^ (x >>> 16)) >>> 0; x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0; x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
const KNOB_SECONDS = 0.35;

export class ResponseProfile {
  constructor(seed = 20261112, variety = true, phaseAt = () => null) {
    this.seed = seed; this.variety = variety; this.phaseAt = phaseAt;
    this.weight = Array.from({ length: FAMILIES.length }, () => new Float32Array(PROPERTIES.length));
    this.dominant = new Array(FAMILIES.length).fill(0);
    this.current = new Float32Array(68);
    this.episode = 0; this.started = false; this.lastTime = 0;
    this.applyEpisode();
  }
  familyPresent(f, t) {
    const list = FAMILY_PHASES[f];
    if (!list) return true;
    const id = this.phaseAt(t);
    return id === null || list.includes(id);
  }
  applyEpisode() {
    for (let f = 0; f < FAMILIES.length; ++f) {
      const w = this.weight[f];
      w.fill(0); w[P.light] = 1;
      const list = ROTATION[f];
      let dominant = 0;
      if (this.variety && this.episode > 0 && list.length > 1) {
        const offset = mix((this.seed ^ Math.imul(f, 0x9e3779b9)) >>> 0) % list.length;
        dominant = (this.episode + offset) % list.length;
        if (dominant === this.dominant[f]) dominant = (dominant + 1) % list.length;
      }
      this.dominant[f] = dominant;
      w[list[dominant]] = 1;
    }
  }
  startEpisode() {
    if (this.started) ++this.episode;
    this.started = true;
    this.applyEpisode();
  }
  // 8 famílias × (7 propriedades + presença) + variação, semente e dois livres = 68 floats (u_respond).
  target(subtle, sceneTime) {
    const scale = Math.min(Math.max(Number.isFinite(subtle) ? subtle : SUBTLE, 0.15), 1);
    const v = new Float32Array(68);
    for (let f = 0; f < FAMILIES.length; ++f) {
      for (let p = 0; p < PROPERTIES.length; ++p) v[8 * f + p] = CEILINGS[f][p] * this.weight[f][p] * scale;
      v[8 * f + 7] = this.familyPresent(f, sceneTime) ? 1 : 0;
    }
    v[64] = this.variety ? 1 : 0; v[65] = (this.seed % 997) * 0.01;
    return v;
  }
  uniforms(subtle, now, sceneTime) {
    const target = this.target(subtle, sceneTime);
    const dt = this.lastTime > 0 && now > this.lastTime ? now - this.lastTime : 0;
    const rate = !this.started || this.lastTime === 0 ? 1 : Math.min(1, dt / KNOB_SECONDS);
    for (let i = 0; i < 68; ++i) this.current[i] += (target[i] - this.current[i]) * rate;
    if (now > 0) this.lastTime = now;
    return this.current;
  }
  dominantName(f) { return PROPERTIES[ROTATION[f][this.dominant[f]]]; }
  describe() { return `episódio ${this.episode} · ` + FAMILIES.map((n, f) => n + '=' + this.dominantName(f)).join(' '); }
}

// ---- PointTrail (point_trail.cpp): seis amostras do raio, de 0,25 em 0,25 s, a desvanecer em 1,5 s ----
const TRAIL_SAMPLES = 6, TRAIL_INTERVAL = 0.25, TRAIL_MAX = 3, TRAIL_JUMP_M = 20;
export class PointTrail {
  constructor() { this.reset(); }
  reset() { this.samples = []; this.next = 0; this.lastSample = 0; this.lastTime = 0; this.started = false; }
  update(now, ray, camera) {
    if (this.started && now < this.lastTime) this.reset();
    if (now <= 0) return;
    if (!this.started) { this.started = true; this.lastSample = now - TRAIL_INTERVAL; }
    this.lastTime = now;
    if (now - this.lastSample < TRAIL_INTERVAL) return;
    this.lastSample = now;
    if (!ray || !(ray.strength > 0)) return;
    this.samples[this.next] = { origin: ray.origin.slice(), direction: ray.direction.slice(), strength: ray.strength, camera, time: now };
    this.next = (this.next + 1) % TRAIL_SAMPLES;
  }
  // 6 amostras × (origem+força, direção+deslocação da câmara) = 48 floats, + cone no fim (u_trail, 52 floats).
  uniforms(now, camera, memory, out) {
    out.fill(0);
    out[48] = CONE_COS;
    if (!(memory > 0)) return out;
    memory = Math.min(memory, TRAIL_MAX);
    for (let i = 0; i < TRAIL_SAMPLES; ++i) {
      const s = this.samples[i];
      if (!s || s.time > now) continue;
      const age = now - s.time, shift = camera - s.camera;
      if (age >= memory || !Number.isFinite(shift) || Math.abs(shift) > TRAIL_JUMP_M) continue;
      const t = age / memory, fade = 1 - t * t * (3 - 2 * t);
      const o = 8 * i;
      out[o] = s.origin[0]; out[o + 1] = s.origin[1]; out[o + 2] = s.origin[2]; out[o + 3] = s.strength * fade;
      out[o + 4] = s.direction[0]; out[o + 5] = s.direction[1]; out[o + 6] = s.direction[2]; out[o + 7] = shift;
    }
    return out;
  }
}

// ---- Atenção por objeto: o que fica no centro da vista ganha atenção (subida ~50 ms, descida ~350 ms) ----
const ATTACK = 0.05, RELEASE = 0.35;
export class Attention {
  constructor() { this.targets = new Map(); }
  // radius: raio aparente do objeto (m), para objetos grandes contarem quando o cone toca a borda.
  add(id, family, position, radius = 1) { this.targets.set(id, { id, family, position, radius, value: 0, shown: false, since: 0 }); }
  remove(id) { this.targets.delete(id); }
  update(dt, eye, forward, active, now, onShown) {
    for (const t of this.targets.values()) {
      const p = typeof t.position === 'function' ? t.position() : t.position;
      if (!p) { t.value = 0; continue; }
      const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], dist = Math.hypot(...d) || 1;
      const cos = (d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2]) / dist;
      const angle = Math.acos(Math.min(1, Math.max(-1, cos))), cone = Math.acos(CONE_COS) + Math.atan(t.radius / dist);
      const target = active && angle < cone ? 1 : 0;
      const k = 1 - Math.exp(-dt / (target > t.value ? ATTACK : RELEASE));
      t.value += (target - t.value) * k;
      // Uma «reação mostrada» começa quando a atenção passa de 0,5 e acaba quando volta a baixo de 0,2.
      if (!t.shown && t.value > 0.5) { t.shown = true; t.since = now; onShown?.({ id: t.id, family: t.family, state: 'start' }); }
      else if (t.shown && t.value < 0.2) { t.shown = false; onShown?.({ id: t.id, family: t.family, state: 'end', seconds: now - t.since }); }
    }
  }
  value(id) { return this.targets.get(id)?.value ?? 0; }
}

// ---- O olhar ----
export class Gaze {
  constructor({ phaseAt, memory = 1.5, subtle = SUBTLE, enabled = true } = {}) {
    this.profile = new ResponseProfile(20261112, true, phaseAt);
    this.trail = new PointTrail();
    this.attention = new Attention();
    this.memory = memory; this.subtle = subtle; this.enabled = enabled;
    this.lastMove = -Infinity; this.anchor = null; this.pointing = false;
    this.ray = { origin: [0, 0, 0], direction: [0, 0, -1], strength: 1 };
    this.mode = 'mouse';
    this.prevForward = null; this.prevTime = 0; this.moving = false; this.stillSince = 0; this.angularSpeed = 0;
    this.u_point = new Float32Array(8); this.u_respond = new Float32Array(68); this.u_trail = new Float32Array(52);
    this.listeners = [];
  }
  on(fn) { this.listeners.push(fn); }
  emit(e) { for (const fn of this.listeners) fn(e); }
  // Desktop: chamado quando o rato mexe a vista.
  moved(now) { this.lastMove = now; }
  active(now) { return this.enabled && now - this.lastMove < ACTIVE_SECONDS; }
  // VR: o estado «a mexer» vem da velocidade angular da cabeça, com histerese.
  trackVelocity(now, forward) {
    if (this.prevForward && now > this.prevTime) {
      const f = this.prevForward;
      const cos = Math.min(1, Math.max(-1, f[0] * forward[0] + f[1] * forward[1] + f[2] * forward[2]));
      const speed = Math.acos(cos) * 57.29578 / (now - this.prevTime);
      // Média curta para o ruído do tracking não acender o olhar sozinho.
      this.angularSpeed += (speed - this.angularSpeed) * Math.min(1, (now - this.prevTime) / 0.08);
      if (!this.moving && this.angularSpeed > VR_MOVE_DEG_S) { this.moving = true; this.stillSince = 0; }
      if (this.moving) {
        this.lastMove = now;
        if (this.angularSpeed < VR_STILL_DEG_S) {
          if (!this.stillSince) this.stillSince = now;
          else if (now - this.stillSince >= VR_STILL_SECONDS) { this.moving = false; this.lastMove = this.stillSince; }
        } else this.stillSince = 0;
      }
    }
    this.prevForward = forward.slice(); this.prevTime = now;
  }
  // Preenche u_point, u_respond e u_trail e atualiza a atenção. now: tempo real (s); sceneTime: tempo da faixa;
  // camera: metros percorridos pelo dolly (para a memória acompanhar o avanço).
  update(now, eye, forward, sceneTime, camera, dt) {
    if (this.mode === 'vr') this.trackVelocity(now, forward);
    const active = this.active(now);
    if (active && (!this.pointing || !this.anchor ||
        forward[0] * this.anchor[0] + forward[1] * this.anchor[1] + forward[2] * this.anchor[2] < Math.cos(EPISODE_DEGREES * Math.PI / 180))) {
      this.profile.startEpisode();
      this.anchor = forward.slice();
      this.emit({ type: 'gaze_episode', episode: this.profile.episode, forward: forward.slice() });
    }
    if (active !== this.pointing) this.emit({ type: active ? 'gaze_active' : 'gaze_idle' });
    this.pointing = active;
    this.u_respond.set(this.profile.uniforms(this.subtle, now, sceneTime));
    this.u_point.set([eye[0], eye[1], eye[2], active ? 1 : 0, forward[0], forward[1], forward[2], CONE_COS]);
    this.ray.origin = eye; this.ray.direction = forward; this.ray.strength = active ? 1 : 0;
    this.trail.update(now, this.ray, camera);
    this.trail.uniforms(now, camera, this.enabled ? this.memory : 0, this.u_trail);
    this.attention.update(dt, eye, forward, active, now, (e) => this.emit({ type: 'gaze_reaction', ...e }));
    return active;
  }
}
