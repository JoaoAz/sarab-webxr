// Faixa provisória (F0): 7 min a 136 BPM em lá frígio dominante, sintetizada num OfflineAudioContext, com as
// secções da cronologia, para a análise dos graves, as fases e o olhar já terem música enquanto a faixa final
// (vr-synth + ACE-Step) não existe. Não é a música da peça: é um esqueleto com kick seco na banda 35–120 Hz,
// baixo rolante, pads, daf, arpejo tipo santur, uma «ney» simples e subidas antes dos drops.
// tools/render-provisional.mjs grava-a em public/audio/sarab-provisoria.ogg para não ter de ser gerada no óculos.

export const BPM = 136, BEAT = 60 / BPM, BAR = 4 * BEAT;
// Acordes (classes de altura), dois compassos cada: lá maior, si♭ maior, lá maior, sol menor (cadência Hijaz).
export const PROGRESSION = [[9, 1, 4], [10, 2, 5], [9, 1, 4], [7, 10, 2]];
const SCALE = [9, 10, 1, 2, 4, 5, 7];
const ROOTS = [57, 58, 57, 55];   // fundamental de cada acorde (MIDI)
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

// Mapa de acordes por compasso (o mesmo formato do chords.json do prysmatic-journey).
export function chordsDoc(duration) {
  const bars = Math.ceil(duration / BAR);
  return { source: 'provisoria', bpm: BPM, beats_per_bar: 4, scale: 'a_phrygian_dominant',
    bars: Array.from({ length: bars }, (_, b) => PROGRESSION[Math.floor(b / 2) % PROGRESSION.length]) };
}

// Secções (s) e que instrumentos tocam em cada uma.
const SECTIONS = [
  { from: 0, to: 60, pad: 0.5, ney: 1 },
  { from: 60, to: 105, pad: 0.7, kick: 1, bass: 0.6 },
  { from: 105, to: 170, pad: 0.5, kick: 1, bass: 1, daf: 1 },
  { from: 170, to: 220, pad: 0.6, kick: 1, bass: 0.8, arp: 1 },
  { from: 220, to: 260, pad: 0.8, ney: 1 },
  { from: 260, to: 300, pad: 0.6, kick: 1, snare: 1 },
  { from: 300, to: 390, pad: 0.7, kick: 1, bass: 1, daf: 1, arp: 0.7, ney: 0.6 },
  { from: 390, to: 420, pad: 0.9 },
];

// Primeiro faz a lista de acontecimentos (determinística), depois desenha-a em blocos de 30 s, cada um num
// OfflineAudioContext com só os nós desse bloco (muito mais rápido do que um grafo com milhares de nós
// para 7 min), e junta os blocos somando as caudas (reverberação, pads) sobre o bloco seguinte.
export function provisionalEvents(duration = 420) {
  let seed = 136;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const ev = [];
  const section = (t) => SECTIONS.find((x) => t >= x.from && t < x.to) || {};
  const chordAt = (t) => Math.floor(t / (2 * BAR)) % PROGRESSION.length;
  for (let t = 0; t < duration; t += 2 * BAR) {
    const sec = section(t); if (!sec.pad) continue;
    const c = chordAt(t);
    ev.push({ t, kind: 'pad', dur: 2 * BAR, notes: [ROOTS[c] - 12, ...PROGRESSION[c].map((pc) => 60 + pc)], level: sec.pad });
  }
  const sixteenth = BEAT / 4;
  const daf = [1, 0, 0.4, 0.6, 0, 0.5, 1, 0, 0.4, 0, 0.7, 0.3, 0, 0.6, 1, 0.4];
  for (let i = 0; i * sixteenth < duration; ++i) {
    const t = i * sixteenth, sec = section(t), step = i % 16, c = chordAt(t);
    if (sec.kick && step % 4 === 0 && !(sec.snare && t < 268)) ev.push({ t, kind: 'kick' });
    if (sec.bass && t >= 75 && step % 4 !== 0) ev.push({ t, kind: 'bass', note: ROOTS[c] - 12 + (step % 4 === 3 ? 12 : 0), level: sec.bass * (step % 4 === 2 ? 1 : 0.7) });
    if (sec.daf && daf[step] > 0) ev.push({ t, kind: 'noise', opts: { freq: step % 4 === 2 ? 2400 : 900, q: 1.4, gain: 0.16 * daf[step], decay: 0.07 } });
    if (sec.arp) { const tones = PROGRESSION[c], octave = Math.floor(step / 4) % 2; ev.push({ t, kind: 'pluck', note: 69 + ((tones[step % 3] - 9 + 12) % 12) + 12 * octave, level: sec.arp }); }
    if (sec.snare) {
      const p = (t - 260) / 40, every = p < 0.4 ? 4 : p < 0.75 ? 2 : 1;
      if (step % every === 0 && (every < 4 || step % 8 === 4)) ev.push({ t, kind: 'noise', opts: { type: 'highpass', freq: 1800, q: 0.7, gain: 0.05 + 0.12 * p, decay: 0.12 } });
    }
  }
  for (let t = 2; t < duration - 4;) {
    const sec = section(t);
    if (!sec.ney) { t += BAR; continue; }
    const dur = BAR * (0.5 + rnd() * 1.0);
    const pc = SCALE[Math.floor(rnd() * SCALE.length)];
    ev.push({ t, kind: 'ney', dur, note: 64 + ((pc - 4 + 12) % 12), level: sec.ney });
    t += dur + BEAT * (1 + Math.floor(rnd() * 4));
  }
  for (const [a, b] of [[52, 60], [97, 105], [292, 300]]) ev.push({ t: a, kind: 'riser', end: b });
  return ev.sort((x, y) => x.t - y.t);
}

function scheduleBlock(ctx, events, t0, noise, ir) {
  const master = new GainNode(ctx, { gain: 0.8 });
  master.connect(ctx.destination);
  const reverb = new ConvolverNode(ctx, { buffer: ir });
  const wet = new GainNode(ctx, { gain: 0.35 });
  reverb.connect(wet).connect(master);
  let r = 0;
  // Kick grave e esbatido: começa mais baixo, desce devagar, ataque suave, cauda longa e filtrada.
  const kick = (t) => {
    const o = new OscillatorNode(ctx, { type: 'sine', frequency: 92 });
    o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.2);
    const f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 150, Q: 0.5 });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.95, t + 0.018); g.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
    const send = new GainNode(ctx, { gain: 0.25 });
    o.connect(f).connect(g).connect(master); g.connect(send).connect(reverb); o.start(t); o.stop(t + 0.65);
  };
  const noiseHit = (t, { type = 'bandpass', freq = 1000, q = 1, gain = 0.2, decay = 0.08 }) => {
    const s = new AudioBufferSourceNode(ctx, { buffer: noise });
    const f = new BiquadFilterNode(ctx, { type, frequency: freq, Q: q });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    r = (r + 0.137) % 0.5;
    s.connect(f).connect(g).connect(master); s.start(t, r); s.stop(t + decay + 0.02);
  };
  const bass = (t, note, level) => {
    const o = new OscillatorNode(ctx, { type: 'sawtooth', frequency: mtof(note) });
    const f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 520, Q: 2 });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16 * level, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + 0.12);
  };
  const pluck = (t, note, level) => {
    const f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3200, Q: 0.7 });
    f.frequency.setValueAtTime(5000, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.3);
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09 * level, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    f.connect(g); g.connect(master); g.connect(reverb);
    for (const k of [1, 1.003]) { const o = new OscillatorNode(ctx, { type: 'triangle', frequency: mtof(note) * k }); o.connect(f); o.start(t); o.stop(t + 0.72); }
  };
  const pad = (t, dur, notes, level) => {
    const f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900, Q: 0.5 });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.045 * level, t + 1.2);
    g.gain.setValueAtTime(0.045 * level, t + dur - 0.2); g.gain.linearRampToValueAtTime(0, t + dur + 1.0);
    f.connect(g); g.connect(master); g.connect(reverb);
    for (const n of notes) for (const d of [-6, 6]) { const o = new OscillatorNode(ctx, { type: 'sawtooth', frequency: mtof(n), detune: d }); o.connect(f); o.start(t); o.stop(t + dur + 1.1); }
  };
  const ney = (t, dur, note, level) => {
    const o = new OscillatorNode(ctx, { type: 'sine', frequency: mtof(note) });
    const vib = new OscillatorNode(ctx, { type: 'sine', frequency: 5.2 });
    const vibG = new GainNode(ctx, { gain: 0 });
    vibG.gain.setValueAtTime(0, t); vibG.gain.linearRampToValueAtTime(mtof(note) * 0.006, t + dur * 0.6);
    vib.connect(vibG).connect(o.frequency);
    o.frequency.setValueAtTime(mtof(note - 1), t); o.frequency.linearRampToValueAtTime(mtof(note), t + 0.12);
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.11 * level, t + 0.25);
    g.gain.setValueAtTime(0.11 * level, t + dur - 0.3); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); g.connect(master); g.connect(reverb);
    const breath = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
    const bf = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: mtof(note) * 2, Q: 6 });
    const bg = new GainNode(ctx, { gain: 0 });
    bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(0.03 * level, t + 0.2); bg.gain.linearRampToValueAtTime(0, t + dur);
    breath.connect(bf).connect(bg).connect(reverb);
    for (const n of [o, vib, breath]) { n.start(t); n.stop(t + dur + 0.05); }
  };
  const riser = (a, b) => {
    const s = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
    const f = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 400, Q: 3 });
    f.frequency.setValueAtTime(400, a); f.frequency.exponentialRampToValueAtTime(7000, b);
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.12, b - 0.05); g.gain.linearRampToValueAtTime(0, b);
    s.connect(f).connect(g); g.connect(master); g.connect(reverb);
    s.start(a); s.stop(b + 0.05);
  };
  for (const e of events) {
    const t = e.t - t0;
    if (e.kind === 'kick') kick(t);
    else if (e.kind === 'bass') bass(t, e.note, e.level);
    else if (e.kind === 'noise') noiseHit(t, e.opts);
    else if (e.kind === 'pluck') pluck(t, e.note, e.level);
    else if (e.kind === 'pad') pad(t, e.dur, e.notes, e.level);
    else if (e.kind === 'ney') ney(t, e.dur, e.note, e.level);
    else if (e.kind === 'riser') riser(t, e.end - t0);
  }
}

export async function renderProvisional({ duration = 420, sampleRate = 44100, block = 30, onProgress } = {}) {
  const events = provisionalEvents(duration);
  const TAIL = 6;
  const total = Math.ceil(duration * sampleRate);
  const out = [new Float32Array(total), new Float32Array(total)];
  let seed = 99;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const blocks = Math.ceil(duration / block);
  for (let b = 0; b < blocks; ++b) {
    const t0 = b * block, t1 = Math.min(duration, t0 + block);
    const len = Math.ceil((t1 - t0 + TAIL) * sampleRate);
    const ctx = new OfflineAudioContext(2, len, sampleRate);
    const noise = ctx.createBuffer(1, sampleRate, sampleRate);
    { const d = noise.getChannelData(0); for (let i = 0; i < d.length; ++i) d[i] = rnd() * 2 - 1; }
    const irLen = Math.round(sampleRate * 2.8), ir = ctx.createBuffer(2, irLen, sampleRate);
    for (let c = 0; c < 2; ++c) { const d = ir.getChannelData(c); for (let i = 0; i < irLen; ++i) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / irLen, 3); }
    scheduleBlock(ctx, events.filter((e) => e.t >= t0 && e.t < t1), t0, noise, ir);
    const buf = await ctx.startRendering();
    const offset = Math.round(t0 * sampleRate);
    for (let c = 0; c < 2; ++c) {
      const src = buf.getChannelData(c), dst = out[c];
      for (let i = 0, n = Math.min(src.length, total - offset); i < n; ++i) dst[offset + i] += src[i];
    }
    onProgress?.((b + 1) / blocks);
  }
  // Fade de entrada e saída e limitação suave (no lugar do compressor, que não passa entre blocos).
  const fadeIn = 4 * sampleRate, fadeOut = 8 * sampleRate;
  for (let c = 0; c < 2; ++c) {
    const d = out[c];
    for (let i = 0; i < total; ++i) {
      let g = 1;
      if (i < fadeIn) g = i / fadeIn;
      if (i > total - fadeOut) g = Math.min(g, (total - i) / fadeOut);
      d[i] = Math.tanh(d[i] * 0.9 * g);
    }
  }
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: total, sampleRate });
  buffer.copyToChannel(out[0], 0); buffer.copyToChannel(out[1], 1);
  return buffer;
}
