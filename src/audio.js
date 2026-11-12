// Música, relógio, análise dos graves e notas do olhar.
// - AudioEngine: vem do prysmatic-journey (src/audio.js). A faixa toca num AudioBufferSourceNode já
//   descodificado; o relógio da obra é o da placa de som (getOutputTimestamp), para a imagem seguir o que se ouve.
// - analyseBass: ao arrancar, a faixa passa por um passa-banda 35–120 Hz num OfflineAudioContext; a energia em
//   janelas de 10 ms dá o nível dos graves e os ataques (≥ 0,28 s afastados), como o BeatEnvelope do Prismatic.
// - BeatClock: dispara onBeat quando o tempo ouvido passa por um ataque (aguenta saltos e pausas).
// - PointMusic: port de point_music.cpp, a 136 BPM em lá frígio dominante (Hijaz), santur à esquerda, vidro à direita.

export const SCALES = {
  // Lá frígio dominante: lá, si♭, dó♯, ré, mi, fá, sol.
  a_phrygian_dominant: [9, 10, 1, 2, 4, 5, 7],
  d_minor_pentatonic: [2, 5, 7, 9, 0],
};
const LEFT_BASE = 57, RIGHT_BASE = 69;   // santur lá 3, vidro lá 4
const SOURCE_DISTANCE_M = 3;
const LOOKAHEAD = 0.06;
const smoothstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

export class ChordMap {
  constructor(doc, scale = SCALES.a_phrygian_dominant) {
    this.bpm = doc?.bpm ?? 136; this.beatsPerBar = doc?.beats_per_bar ?? 4; this.bars = doc?.bars ?? [];
    this.scale = doc?.scale && SCALES[doc.scale] ? SCALES[doc.scale] : scale;
  }
  // Notas permitidas: as do acorde do compasso (filtradas pela escala), ou a escala toda.
  at(seconds) {
    const bar = Math.floor(seconds * this.bpm / 60 / this.beatsPerBar);
    if (bar < 0 || bar >= this.bars.length || !this.bars[bar].length) return this.scale;
    return this.bars[bar];
  }
}
export function pointNote(elevationDeg, classes, base) {
  const target = base + 24 * smoothstep(-35, 40, elevationDeg);
  let best = base, distance = 1e9;
  for (let n = base - 2; n <= base + 26; ++n) {
    if (!classes.includes(((n % 12) + 12) % 12)) continue;
    if (Math.abs(n - target) < distance) { distance = Math.abs(n - target); best = n; }
  }
  return best;
}

// Olhar para a esquerda toca a corda dedilhada (santur), para a direita o Mallet em vidro.
// Só soa enquanto o olhar está ativo. forward: direção do olhar no mundo (−z em frente).
export class PointMusic {
  constructor(chords) { this.chords = chords; this.enabled = true; this.reset(); }
  reset() { this.lastTick = [-1, -1]; this.lastNote = [-1, -1]; this.lastSeconds = 0; }
  update(seconds, forward, active) {
    const notes = [];
    const sixteenth = 60 / this.chords.bpm / 4;
    if (seconds + 1e-6 < this.lastSeconds) this.lastTick = [-1, -1];
    this.lastSeconds = seconds;
    const nextTick = Math.ceil(seconds / sixteenth - 1e-9);
    const hand = forward[0] >= 0 ? 1 : 0;
    for (let h = 0; h < 2; ++h) if (!active || h !== hand) this.lastNote[h] = -1;
    if (!active || !this.enabled) return notes;
    if (nextTick <= this.lastTick[hand] || nextTick * sixteenth - seconds > LOOKAHEAD) return notes;
    const reach = Math.hypot(forward[0], forward[2]);
    const elevation = Math.atan2(forward[1], Math.max(reach, 1e-3)) * 57.29578;
    const note = pointNote(elevation, this.chords.at(nextTick * sixteenth), hand === 1 ? RIGHT_BASE : LEFT_BASE);
    this.lastTick[hand] = nextTick;
    if (note === this.lastNote[hand] && nextTick % 4 !== 0) return notes;
    notes.push({ voice: hand, note, velocity: 0.9, seconds: nextTick * sixteenth, position: forward.map((v) => v * SOURCE_DISTANCE_M) });
    this.lastNote[hand] = note;
    return notes;
  }
}

// ---- análise dos graves ----
// Devolve { envelope (Float32Array, 1 amostra por janela, 0..1), rate (janelas/s), onsets (segundos) }.
export async function analyseBass(buffer, { lowHz = 35, highHz = 120, windowMs = 10, minGapSeconds = 0.28 } = {}) {
  const sr = buffer.sampleRate;
  const offline = new OfflineAudioContext(1, buffer.length, sr);
  const src = new AudioBufferSourceNode(offline, { buffer });
  // Dois passa-altos e dois passa-baixos (24 dB/oitava de cada lado).
  const chain = [
    new BiquadFilterNode(offline, { type: 'highpass', frequency: lowHz, Q: 0.707 }),
    new BiquadFilterNode(offline, { type: 'highpass', frequency: lowHz, Q: 0.707 }),
    new BiquadFilterNode(offline, { type: 'lowpass', frequency: highHz, Q: 0.707 }),
    new BiquadFilterNode(offline, { type: 'lowpass', frequency: highHz, Q: 0.707 }),
  ];
  let node = src;
  for (const f of chain) { node.connect(f); node = f; }
  node.connect(offline.destination);
  src.start();
  const band = (await offline.startRendering()).getChannelData(0);
  return analyseBand(band, sr, { windowMs, minGapSeconds });
}

// Parte pura (sem Web Audio), para se poder testar e portar.
export function analyseBand(band, sr, { windowMs = 10, minGapSeconds = 0.28 } = {}) {
  const hop = Math.max(1, Math.round(sr * windowMs / 1000)), n = Math.floor(band.length / hop);
  const rms = new Float32Array(n);
  for (let w = 0; w < n; ++w) {
    let s = 0;
    for (let i = w * hop, end = i + hop; i < end; ++i) s += band[i] * band[i];
    rms[w] = Math.sqrt(s / hop);
  }
  // Normalizar pelo percentil 99, para o nível não depender do volume da mistura.
  const sorted = Float32Array.from(rms).sort();
  const ref = sorted[Math.floor(sorted.length * 0.99)] || 1e-9;
  const envelope = rms.map((v) => Math.min(v / ref, 1.5));
  // Função de ataque: subida da energia face à média das 3 janelas anteriores.
  const flux = new Float32Array(n);
  for (let w = 3; w < n; ++w) flux[w] = Math.max(0, envelope[w] - (envelope[w - 1] + envelope[w - 2] + envelope[w - 3]) / 3);
  // Limiar adaptativo: média local de ±0,5 s (soma cumulativa).
  const cum = new Float64Array(n + 1);
  for (let w = 0; w < n; ++w) cum[w + 1] = cum[w] + flux[w];
  const half = Math.round(500 / windowMs), rate = 1000 / windowMs, gap = Math.round(minGapSeconds * rate);
  const onsets = [];
  let last = -Infinity;
  for (let w = 3; w < n - 2; ++w) {
    const a = Math.max(0, w - half), b = Math.min(n, w + half);
    const threshold = 0.04 + 1.6 * (cum[b] - cum[a]) / (b - a);
    if (flux[w] < threshold || flux[w] < flux[w - 1] || flux[w] < flux[w + 1]) continue;
    // O ataque tem de chegar a um nível audível nos 60 ms seguintes.
    let peak = 0; for (let k = w; k < Math.min(n, w + 6); ++k) peak = Math.max(peak, envelope[k]);
    if (peak < 0.18) continue;
    if (w - last < gap) continue;
    // Recuar até ao início da subida (o ataque, não o pico do fluxo).
    let start = w; while (start > 0 && w - start < 3 && envelope[start - 1] < envelope[start]) --start;
    onsets.push(start / rate);
    last = w;
  }
  return { envelope, rate, onsets };
}

// Segue o tempo ouvido e entrega os ataques novos. Aguenta saltos (?t=, ←/→) e pausas.
// minVisualGap: limite para os clarões (< 3 Hz), à parte do registo, que fica com todos os ataques.
export class BeatClock {
  constructor(analysis, { minVisualGap = 0.34 } = {}) {
    this.a = analysis; this.minVisualGap = minVisualGap;
    this.listeners = []; this.last = null; this.index = 0; this.lastVisual = -Infinity; this.lastOnset = -Infinity;
  }
  onBeat(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((f) => f !== fn); }; }
  level(t) {
    const e = this.a?.envelope; if (!e || t < 0) return 0;
    const f = t * this.a.rate, i = Math.floor(f);
    if (i + 1 >= e.length) return 0;
    return e[i] + (e[i + 1] - e[i]) * (f - i);
  }
  // Pulso visual 0..1 que cai em ~0,25 s depois do último ataque aceite para clarões.
  pulse(t) { const dt = t - this.lastVisual; return dt >= 0 && dt < 1.5 ? Math.exp(-dt / 0.12) : 0; }
  seekIndex(t) { const o = this.a?.onsets || []; let i = 0; while (i < o.length && o[i] <= t) ++i; return i; }
  update(t) {
    const o = this.a?.onsets; if (!o) return [];
    // Salto para trás ou para a frente (> 1 s): reposicionar sem disparar os ataques saltados.
    if (this.last === null || t < this.last - 0.05 || t > this.last + 1) { this.index = this.seekIndex(t); this.last = t; this.lastVisual = -Infinity; return []; }
    const fired = [];
    while (this.index < o.length && o[this.index] <= t) {
      const time = o[this.index++];
      const visual = time - this.lastVisual >= this.minVisualGap;
      if (visual) this.lastVisual = time;
      this.lastOnset = time;
      const beat = { time, index: this.index - 1, visual, level: this.level(time + 0.03) };
      fired.push(beat);
      for (const fn of this.listeners) fn(beat);
    }
    this.last = t;
    return fired;
  }
}

// ---- motor de áudio ----
export class AudioEngine {
  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.buffer = null; this.source = null;
    this.offset = 0; this.t0 = 0; this.playing = false; this.duration = 0;
  }
  async load(bytes) { this.setBuffer(await this.ctx.decodeAudioData(bytes)); }
  setBuffer(buffer) { this.buffer = buffer; this.duration = buffer.duration; }
  async setupSynth() {
    const ctx = this.ctx;
    await ctx.audioWorklet.addModule(new URL('./synth.worklet.js', import.meta.url));
    this.synth = new AudioWorkletNode(ctx, 'sarab-synth', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [1, 1] });
    // Saturação suave do motor (tanh), depois da espacialização, como em Engine::renderBlock do vr-synth.
    const pre = new GainNode(ctx, { gain: 0.25 });
    const curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; ++i) curve[i] = Math.tanh(4 * (i / 2048 - 1));
    const shaper = new WaveShaperNode(ctx, { curve, oversample: 'none' });
    this.synthVolume = new GainNode(ctx, { gain: 0.6 });
    pre.connect(shaper).connect(this.synthVolume).connect(ctx.destination);
    this.pre = pre;
    this.panners = [0, 1].map((i) => {
      const p = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: SOURCE_DISTANCE_M, rolloffFactor: 1 });
      this.synth.connect(p, i);
      p.connect(pre);
      return p;
    });
    this.resetListener();
  }
  // O ouvinte segue a cabeça (em VR) ou a vista (desktop). Tudo no espaço do mundo three.js (−z em frente).
  setListener(position, forward, up) {
    const l = this.ctx.listener, t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(position[0], t, 0.01); l.positionY.setTargetAtTime(position[1], t, 0.01); l.positionZ.setTargetAtTime(position[2], t, 0.01);
      l.forwardX.setTargetAtTime(forward[0], t, 0.01); l.forwardY.setTargetAtTime(forward[1], t, 0.01); l.forwardZ.setTargetAtTime(forward[2], t, 0.01);
      l.upX.setTargetAtTime(up[0], t, 0.01); l.upY.setTargetAtTime(up[1], t, 0.01); l.upZ.setTargetAtTime(up[2], t, 0.01);
    } else { l.setPosition(...position); l.setOrientation(...forward, ...up); }
  }
  resetListener() { this.setListener([0, 0, 0], [0, 0, -1], [0, 1, 0]); }
  graphSeconds() { return this.playing ? this.ctx.currentTime - this.t0 + this.offset : this.offset; }
  // Tempo que se está a ouvir: o do grafo menos a latência de saída. O getOutputTimestamp só serve para medir
  // essa latência (0 a 0,5 s); alguns browsers (o do Quest incluído) devolvem valores noutra base de tempo,
  // e nunca podem fazer o tempo ficar parado. Se o relógio da placa parar (contexto suspenso ao entrar em VR),
  // a obra continua num relógio de reserva e tenta-se retomar o som.
  heardSeconds() {
    if (!this.playing) return this.offset;
    const now = performance.now() / 1000, ct = this.ctx.currentTime;
    if (ct !== this._lastCt) { this._lastCt = ct; this._lastCtReal = now; this._stalled = false; }
    else if (now - (this._lastCtReal ?? now) > 0.5) {
      if (!this._stalled) { this._stalled = true; this._stallAt = this._heard ?? this.offset; this._stallReal = now; this.onStall?.(this.ctx.state); }
      if (now - (this._resumeTry ?? 0) > 1) { this._resumeTry = now; this.ctx.resume?.().catch(() => {}); }
      return (this._heard = this._stallAt + (now - this._stallReal));
    }
    let lat = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    const ts = this.ctx.getOutputTimestamp?.();
    if (ts && ts.contextTime > 0 && ts.performanceTime > 0) {
      const l = ct - (ts.contextTime + (performance.now() - ts.performanceTime) / 1000);
      if (l >= 0 && l < 0.5) lat = l;
    }
    const g = this.graphSeconds();
    return (this._heard = Math.max(this.offset - 0.05, g - Math.min(lat, 0.5)));
  }
  play(at = this.offset) {
    this.stop();
    this.offset = Math.max(0, Math.min(at, this.duration));
    const s = new AudioBufferSourceNode(this.ctx, { buffer: this.buffer });
    s.connect(this.ctx.destination);
    this.t0 = this.ctx.currentTime + 0.02;
    s.start(this.t0, this.offset);
    this.source = s; this.playing = true;
  }
  pause() { if (!this.playing) return; this.offset = this.graphSeconds(); this.stop(); }
  stop() {
    if (this.source) { try { this.source.stop(); } catch { /* já parado */ } this.source.disconnect(); this.source = null; }
    if (this.playing) this.synth?.port.postMessage({ type: 'clear' });
    this.playing = false;
  }
  seek(seconds) { const was = this.playing; this.stop(); this.offset = Math.max(0, Math.min(seconds, this.duration)); if (was) this.play(this.offset); }
  ended() { return this.playing && this.graphSeconds() >= this.duration; }
  // Agenda as notas no relógio da placa, na semicolcheia exata.
  playNotes(notes) {
    if (!this.synth || !this.playing) return;
    for (const n of notes) {
      const when = Math.max(this.ctx.currentTime, this.t0 + n.seconds - this.offset);
      const p = this.panners[n.voice];
      p.positionX.setValueAtTime(n.position[0], when);
      p.positionY.setValueAtTime(n.position[1], when);
      p.positionZ.setValueAtTime(n.position[2], when);
      this.synth.port.postMessage({ type: 'note', source: n.voice, note: n.note, velocity: n.velocity, frame: Math.round(when * this.ctx.sampleRate) });
    }
  }
}

// AudioBuffer → WAV 16 bits (para guardar a faixa provisória).
export function encodeWav(buffer) {
  const ch = buffer.numberOfChannels, len = buffer.length, sr = buffer.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; ++i) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, sr, true);
  out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, len * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; ++i) for (let c = 0; c < ch; ++c) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
