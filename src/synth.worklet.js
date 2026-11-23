// Sintetizador das notas do olhar e das mãos da Sarāb, num AudioWorklet.
// - Fontes 0..1 (olhar): 0 corda dedilhada (santur), 1 vidro (Mallet).
// - Fontes 2..3 (mãos estalo): sopro grave (dois dentes de serra desafinados + passa-baixo 1400 Hz).
// - Fontes 4..5 (mãos apontar): Mallet — 4 marimba (esquerda), 5 sino (direita).
const PI = Math.PI;
const PI3 = PI * PI * PI, PI5 = PI3 * PI * PI;
const fasttan = (f) => { const f2 = f * f; return f * (PI + f2 * (0.326 * PI3 + 0.1823 * PI5 * f2)); };
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const MODES = 24, MAX_VOICES = 4, SILENCE = 2e-4, SILENT_STOP = 2048;

function calcStiff(sig) {
  if (sig < 0.25) return -(0.25 - sig) * 0.25;
  if (sig < 0.3) return 0;
  if (sig < 0.9) return (sig - 0.3) / 0.6;
  sig = (sig - 0.9) * 10; sig *= sig;
  return 1.5 - Math.cos(sig * PI) * 0.5;
}
function harmonicCompensation(n, stiffness) {
  let stretch = 1;
  for (let i = 0; i < n - 1; ++i) { stretch += stiffness; stiffness *= stiffness < 0 ? 0.93 : 0.98; }
  return 1 / stretch;
}

class MalletVoice {
  constructor(sr) {
    this.sr = sr;
    this.s1 = new Float32Array(MODES); this.s2 = new Float32Array(MODES);
    this.g = new Float32Array(MODES); this.rg = new Float32Array(MODES); this.h = new Float32Array(MODES); this.a = new Float32Array(MODES);
    this.amp = Math.cos(0.015 * 2 * PI) * 0.25;
    this.e1 = 0; this.e2 = 0; this.low = 0; this.band = 0;
    this.active = false; this.trig = false; this.age = 0; this.silent = 0;
  }
  noteOn(note, velocity, age, timbre, cutoff, resonance) {
    this.accent = clamp(velocity, 0, 1); this.age = age;
    this.trig = true; this.active = true; this.silent = 0;
    const f = mtof(note);
    this.f0 = clamp(f / this.sr, 0, 0.25);
    const structure = clamp(timbre, 0, 1);
    const brightness0 = 0.3 + 0.5 * timbre, damping0 = 0.5;
    const brightness = brightness0 + 0.25 * this.accent * (1 - brightness0);
    const damping = damping0 + 0.25 * this.accent * (1 - damping0);
    const ec = Math.min(2 * this.f0 * Math.pow(2, ((brightness * (2 - brightness) - 0.5) * 60) / 12), 0.499);
    this.eg = fasttan(ec); const er = 1 / 1.5;
    this.eh = 1 / (1 + er * this.eg + this.eg * this.eg); this.erg = er + this.eg;
    this.impulse = (0.12 + 0.08 * this.accent) * (1 - damping * 0.5) * Math.pow(2, (ec * ec * 24) / 12) / ec;
    let stiffness = calcStiff(structure);
    const f0 = (f / this.sr) * harmonicCompensation(3, stiffness);
    const b = brightness * (1 - structure * 0.3) * (1 - damping * 0.3);
    const qs = Math.pow(2, (damping * 79.7) / 12);
    let q = 500 * qs * qs;
    const qloss = b * (2 - b) * 0.85 + 0.15;
    let harmonic = f0, stretch = 1;
    for (let i = 0; i < MODES; ++i) {
      const mf = Math.min(harmonic * stretch, 0.499);
      const g = fasttan(mf), r = 1 / (1 + mf * q);
      this.g[i] = g; this.rg[i] = r + g; this.h[i] = 1 / (1 + r * g + g * g); this.a[i] = this.amp * (1 - mf * 2);
      stretch += stiffness; stiffness *= stiffness < 0 ? 0.93 : 0.98;
      harmonic += f0; q *= qloss;
    }
    const fc = clamp(cutoff, 1e-6, this.sr / 3);
    this.freq = 2 * Math.sin(PI * Math.min(0.25, fc / (this.sr * 2)));
    this.damp = Math.min(2 * (1 - Math.pow(resonance, 0.25)), Math.min(2, 2 / this.freq - this.freq * 0.5));
    this.drive = 0.5 * resonance;
  }
  process() {
    let x = 0;
    if (this.trig) { x = this.impulse; this.trig = false; }
    const hp = (x - this.erg * this.e1 - this.e2) * this.eh;
    const bp = this.eg * hp + this.e1; this.e1 = this.eg * hp + bp;
    const lp = this.eg * bp + this.e2; this.e2 = this.eg * bp + lp;
    const input = lp;
    let out = 0;
    const s1 = this.s1, s2 = this.s2, g = this.g, rg = this.rg, h = this.h, a = this.a;
    for (let i = 0; i < MODES; ++i) {
      const hp2 = (input - rg[i] * s1[i] - s2[i]) * h[i];
      const bp2 = g[i] * hp2 + s1[i];
      s1[i] = g[i] * hp2 + bp2;
      const lp2 = g[i] * bp2 + s2[i];
      s2[i] = g[i] * bp2 + lp2;
      out += a[i] * bp2;
    }
    let low = this.low, band = this.band, outLow = 0;
    for (let k = 0; k < 2; ++k) {
      const notch = out - this.damp * band;
      low = low + this.freq * band;
      const high = notch - low;
      band = this.freq * high + band - this.drive * band * band * band;
      outLow += 0.5 * low;
    }
    this.low = low; this.band = band;
    this.silent = Math.abs(outLow) < SILENCE ? this.silent + 1 : 0;
    if (this.silent > SILENT_STOP) this.active = false;
    return outLow;
  }
}

// Sopro grave do estalo de dedos (dois dentes de serra desafinados 12 cents + passa-baixo ressonante 1400 Hz).
class BreathVoice {
  constructor(sr) {
    this.sr = sr; this.active = false; this.age = 0;
    this.p1 = 0; this.p2 = 0; this.dp1 = 0; this.dp2 = 0;
    this.env = 0; this.stage = 0; this.vel = 0; this.ic1 = 0; this.ic2 = 0;
  }
  noteOn(note, velocity, age) {
    const f = mtof(note);
    this.dp1 = f * Math.pow(2, 6 / 1200) / this.sr;
    this.dp2 = f * Math.pow(2, -6 / 1200) / this.sr;
    this.vel = clamp(velocity, 0, 1); this.age = age;
    this.stage = 1; this.env = 0; this.active = true;
  }
  process() {
    if (this.stage === 1) {
      this.env += 1 / (0.015 * this.sr);
      if (this.env >= 1) { this.env = 1; this.stage = 2; }
    } else {
      this.env *= Math.exp(-1 / (0.22 * this.sr));
      if (this.env < 1e-4) { this.active = false; return 0; }
    }
    this.p1 += this.dp1; if (this.p1 >= 1) this.p1 -= 1;
    this.p2 += this.dp2; if (this.p2 >= 1) this.p2 -= 1;
    const saw = ((this.p1 * 2 - 1) + (this.p2 * 2 - 1)) * 0.35;
    const g = Math.tan(PI * Math.min(1400 * (0.4 + 0.6 * this.env), this.sr * 0.45) / this.sr);
    const k = 1 / 1.4, a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const v3 = saw - this.ic2, v1 = a1 * this.ic1 + a2 * v3, v2 = this.ic2 + a2 * this.ic1 + a3 * v3;
    this.ic1 = 2 * v1 - this.ic1; this.ic2 = 2 * v2 - this.ic2;
    return v2 * this.env * this.vel;
  }
}

const MAX_DELAY = 4096;
class PluckString {
  constructor(sr) { this.sr = sr; this.buf = new Float32Array(MAX_DELAY); this.w = 0; this.prev = 0; this.len = 100; this.loss = 0.996; this.bright = 0.5; }
  start(freq, velocity, brightness, decaySeconds) {
    this.len = clamp(this.sr / freq, 2, MAX_DELAY - 2);
    this.loss = Math.pow(10, -3 / (decaySeconds * freq));
    this.bright = brightness;
    const n = Math.ceil(this.len) + 1;
    let lp = 0;
    const pick = Math.max(1, Math.round(this.len / 7));
    const tmp = new Float32Array(n);
    for (let i = 0; i < n; ++i) { lp += (Math.random() * 2 - 1 - lp) * (0.15 + 0.8 * brightness); tmp[i] = lp * velocity; }
    for (let i = 0; i < n; ++i) this.buf[(this.w + i) % MAX_DELAY] = tmp[i] - (i >= pick ? tmp[i - pick] : 0) * 0.6;
    this.w = (this.w + n) % MAX_DELAY;
  }
  process() {
    const r = this.w - this.len;
    const ri = Math.floor(r), frac = r - ri;
    const a = this.buf[(ri + MAX_DELAY) % MAX_DELAY], b = this.buf[(ri + 1 + MAX_DELAY) % MAX_DELAY];
    const out = a + (b - a) * frac;
    const filtered = (this.bright * out + (1 - this.bright) * 0.5 * (out + this.prev)) * this.loss;
    this.prev = out;
    this.buf[this.w] = filtered;
    this.w = (this.w + 1) % MAX_DELAY;
    return out;
  }
}
class PluckVoice {
  constructor(sr) { this.strings = [new PluckString(sr), new PluckString(sr)]; this.active = false; this.age = 0; this.silent = 0; }
  noteOn(note, velocity, age) {
    const f = mtof(note);
    this.strings[0].start(f * Math.pow(2, 2 / 1200), velocity, 0.45, 2.6);
    this.strings[1].start(f * Math.pow(2, -2 / 1200), velocity * 0.9, 0.4, 2.3);
    this.active = true; this.age = age; this.silent = 0;
  }
  process() {
    const out = 0.5 * (this.strings[0].process() + this.strings[1].process());
    this.silent = Math.abs(out) < SILENCE ? this.silent + 1 : 0;
    if (this.silent > SILENT_STOP) this.active = false;
    return out;
  }
}

const SOURCES = [
  { kind: 'pluck', gain: 0.55 },                             // 0: olhar esquerda (santur)
  { kind: 'mallet', timbre: 0.95, cutoff: 10000, gain: 0.49 }, // 1: olhar direita (vidro)
  { kind: 'breath', gain: 0.35 },                            // 2: mão esquerda estalo (sopro)
  { kind: 'breath', gain: 0.35 },                            // 3: mão direita estalo (sopro)
  { kind: 'mallet', timbre: 0.2, cutoff: 5000, gain: 0.45 }, // 4: mão esquerda apontar (marimba)
  { kind: 'mallet', timbre: 0.85, cutoff: 9000, gain: 0.40 }, // 5: mão direita apontar (sino)
];

class SarabSynth extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = SOURCES.map((s) => Array.from({ length: MAX_VOICES }, () => (
      s.kind === 'pluck' ? new PluckVoice(sampleRate)
        : s.kind === 'breath' ? new BreathVoice(sampleRate)
          : new MalletVoice(sampleRate)
    )));
    this.pending = [];
    this.counter = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'note') { this.pending.push(m); this.pending.sort((x, y) => x.frame - y.frame); }
      else if (m.type === 'clear') this.pending.length = 0;
      else if (m.type === 'handGain') {
        const g = clamp(m.gain ?? 0.25, 0, 1);
        SOURCES[2].gain = SOURCES[3].gain = g;
        SOURCES[4].gain = Math.min(1, g * 1.7);
        SOURCES[5].gain = Math.min(1, g * 1.5);
      }
    };
  }
  allocate(source) {
    const list = this.voices[source];
    for (const v of list) if (!v.active) return v;
    let best = list[0];
    for (const v of list) if (v.age < best.age) best = v;
    return best;
  }
  process(_inputs, outputs) {
    const n = outputs[0][0].length;
    for (let s = 0; s < outputs.length; ++s) outputs[s][0].fill(0);
    let pos = 0;
    const render = (to) => {
      for (let s = 0; s < outputs.length; ++s) {
        const out = outputs[s][0], gain = SOURCES[s].gain;
        for (const v of this.voices[s]) {
          if (!v.active) continue;
          for (let i = pos; i < to; ++i) out[i] += v.process() * gain;
        }
      }
      pos = to;
    };
    while (this.pending.length && this.pending[0].frame < currentFrame + n) {
      const e = this.pending.shift();
      if (e.source < 0 || e.source >= SOURCES.length) continue;
      render(Math.max(pos, Math.min(n, e.frame - currentFrame)));
      const src = SOURCES[e.source];
      const v = this.allocate(e.source);
      if (src.kind === 'pluck' || src.kind === 'breath') v.noteOn(e.note, e.velocity, ++this.counter);
      else v.noteOn(e.note, e.velocity, ++this.counter, src.timbre, src.cutoff, 0.2);
    }
    render(n);
    return true;
  }
}
registerProcessor('sarab-synth', SarabSynth);
