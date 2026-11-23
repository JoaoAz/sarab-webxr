// Música das mãos (port de sarab-native/src/hand_music.cpp):
// - Apontar (esticar o braço): notas na grelha das semicolcheias, filtradas pelos acordes de cada compasso
//   (esquerda = marimba, direita = sino, a 3 m na direção apontada).
// - Estalar os dedos (polegar e médio): sopro grave na mão, com a nota pela altura da mão.
import { ChordMap, pointNote } from './audio.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function snapNote(heightAboveHead, scale, baseNote) {
  const notes = [];
  for (let n = baseNote; n <= baseNote + 24; ++n) {
    if (scale.includes(((n % 12) + 12) % 12)) notes.push(n);
  }
  if (!notes.length) return baseNote;
  const t = Math.min(1, Math.max(0, (heightAboveHead + 0.6) / 0.9));
  return notes[Math.min(notes.length - 1, Math.floor(t * notes.length))];
}

class SnapDetector {
  constructor() {
    this.previous = 0; this.contactSince = 0; this.lastContact = 0;
    this.cooldownUntil = 0; this.armed = false; this.tip = 0; this.distal = 0;
  }
  disarm() { this.contactSince = 0; this.lastContact = 0; this.armed = false; }
  update(now, usable, J) {
    if (!usable || !J || now <= this.previous || now - this.previous > 0.08) {
      this.previous = now; this.disarm(); return null;
    }
    this.previous = now;
    if (now < this.cooldownUntil) return null;
    const PALM = 0, WRIST = 1, THUMB_TIP = 5, MIDDLE_PROXIMAL = 12, MIDDLE_DISTAL = 14, MIDDLE_TIP = 15;
    const size = dist3(J[WRIST], J[MIDDLE_PROXIMAL]);
    if (size < 0.035 || size > 0.16) { this.disarm(); return null; }
    const scale = Math.min(1.4, Math.max(0.65, size / 0.08));
    const contact = dist3(J[THUMB_TIP], J[MIDDLE_TIP]);
    const tip = dist3(J[PALM], J[MIDDLE_TIP]), distal = dist3(J[PALM], J[MIDDLE_DISTAL]);
    if (contact <= 0.024 * scale) {
      if (this.contactSince === 0) this.contactSince = now;
      this.lastContact = now; this.tip = tip; this.distal = distal;
      if (now - this.contactSince >= 0.045) this.armed = true;
      return null;
    }
    if (this.armed && this.lastContact > 0 && now - this.lastContact <= 0.18) {
      const fold = this.tip - tip, distalFold = this.distal - distal;
      const speed = fold / (now - this.lastContact);
      if (contact >= 0.035 * scale && fold >= 0.018 * scale && fold <= 0.10 * scale && distalFold >= 0.010 * scale && speed >= 0.30 * scale) {
        const position = [...J[MIDDLE_TIP]];
        this.disarm();
        this.cooldownUntil = now + 0.55;
        return { position, closing: speed };
      }
    } else this.disarm();
    if (!this.armed) this.contactSince = 0;
    return null;
  }
}

export class HandMusic {
  constructor() {
    this.enabled = true; this.pointEnabled = true; this.snapEnabled = true;
    this.reach0 = 0.35; this.reach1 = 0.55; this.distance = 3.0;
    this.baseLeft = 62; this.baseRight = 74; this.snapBase = 50;
    this.chords = new ChordMap(null, [2, 4, 5, 9, 10]);
    this.snap = [new SnapDetector(), new SnapDetector()];
    this.strength = [0, 0]; this.pointing = [false, false];
    this.lastTick = [-1, -1]; this.lastNote = [-1, -1]; this.lastSeconds = 0;
    this.flash = [0, 0];
  }

  async load(cfg = {}, assets = './', audio = null) {
    this.enabled = cfg.enabled ?? true;
    this.pointEnabled = cfg.point ?? true;
    this.snapEnabled = cfg.snap ?? true;
    if (Array.isArray(cfg.reach) && cfg.reach.length === 2) { this.reach0 = cfg.reach[0]; this.reach1 = cfg.reach[1]; }
    this.distance = cfg.distance ?? this.distance;
    this.baseLeft = cfg.baseLeft ?? this.baseLeft;
    this.baseRight = cfg.baseRight ?? this.baseRight;
    this.snapBase = cfg.snapBase ?? this.snapBase;
    let doc = null;
    if (cfg.chords) {
      try {
        const r = await fetch(assets + cfg.chords);
        if (r.ok && !(r.headers.get('content-type') || '').includes('text/html')) doc = await r.json();
      } catch { /* sem mapa de acordes */ }
    }
    this.chords = new ChordMap(doc, cfg.scale || [2, 4, 5, 9, 10]);
    if (cfg.bpm !== undefined) this.chords.bpm = cfg.bpm;
    if (cfg.offset !== undefined) this.chords.offset = cfg.offset;
    audio?.configureHandSynth(cfg.gain ?? 0.25, cfg.reverb ?? 0.35);
  }

  reset() {
    this.lastTick = [-1, -1]; this.lastNote = [-1, -1]; this.lastSeconds = 0;
  }

  update(now, dt, hands, head, audio) {
    for (let h = 0; h < 2; ++h) this.flash[h] *= Math.exp(-dt / 0.22);
    if (!this.enabled || !audio) return;
    const seconds = audio.graphSeconds();
    const playing = audio.playing;
    const sixteenth = 60 / this.chords.bpm / 4;
    if (seconds + 1e-6 < this.lastSeconds) this.lastTick = [-1, -1];
    this.lastSeconds = seconds;
    const lookahead = 0.06;
    const nextTick = Math.ceil((seconds - this.chords.offset) / sixteenth - 1e-9);
    const tickSeconds = this.chords.offset + nextTick * sixteenth;

    for (let h = 0; h < 2; ++h) {
      const hand = hands[h];
      // Estalo: sopro grave na mão.
      if (this.snapEnabled) {
        const snap = this.snap[h].update(now, hand.active && hand.joints && hand.joint, hand.joint);
        if (snap && playing) {
          const note = snapNote(snap.position[1] - head[1], this.chords.scale, this.snapBase - (h === 0 ? 12 : 0));
          const velocity = Math.min(0.9, Math.max(0.45, 0.45 + 0.1 * snap.closing));
          const rel = [snap.position[0] - head[0], snap.position[1] - head[1], snap.position[2] - head[2]];
          audio.handNote(h, note, velocity, -1, rel);
          this.flash[h] = 1.0;
        }
      }
      // Apontar: braço esticado toca notas na semicolcheia.
      const dx = hand.palm[0] - head[0], dy = hand.palm[1] - head[1], dz = hand.palm[2] - head[2];
      const reach = Math.hypot(dx, dz), length = Math.hypot(dx, dy, dz);
      const target = hand.active && this.pointEnabled ? sstep(this.reach0, this.reach1, reach) * (0.4 + 0.6 * hand.openness) : 0;
      this.strength[h] += (target - this.strength[h]) * Math.min(1, dt / (target > this.strength[h] ? 0.05 : 0.35));
      if (this.strength[h] > 0.3 && !this.pointing[h]) this.pointing[h] = true;
      if (this.strength[h] < 0.15 && this.pointing[h]) { this.pointing[h] = false; this.lastNote[h] = -1; }
      if (!this.pointing[h] || !hand.active || !playing || length < 0.05) { if (!this.pointing[h]) this.lastNote[h] = -1; continue; }
      if (nextTick <= this.lastTick[h] || tickSeconds - seconds > lookahead) continue;
      const elevation = Math.atan2(dy, Math.max(reach, 1e-3)) * 57.29578;
      const note = pointNote(elevation, this.chords.at(tickSeconds), h === 1 ? this.baseRight : this.baseLeft);
      this.lastTick[h] = nextTick;
      if (note === this.lastNote[h] && nextTick % 4 !== 0) continue;
      const velocity = 0.5 + 0.4 * sstep(this.reach0, this.reach1, reach);
      const scale = this.distance / length;
      const rel = [dx * scale, dy * scale, dz * scale];
      audio.handNote(2 + h, note, velocity, tickSeconds, rel);
      this.lastNote[h] = note;
      this.flash[h] = 1.0;
    }
  }
}
