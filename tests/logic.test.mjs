// Testes da lógica pura (sem browser): cronologia, análise dos graves, olhar em VR e notas do olhar.
// Uso: node tests/logic.test.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { Timeline, tubeAt, gradeAt, footCloudAt } from '../src/timeline.js';
import { analyseBand, BeatClock, ChordMap, PointMusic, pointNote, SCALES } from '../src/audio.js';
import { snapNote } from '../src/hand-music.js';
import { Gaze, ResponseProfile, F, P } from '../src/gaze.js';

let passed = 0;
const test = (name, fn) => { fn(); ++passed; console.log('ok -', name); };

const doc = JSON.parse(fs.readFileSync(new URL('../public/data/timeline.json', import.meta.url)));
const tl = new Timeline(doc);

test('fases contíguas e a cobrir a duração', () => {
  for (let i = 0; i + 1 < tl.phases.length; ++i) assert.equal(tl.phases[i].end, tl.phases[i + 1].start);
  assert.equal(tl.phases.at(-1).end, tl.duration);
  assert.equal(tl.phase(0).id, 'limiar'); assert.equal(tl.phase(104.99).id, 'portal'); assert.equal(tl.phase(105).id, 'monolitos');
});
test('dolly a 3 m/s e abranda para 0,4 m/s no amanhecer e túnel', () => {
  assert.ok(Math.abs(tl.travelled(100) - 100 * tl.speed(50)) < 0.01);
  assert.ok(Math.abs(tl.timeAtDistance(tl.travelled(250)) - 250) < 0.06);
  assert.ok(Math.abs(tl.speed(415) - 0.4) < 0.01 && Math.abs(tl.speed(500) - 0.4) < 0.01);
});
test('final (túnel), tons por fase (grade) e nuvem aos pés (footCloud)', () => {
  const before = tubeAt(tl, 350), mid = tubeAt(tl, 418.5), after = tubeAt(tl, 430);
  assert.equal(before.tunnel, false); assert.equal(before.ghost, 0);
  assert.equal(mid.tunnel, true); assert.ok(mid.ghost > 0 && mid.detune < 1);
  assert.equal(after.tunnel, true); assert.equal(after.ghost, 1); assert.equal(after.invert, 0);
  const gDome = gradeAt(tl, 270), gArcos = gradeAt(tl, 350), gEnd = gradeAt(tl, 430);
  assert.equal(gDome[0], 1); assert.ok(gDome[1] > 0.5);
  assert.ok(gArcos[2] > 0.5);
  assert.deepEqual(gEnd, [0, 0, 0]);
  assert.ok(footCloudAt(tl, 100).opacity > 0.8);
  assert.equal(footCloudAt(tl, 425).opacity, 0);
  assert.ok([2, 4, 5, 9, 10].includes(snapNote(0, [2, 4, 5, 9, 10], 50) % 12));
});
test('transição «portal» sem corte (passa devagar para a fase nova); «blend» mistura', () => {
  const a = tl.params(104.99), b = tl.params(105.0), c = tl.params(105 + 60);
  assert.ok(a.skyHorizon.every((v, i) => Math.abs(v - b.skyHorizon[i]) < 0.01));
  assert.deepEqual(c.skyHorizon, tl.byId('monolitos').params.skyHorizon);
  const mid = tl.params(170 + 5).skyZenith, ondas = tl.byId('ondas').params.skyZenith, mono = tl.byId('monolitos').params.skyZenith;
  assert.ok(mid.every((v, i) => (v - mono[i]) * (v - ondas[i]) <= 1e-12));
});

test('análise dos graves: ataques de um kick a 136 BPM, ≥ 0,28 s afastados', () => {
  const sr = 8000, seconds = 10, band = new Float32Array(sr * (seconds + 1)), beat = 60 / 136, lead = 0.5;
  for (let k = 0; k * beat < seconds; ++k) {
    const s0 = Math.round((lead + k * beat) * sr);
    for (let i = 0; i < 0.3 * sr && s0 + i < band.length; ++i) band[s0 + i] += Math.sin(2 * Math.PI * 60 * i / sr) * Math.exp(-i / sr / 0.08);
  }
  // Baixo rolante mais fraco nas semicolcheias fora do tempo: não deve contar.
  for (let k = 0; k * beat / 4 < seconds; ++k) if (k % 4) {
    const s0 = Math.round((lead + k * beat / 4) * sr);
    for (let i = 0; i < 0.08 * sr && s0 + i < band.length; ++i) band[s0 + i] += 0.15 * Math.sin(2 * Math.PI * 110 * i / sr) * Math.exp(-i / sr / 0.03);
  }
  const a = analyseBand(band, sr, { windowMs: 10, minGapSeconds: 0.28 });
  const expected = Math.ceil(seconds / beat);
  assert.ok(Math.abs(a.onsets.length - expected) <= 1, `${a.onsets.length} ataques, esperava ${expected}`);
  for (let i = 1; i < a.onsets.length; ++i) assert.ok(a.onsets[i] - a.onsets[i - 1] >= 0.28);
  for (const [i, t] of a.onsets.entries()) assert.ok(Math.abs(t - lead - Math.round((t - lead) / beat) * beat) < 0.025, `ataque ${i} em ${t}`);
});
test('BeatClock: dispara por ordem, ignora saltos, limita clarões a < 3 Hz', () => {
  const clock = new BeatClock({ onsets: [1, 1.3, 1.6, 2.0, 5, 6], envelope: new Float32Array(1000), rate: 100 });
  const got = [];
  clock.onBeat((b) => got.push(b));
  clock.update(0.5); clock.update(1.35); clock.update(2.1);
  assert.deepEqual(got.map((b) => b.time), [1, 1.3, 1.6, 2.0]);
  assert.deepEqual(got.map((b) => b.visual), [true, false, true, true]);
  clock.update(5.5);             // salto > 1 s: não dispara o 5
  assert.equal(got.length, 4);
  clock.update(6.1); assert.equal(got.at(-1).time, 6);
});

test('notas do olhar em lá frígio dominante, santur à esquerda e vidro à direita', () => {
  const music = new PointMusic(new ChordMap(null));
  const sixteenth = 60 / 136 / 4;
  const notes = [];
  for (let t = 0; t < 4; t += 1 / 72) notes.push(...music.update(t, t < 2 ? [-0.5, 0.1, -0.86] : [0.5, 0.3, -0.81], true));
  assert.ok(notes.length > 4);
  for (const n of notes) {
    assert.ok(SCALES.a_phrygian_dominant.includes(n.note % 12), `nota ${n.note}`);
    assert.ok(Math.abs(n.seconds / sixteenth - Math.round(n.seconds / sixteenth)) < 1e-6);
  }
  assert.ok(notes.some((n) => n.voice === 0) && notes.some((n) => n.voice === 1));
  assert.equal(pointNote(-90, SCALES.a_phrygian_dominant, 57), 57);
});

test('olhar em VR: ativo acima de 8°/s, parado abaixo de 3°/s durante 0,5 s, mais 1,5 s', () => {
  const g = new Gaze({ phaseAt: (t) => tl.phase(t).id });
  g.mode = 'vr';
  const dir = (deg) => [Math.sin(deg * Math.PI / 180), 0, -Math.cos(deg * Math.PI / 180)];
  let t = 1, a = 0, active;
  const run = (seconds, degPerSecond) => { for (let i = 0; i < seconds * 72; ++i) { t += 1 / 72; a += degPerSecond / 72; active = g.update(t, [0, 1.25, 0], dir(a), 10, 15, 1 / 72); } };
  run(1, 1.5);   assert.equal(active, false, 'tremor da cabeça (1,5°/s) não ativa');
  run(0.5, 5);   assert.equal(active, false, '5°/s ainda não ativa');
  run(0.5, 20);  assert.equal(active, true, '20°/s ativa');
  const episodes = g.profile.episode;
  run(1.0, 1);   assert.equal(active, true, 'continua ativo logo depois de parar');
  run(1.5, 1);   assert.equal(active, false, 'apaga-se 0,5 s + 1,5 s depois de parar');
  run(0.3, 30);  assert.equal(active, true); assert.ok(g.profile.episode > episodes, 'episódio novo ao voltar a mexer');
});
test('perfil: famílias presentes seguem a cronologia', () => {
  const p = new ResponseProfile(1, true, (t) => tl.phase(t).id);
  const v = p.target(0.45, 130);
  assert.equal(v[8 * F.monolitos + 7], 1); assert.equal(v[8 * F.muralha + 7], 0); assert.equal(v[8 * F.areia + 7], 1); assert.equal(v[8 * F.brasas + 7], 0);
  assert.ok(Math.abs(v[8 * F.monolitos + P.light] - 0.45) < 1e-6);
  p.startEpisode(); p.startEpisode();
  assert.ok(['levitate', 'part'].includes(p.dominantName(F.monolitos)));
});

console.log(`\n${passed} testes passaram`);
