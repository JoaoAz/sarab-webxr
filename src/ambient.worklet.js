// Fontes sonoras procedurais (vento, zumbido, brilho, ronco) e reverberação de 8 atrasos (Householder),
// port direto de sarab-native/src/synth.h para AudioWorklet.
const TWO_PI = Math.PI * 2;

class Rng {
  constructor(seed) { this.s = (seed >>> 0) || 0x9E3779B9; }
  next() {
    let s = this.s;
    s = (s ^ (s << 13)) >>> 0;
    s = (s ^ (s >>> 17)) >>> 0;
    s = (s ^ (s << 5)) >>> 0;
    this.s = s;
    return (s >>> 8) / 8388608.0 - 1.0;
  }
}

class Svf {
  constructor() { this.ic1 = 0; this.ic2 = 0; this.low = 0; this.band = 0; }
  run(x, hz, q, sr) {
    const g = Math.tan(Math.PI * Math.min(Math.max(hz, 10), sr * 0.45) / sr);
    const k = 1.0 / Math.max(q, 0.1);
    const a1 = 1.0 / (1.0 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const v3 = x - this.ic2, v1 = a1 * this.ic1 + a2 * v3, v2 = this.ic2 + a2 * this.ic1 + a3 * v3;
    this.ic1 = 2.0 * v1 - this.ic1;
    this.ic2 = 2.0 * v2 - this.ic2;
    this.low = v2;
    this.band = v1;
  }
}

class SarabAmbientProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'pitch', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }];
  }
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    const def = o.synth || {};
    const seed = o.seed || 1;
    this.rng = new Rng(Math.imul(seed, 2654435761) + 12345);
    const type = def.type || 'wind';
    this.kind = type === 'wind' ? 0 : type === 'rumble' ? 1 : type === 'shimmer' ? 3 : 2;
    this.freq = def.freq ?? (type === 'wind' ? 420 : type === 'shimmer' ? 1800 : 60);
    this.q = def.q ?? 1.4;
    this.mod = def.mod ?? 0.6;
    this.rate = def.rate ?? 0.11;
    this.partials = Array.isArray(def.partials) && def.partials.length
      ? def.partials
      : (type === 'shimmer' ? [1.0, 1.498, 2.003, 2.67, 3.01, 4.02] : [1.0, 1.504, 2.01, 2.99]);
    this.phases = new Float32Array(this.partials.length * 2);
    for (let i = 0; i < this.phases.length; ++i) this.phases[i] = this.rng.next() * 0.5 + 0.5;
    this.flutter = new Float32Array(this.partials.length).fill(0.5);
    this.flutterTarget = new Float32Array(this.partials.length).fill(0.5);
    this.lfoA = 0; this.lfoB = 0.3; this.drift = 0; this.driftTarget = 0; this.brown = 0;
    this.counter = 0;
    this.a = new Svf(); this.b = new Svf();
    this.active = false;
    this.port.onmessage = (e) => { if (e.data?.type === 'active') this.active = !!e.data.value; };
  }
  process(_inputs, outputs, parameters) {
    const out = outputs[0][0];
    if (!this.active) { out.fill(0); return true; }
    const pitch = parameters.pitch[0];
    const sr = sampleRate, n = out.length;
    const kind = this.kind, freq = this.freq, q = this.q, mod = this.mod, rate = this.rate;
    for (let i = 0; i < n; ++i) {
      this.lfoA += rate / sr; if (this.lfoA > 1) this.lfoA -= 1;
      this.lfoB += rate * 0.37 / sr; if (this.lfoB > 1) this.lfoB -= 1;
      if ((this.counter++ & 2047) === 0) this.driftTarget = this.rng.next();
      this.drift += (this.driftTarget - this.drift) * 0.00005;
      const slow = 0.5 * Math.sin(TWO_PI * this.lfoA) + 0.3 * Math.sin(TWO_PI * this.lfoB) + 0.4 * this.drift;
      let y = 0;
      if (kind === 0) {
        const white = this.rng.next();
        const f = freq * pitch * Math.pow(2, mod * slow);
        this.a.run(white, f, q, sr);
        this.b.run(white, f * 2.7, q * 1.6, sr);
        y = (this.a.band * 0.9 + this.b.band * 0.25) * (0.55 + 0.45 * slow);
      } else if (kind === 1) {
        this.brown = (this.brown + 0.02 * this.rng.next()) * 0.996;
        this.a.run(this.brown * 9.0, freq * pitch * (1.0 + 0.3 * mod * slow), 0.8, sr);
        let ph = this.phases[0] + freq * 0.5 * pitch / sr; if (ph > 1) ph -= 1; this.phases[0] = ph;
        y = (this.a.low * 0.8 + 0.35 * Math.sin(TWO_PI * ph) * (0.6 + 0.4 * slow)) * 0.13;
      } else {
        const shimmer = kind === 3;
        if ((this.counter & (shimmer ? 4095 : 16383)) === 1) {
          for (let p = 0; p < this.partials.length; ++p) this.flutterTarget[p] = 0.5 + 0.5 * this.rng.next();
        }
        for (let p = 0; p < this.partials.length; ++p) {
          this.flutter[p] += (this.flutterTarget[p] - this.flutter[p]) * (shimmer ? 0.0004 : 0.00008);
          const f = freq * pitch * this.partials[p];
          let p1 = this.phases[2 * p] + f / sr; if (p1 > 1) p1 -= 1; this.phases[2 * p] = p1;
          let p2 = this.phases[2 * p + 1] + f * (1.0 + 0.004 * (1.0 + p)) / sr; if (p2 > 1) p2 -= 1; this.phases[2 * p + 1] = p2;
          y += (Math.sin(TWO_PI * p1) + Math.sin(TWO_PI * p2)) * this.flutter[p] / (1.0 + p * (shimmer ? 0.35 : 0.8));
        }
        y *= (shimmer ? 0.16 : 0.22) * (0.7 + 0.3 * slow * mod);
      }
      out[i] = y;
    }
    return true;
  }
}

class SarabReverbProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'decay', defaultValue: 3.5, minValue: 0.1, maxValue: 20, automationRate: 'k-rate' },
      { name: 'damp', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'wet', defaultValue: 0.3, minValue: 0, maxValue: 1.5, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    const base = [1423, 1637, 1871, 2053, 2311, 2579, 2801, 3089];
    this.len = base.map((l) => Math.max(16, Math.floor(l * sampleRate / 48000)));
    this.buf = this.len.map((l) => new Float32Array(l));
    this.pos = new Int32Array(8);
    this.lp = new Float32Array(8);
    this.pre = new Float32Array(Math.max(16, Math.floor(0.03 * sampleRate)));
    this.prePos = 0;
    this.g = new Float32Array(8);
    this.v = new Float32Array(8);
  }
  process(inputs, outputs, parameters) {
    const inp = inputs[0]?.[0];
    const outL = outputs[0]?.[0], outR = outputs[0]?.[1];
    if (!outL || !outR) return true;
    const n = outL.length;
    const decay = Math.max(parameters.decay[0], 0.1);
    const damp = Math.min(Math.max(parameters.damp[0], 0), 1);
    const wet = parameters.wet[0];
    const d = 0.05 + 0.7 * damp, keep = 1.0 - d;
    for (let i = 0; i < 8; ++i) this.g[i] = Math.pow(10, -3.0 * this.len[i] / (decay * sampleRate));
    for (let s = 0; s < n; ++s) {
      const x = this.pre[this.prePos];
      this.pre[this.prePos] = inp ? inp[s] : 0;
      if (++this.prePos >= this.pre.length) this.prePos = 0;
      let sum = 0;
      for (let i = 0; i < 8; ++i) { const vi = this.buf[i][this.pos[i]]; this.v[i] = vi; sum += vi; }
      sum *= 0.25;
      let l = 0, r = 0;
      for (let i = 0; i < 8; ++i) {
        let y = (this.v[i] - sum) * this.g[i];
        this.lp[i] += (y - this.lp[i]) * keep;
        y = this.lp[i];
        this.buf[i][this.pos[i]] = y + x * 0.35;
        if (++this.pos[i] >= this.len[i]) this.pos[i] = 0;
        const sign = (i & 2) ? -1.0 : 1.0;
        if (i & 1) r += this.v[i] * sign; else l += this.v[i] * sign;
      }
      outL[s] = l * wet * 0.5;
      outR[s] = r * wet * 0.5;
    }
    return true;
  }
}

registerProcessor('sarab-ambient', SarabAmbientProcessor);
registerProcessor('sarab-reverb', SarabReverbProcessor);
