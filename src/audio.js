// Música em camadas sincronizadas, som espacial (HRTF) com fontes procedurais e eventos da cronologia,
// reverberação por fase, desafinação na falha da simulação, análise dos graves e notas do olhar / das mãos.
// Port de sarab-native/src/audio.cpp + sarab-webxr/src/audio.js.

export const SCALES = {
  // Lá frígio dominante: lá, si♭, dó♯, ré, mi, fá, sol.
  a_phrygian_dominant: [9, 10, 1, 2, 4, 5, 7],
  d_minor_pentatonic: [2, 5, 7, 9, 0],
};
const LEFT_BASE = 57, RIGHT_BASE = 69;
const SOURCE_DISTANCE_M = 3;
const LOOKAHEAD = 0.06;
const smoothstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

function keyValue(keys, t) {
  if (!keys || !keys.length) return 1;
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 1; i < keys.length; ++i) {
    if (t < keys[i][0]) {
      const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
      return v0 + (v1 - v0) * (t - t0) / Math.max(1e-6, t1 - t0);
    }
  }
  return last[1];
}

export class ChordMap {
  constructor(doc, scale = SCALES.a_phrygian_dominant) {
    this.bpm = doc?.bpm ?? 136;
    this.beatsPerBar = doc?.beats_per_bar ?? 4;
    this.offset = doc?.offset ?? 0;
    this.bars = doc?.bars ?? [];
    if (Array.isArray(doc?.scale_notes) && doc.scale_notes.length) this.scale = doc.scale_notes;
    else this.scale = doc?.scale && SCALES[doc.scale] ? SCALES[doc.scale] : scale;
  }
  at(seconds) {
    const bar = Math.floor((seconds - this.offset) * this.bpm / 60 / this.beatsPerBar);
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

// Olhar (desktop / sem mãos): santur à esquerda, vidro à direita.
export class PointMusic {
  constructor(chords) { this.chords = chords; this.enabled = true; this.reset(); }
  reset() { this.lastTick = [-1, -1]; this.lastNote = [-1, -1]; this.lastSeconds = 0; }
  update(seconds, forward, active) {
    const notes = [];
    const sixteenth = 60 / this.chords.bpm / 4;
    if (seconds + 1e-6 < this.lastSeconds) this.lastTick = [-1, -1];
    this.lastSeconds = seconds;
    const nextTick = Math.ceil((seconds - this.chords.offset) / sixteenth - 1e-9);
    const tickSeconds = this.chords.offset + nextTick * sixteenth;
    const hand = forward[0] >= 0 ? 1 : 0;
    for (let h = 0; h < 2; ++h) if (!active || h !== hand) this.lastNote[h] = -1;
    if (!active || !this.enabled) return notes;
    if (nextTick <= this.lastTick[hand] || tickSeconds - seconds > LOOKAHEAD) return notes;
    const reach = Math.hypot(forward[0], forward[2]);
    const elevation = Math.atan2(forward[1], Math.max(reach, 1e-3)) * 57.29578;
    const note = pointNote(elevation, this.chords.at(tickSeconds), hand === 1 ? RIGHT_BASE : LEFT_BASE);
    this.lastTick[hand] = nextTick;
    if (note === this.lastNote[hand] && nextTick % 4 !== 0) return notes;
    notes.push({ voice: hand, note, velocity: 0.9, seconds: tickSeconds, position: forward.map((v) => v * SOURCE_DISTANCE_M) });
    this.lastNote[hand] = note;
    return notes;
  }
}

// ---- análise dos graves ----
export async function analyseBass(buffer, { lowHz = 35, highHz = 120, windowMs = 10, minGapSeconds = 0.28 } = {}) {
  const sr = buffer.sampleRate;
  const offline = new OfflineAudioContext(1, buffer.length, sr);
  const src = new AudioBufferSourceNode(offline, { buffer });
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

export function analyseBand(band, sr, { windowMs = 10, minGapSeconds = 0.28 } = {}) {
  const hop = Math.max(1, Math.round(sr * windowMs / 1000)), n = Math.floor(band.length / hop);
  const rms = new Float32Array(n);
  for (let w = 0; w < n; ++w) {
    let s = 0;
    for (let i = w * hop, end = i + hop; i < end; ++i) s += band[i] * band[i];
    rms[w] = Math.sqrt(s / hop);
  }
  const sorted = Float32Array.from(rms).sort();
  const ref = sorted[Math.floor(sorted.length * 0.99)] || 1e-9;
  const envelope = rms.map((v) => Math.min(v / ref, 1.5));
  const flux = new Float32Array(n);
  for (let w = 3; w < n; ++w) flux[w] = Math.max(0, envelope[w] - (envelope[w - 1] + envelope[w - 2] + envelope[w - 3]) / 3);
  const cum = new Float64Array(n + 1);
  for (let w = 0; w < n; ++w) cum[w + 1] = cum[w] + flux[w];
  const half = Math.round(500 / windowMs), rate = 1000 / windowMs, gap = Math.round(minGapSeconds * rate);
  const onsets = [];
  let last = -Infinity;
  for (let w = 3; w < n - 2; ++w) {
    const a = Math.max(0, w - half), b = Math.min(n, w + half);
    const threshold = 0.04 + 1.6 * (cum[b] - cum[a]) / (b - a);
    if (flux[w] < threshold || flux[w] < flux[w - 1] || flux[w] < flux[w + 1]) continue;
    let peak = 0; for (let k = w; k < Math.min(n, w + 6); ++k) peak = Math.max(peak, envelope[k]);
    if (peak < 0.18) continue;
    if (w - last < gap) continue;
    let start = w; while (start > 0 && w - start < 3 && envelope[start - 1] < envelope[start]) --start;
    onsets.push(start / rate);
    last = w;
  }
  return { envelope, rate, onsets };
}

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
  pulse(t) { const dt = t - this.lastVisual; return dt >= 0 && dt < 1.5 ? Math.exp(-dt / 0.12) : 0; }
  seekIndex(t) { const o = this.a?.onsets || []; let i = 0; while (i < o.length && o[i] <= t) ++i; return i; }
  update(t) {
    const o = this.a?.onsets; if (!o) return [];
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

// ---- motor de áudio: camadas, fontes no espaço (HRTF), reverberação por fase e instrumentos ----
export class AudioEngine {
  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.buffer = null;       // buffer misturado (para análise de graves / WAV)
    this.layers = [];         // [{ id, buffer, baseGain, keys, reverbSend, node, gainNode, filterNode, revSend, ... }]
    this.voices = [];         // todas as vozes (camadas + fontes + eventos), interface para Hands
    this.offset = 0; this.t0 = 0; this.playing = false; this.duration = 0;
    this.handReverb = 0.35;
    // Master com saturação suave (como softClip em audio.cpp).
    this.master = new GainNode(this.ctx, { gain: 1 });
    const curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; ++i) {
      const x = (i / 2048 - 1) * 1.5;
      const ax = Math.abs(x);
      const y = ax <= 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((ax - 0.8) * 5));
      curve[i] = y;
    }
    this.shaper = new WaveShaperNode(this.ctx, { curve, oversample: 'none' });
    this.master.connect(this.shaper).connect(this.ctx.destination);
    this.reverbIn = new GainNode(this.ctx, { gain: 1 });
    this.reverbNode = null;
  }

  async load(bytes) { this.setBuffer(await this.ctx.decodeAudioData(bytes)); }

  setBuffer(buffer) {
    this.buffer = buffer;
    this.duration = Math.max(this.duration, buffer.duration);
    this.layers = [this._makeLayerVoice({ id: 'musica', gain: 1, keys: [] }, buffer)];
    this.voices = [...this.layers];
  }

  // Carrega todas as camadas (audio.layers) e constrói um buffer mono somado para a análise dos graves.
  async loadLayers(layerDefs, fetchBytes, fallbackDuration) {
    const loaded = [];
    for (const def of layerDefs) {
      const bytes = await fetchBytes(def.file);
      if (!bytes) continue;
      try {
        const buf = await this.ctx.decodeAudioData(bytes);
        loaded.push({ def, buf });
      } catch (e) { console.warn('Som: erro ao descodificar', def.file, e); }
    }
    if (!loaded.length) return false;
    let maxLen = 0, sr = this.ctx.sampleRate;
    for (const { buf } of loaded) { maxLen = Math.max(maxLen, buf.length); sr = buf.sampleRate; }
    this.duration = Math.max(fallbackDuration || 0, maxLen / sr);
    this.layers = loaded.map(({ def, buf }) => this._makeLayerVoice(def, buf));
    this.voices = [...this.layers];
    // Soma mono das camadas para a análise dos graves (como em audio.cpp linhas 232-240).
    const mix = this.ctx.createBuffer(1, maxLen, sr);
    const out = mix.getChannelData(0);
    for (const { def, buf } of loaded) {
      const g = (def.gain ?? 1) * 0.5;
      const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
      for (let i = 0; i < buf.length; ++i) out[i] += (l[i] + r[i]) * g;
    }
    this.buffer = mix;
    return true;
  }

  _makeLayerVoice(def, buffer) {
    const keys = Array.isArray(def.keys) ? [...def.keys].sort((a, b) => a[0] - b[0]) : [];
    const gainNode = new GainNode(this.ctx, { gain: 0 });
    const filterNode = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 20000, Q: 0.707 });
    const revSend = new GainNode(this.ctx, { gain: 0 });
    filterNode.connect(gainNode);
    gainNode.connect(this.master);
    gainNode.connect(revSend);
    revSend.connect(this.reverbIn);
    return {
      id: def.id || 'musica', layer: true, anchor: 'none', buffer,
      baseGain: def.gain ?? 1, keys, reverbSend: def.reverb ?? 1,
      gain: 1, cutoff: 20000, pitch: 1, offset: [0, 0, 0],
      level: 0, worldPos: [0, 0, 0],
      node: null, gainNode, filterNode, revSend,
    };
  }

  async setupSynth(audioDoc = {}, travelled = null) {
    const ctx = this.ctx;
    await Promise.all([
      ctx.audioWorklet.addModule(new URL('./synth.worklet.js', import.meta.url)),
      ctx.audioWorklet.addModule(new URL('./ambient.worklet.js', import.meta.url)),
    ]);
    // Reverberação partilhada por fase.
    this.reverbNode = new AudioWorkletNode(ctx, 'sarab-reverb', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    this.reverbIn.connect(this.reverbNode).connect(this.master);

    // Sintetizador das notas (0..1 olhar, 2..3 estalo das mãos, 4..5 apontar das mãos).
    this.synth = new AudioWorkletNode(ctx, 'sarab-synth', { numberOfInputs: 0, numberOfOutputs: 6, outputChannelCount: [1, 1, 1, 1, 1, 1] });
    const pre = new GainNode(ctx, { gain: 0.65 });
    pre.connect(this.master);
    this.handRevSend = new GainNode(ctx, { gain: this.handReverb });
    this.handRevSend.connect(this.reverbIn);
    this.panners = Array.from({ length: 6 }, (_, i) => {
      const p = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: i < 2 ? SOURCE_DISTANCE_M : 1.0, rolloffFactor: 1 });
      this.synth.connect(p, i);
      p.connect(pre);
      if (i >= 2) this.synth.connect(this.handRevSend, i);
      return p;
    });

    // Fontes contínuas e eventos espaciais do timeline.json.
    this.spatialVoices = [];
    const addSource = (d, event) => {
      const anchor = d.anchor || (d.position ? 'ouvinte' : 'ouvinte');
      const pos = Array.isArray(d.position) && d.position.length === 3 ? [...d.position] : [0, 0, -5];
      let keys = [], first = 0;
      if (event) {
        const t = d.t ?? 0, a = Math.max(0.01, d.attack ?? 0.5), h = d.hold ?? 0, r = Math.max(0.01, d.release ?? 3);
        keys = [[t, 0], [t + a, 1], [t + a + h, 1], [t + a + h + r, 0]];
        first = t + a;
      } else if (Array.isArray(d.keys)) {
        keys = [...d.keys].sort((a, b) => a[0] - b[0]);
        if (keys.length) first = keys[0][0];
      }
      if (anchor === 'mundo' && travelled) pos[2] -= travelled(d.at ?? first);
      const minDistance = Math.max(0.5, d.minDistance ?? 6);
      const worklet = new AudioWorkletNode(ctx, 'sarab-ambient', {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
        processorOptions: { synth: d.synth || {}, seed: this.voices.length + 1 },
      });
      const filterNode = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.707 });
      const gainNode = new GainNode(ctx, { gain: 0 });
      const panner = new PannerNode(ctx, {
        panningModel: 'HRTF', distanceModel: 'inverse',
        refDistance: anchor === 'astro' ? 10000 : minDistance, rolloffFactor: anchor === 'astro' ? 0 : 1,
      });
      const revSend = new GainNode(ctx, { gain: 0 });
      worklet.connect(filterNode).connect(gainNode);
      gainNode.connect(panner).connect(this.master);
      gainNode.connect(revSend).connect(this.reverbIn);
      const v = {
        id: d.id || (event ? 'evento' : 'fonte'),
        layer: false, anchor, position: pos, orbit: d.orbit ?? 0, minDistance,
        baseGain: d.gain ?? 0.3, keys, reverbSend: d.reverb ?? 0.3,
        gain: 1, cutoff: 20000, pitch: 1, offset: [0, 0, 0],
        level: 0, worldPos: [...pos], active: false,
        worklet, filterNode, gainNode, panner, revSend,
      };
      this.spatialVoices.push(v);
      this.voices.push(v);
    };
    for (const s of audioDoc.sources ?? []) addSource(s, false);
    for (const e of audioDoc.events ?? []) addSource(e, true);
    this.resetListener();
  }

  configureHandSynth(gain, reverb) {
    this.handReverb = reverb;
    if (this.handRevSend) this.handRevSend.gain.setTargetAtTime(reverb, this.ctx.currentTime, 0.05);
    this.synth?.port.postMessage({ type: 'handGain', gain });
  }

  setListener(position, forward, up) {
    const l = this.ctx.listener, t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(position[0], t, 0.01); l.positionY.setTargetAtTime(position[1], t, 0.01); l.positionZ.setTargetAtTime(position[2], t, 0.01);
      l.forwardX.setTargetAtTime(forward[0], t, 0.01); l.forwardY.setTargetAtTime(forward[1], t, 0.01); l.forwardZ.setTargetAtTime(forward[2], t, 0.01);
      l.upX.setTargetAtTime(up[0], t, 0.01); l.upY.setTargetAtTime(up[1], t, 0.01); l.upZ.setTargetAtTime(up[2], t, 0.01);
    } else { l.setPosition(...position); l.setOrientation(...forward, ...up); }
  }
  resetListener() { this.setListener([0, 0, 0], [0, 0, -1], [0, 1, 0]); }

  // Atualiza camadas, fontes espaciais, reverberação por fase e desafinação da simulação.
  updateSpatial(t, { head, dolly, params, tube }) {
    const ct = this.ctx.currentTime;
    const simGain = Math.max(0, 1 - (tube?.ghost ?? 0));
    const detune = tube?.detune ?? 1;
    const revMusic = params?.reverbMusic ?? 0;

    if (this.reverbNode) {
      this.reverbNode.parameters.get('decay').setTargetAtTime(params?.reverbDecay ?? 3.5, ct, 0.08);
      this.reverbNode.parameters.get('damp').setTargetAtTime(params?.reverbDamp ?? 0.5, ct, 0.08);
      this.reverbNode.parameters.get('wet').setTargetAtTime(this.playing ? (params?.reverbWet ?? 0.3) : 0, ct, 0.08);
    }

    for (const v of this.layers) {
      const g = this.playing ? v.baseGain * keyValue(v.keys, t) * Math.max(0, v.gain) : 0;
      v.level = g;
      v.gainNode.gain.setTargetAtTime(g, ct, 0.04);
      v.filterNode.frequency.setTargetAtTime(Math.min(20000, Math.max(60, v.cutoff)), ct, 0.04);
      v.revSend.gain.setTargetAtTime(revMusic * v.reverbSend, ct, 0.06);
    }

    const astroDir = params?.astroDir || [0, 0.2, -1];
    const al = Math.hypot(astroDir[0], astroDir[1], astroDir[2]) || 1;
    for (const v of this.spatialVoices ?? []) {
      const raw = this.playing ? v.baseGain * keyValue(v.keys, t) * Math.max(0, v.gain) * simGain : 0;
      v.level = raw;
      const shouldBeActive = raw > 1e-4;
      if (shouldBeActive !== v.active) {
        v.active = shouldBeActive;
        v.worklet.port.postMessage({ type: 'active', value: shouldBeActive });
      }
      v.gainNode.gain.setTargetAtTime(raw, ct, 0.05);
      if (!shouldBeActive && raw < 1e-4) continue;

      const off = v.offset;
      let px, py, pz;
      if (v.anchor === 'astro') {
        px = head[0] + (astroDir[0] / al) * 400 + off[0];
        py = head[1] + (astroDir[1] / al) * 400 + off[1];
        pz = head[2] + (astroDir[2] / al) * 400 + off[2];
      } else if (v.anchor === 'mundo') {
        px = v.position[0] + off[0];
        py = v.position[1] + off[1];
        pz = v.position[2] + off[2];
      } else {
        const ang = (v.orbit * Math.PI / 180) * t, c = Math.cos(ang), s = Math.sin(ang);
        const qx = v.position[0] + off[0], qy = v.position[1] + off[1], qz = v.position[2] + off[2];
        px = dolly[0] + qx * c + qz * s;
        py = dolly[1] + qy;
        pz = dolly[2] - qx * s + qz * c;
      }
      v.worldPos[0] = px; v.worldPos[1] = py; v.worldPos[2] = pz;
      const rx = px - head[0], ry = py - head[1], rz = pz - head[2];
      const d = Math.max(Math.hypot(rx, ry, rz), 0.05);
      // Posição relativa à cabeça (o listener do Web Audio está centrado em [0,0,0] orientado pela cabeça).
      v.panner.positionX.setTargetAtTime(rx, ct, 0.02);
      v.panner.positionY.setTargetAtTime(ry, ct, 0.02);
      v.panner.positionZ.setTargetAtTime(rz, ct, 0.02);
      const astro = v.anchor === 'astro';
      const att = astro ? 1 : v.minDistance / Math.max(d, v.minDistance);
      const airCut = astro ? 20000 : 20000 / (1 + d / 80);
      v.filterNode.frequency.setTargetAtTime(Math.min(v.cutoff, airCut), ct, 0.04);
      v.revSend.gain.setTargetAtTime(v.reverbSend * Math.sqrt(att), ct, 0.05);
      v.worklet.parameters.get('pitch').setTargetAtTime(Math.min(4, Math.max(0.25, v.pitch * detune)), ct, 0.03);
    }
  }

  graphSeconds() { return this.playing ? this.ctx.currentTime - this.t0 + this.offset : this.offset; }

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
    this.t0 = this.ctx.currentTime + 0.02;
    for (const v of this.layers) {
      if (this.offset >= v.buffer.duration) continue;
      const s = new AudioBufferSourceNode(this.ctx, { buffer: v.buffer });
      s.connect(v.filterNode);
      s.start(this.t0, this.offset);
      v.node = s;
    }
    this.playing = true;
  }

  pause() { if (!this.playing) return; this.offset = this.graphSeconds(); this.stop(); }

  stop() {
    for (const v of this.layers) {
      if (v.node) { try { v.node.stop(); } catch { /* já parado */ } v.node.disconnect(); v.node = null; }
      v.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
    }
    for (const v of this.spatialVoices ?? []) {
      v.active = false;
      v.worklet.port.postMessage({ type: 'active', value: false });
      v.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
    }
    if (this.playing) this.synth?.port.postMessage({ type: 'clear' });
    this.playing = false;
  }

  seek(seconds) { const was = this.playing; this.stop(); this.offset = Math.max(0, Math.min(seconds, this.duration)); if (was) this.play(this.offset); }
  ended() { return this.playing && this.graphSeconds() >= this.duration; }

  playNotes(notes) {
    if (!this.synth || !this.playing) return;
    for (const n of notes) {
      const when = Math.max(this.ctx.currentTime, this.t0 + n.seconds - this.offset);
      const p = this.panners[n.voice];
      if (!p) continue;
      p.positionX.setValueAtTime(n.position[0], when);
      p.positionY.setValueAtTime(n.position[1], when);
      p.positionZ.setValueAtTime(n.position[2], when);
      this.synth.port.postMessage({ type: 'note', source: n.voice, note: n.note, velocity: n.velocity, frame: Math.round(when * this.ctx.sampleRate) });
    }
  }

  // Nota tocada pelas mãos: source 0..1 estalo (sopro), 2..3 apontar (marimba/sino). pos relativo à cabeça.
  handNote(source, note, velocity, seconds, relPos) {
    if (!this.synth || !this.playing || velocity <= 0) return;
    const outIdx = 2 + source;
    const p = this.panners[outIdx];
    if (!p) return;
    const when = seconds < 0 ? this.ctx.currentTime : Math.max(this.ctx.currentTime, this.t0 + seconds - this.offset);
    p.positionX.setValueAtTime(relPos[0], when);
    p.positionY.setValueAtTime(relPos[1], when);
    p.positionZ.setValueAtTime(relPos[2], when);
    this.synth.port.postMessage({ type: 'note', source: outIdx, note, velocity, frame: Math.round(when * this.ctx.sampleRate) });
  }
}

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
