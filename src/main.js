// Sarāb: arranque, carregamento, ciclo de frames (desktop e WebXR) e teclas de depuração.
import * as THREE from 'three';
import { diagGrid } from './diag.js';
import { Timeline } from './timeline.js';
import { AudioEngine, BeatClock, ChordMap, PointMusic, analyseBass, encodeWav } from './audio.js';
import { renderProvisional, chordsDoc } from './provisional.js';
import { Gaze } from './gaze.js';
import { SessionLog } from './session-log.js';
import { Rig } from './rig.js';
import { XR } from './xr.js';
import { World } from './world.js';
import { Hud, Clock } from './hud.js';

const params = new URLSearchParams(location.search);
// Com o Vite (npm run dev / dist) os ficheiros de public/ ficam na raiz; no Live Server sem build ficam em public/.
const ASSETS = import.meta.env ? './' : './public/';
const DEBUG = params.has('debug');
const $ = (id) => document.getElementById(id);
const overlay = $('overlay'), controls = $('controls'), status = $('status'), startButton = $('start'), vrButton = $('vr');

const weights = { timeline: 1, audio: 40, analysis: 10, build: 10, warm: 10 };
const done = {};
function progress(key, fraction, text) {
  done[key] = Math.min(Math.max(fraction, 0), 1);
  let sum = 0, all = 0;
  for (const [k, w] of Object.entries(weights)) { all += w; sum += (done[k] || 0) * w; }
  controls.style.setProperty('--p', (sum / all).toFixed(4));
  if (text) status.textContent = text;
}

const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const pixelRatio = Number(params.get('scale')) || Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);

let timeline, audio, beats, gaze, music, log, rig, world, xr, hud, clock, analysis, provisionalBuffer = null;
let started = false, ended = false, trackSource = '';

function size() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (rig) { rig.camera.aspect = window.innerWidth / window.innerHeight; rig.camera.updateProjectionMatrix(); }
}

async function tryFetch(url) {
  try {
    const r = await fetch(url);
    // O servidor do Vite devolve o index.html para ficheiros que não existem: ignorar respostas em HTML.
    if (!r.ok || (r.headers.get('content-type') || '').includes('text/html')) return null;
    const b = await r.arrayBuffer(); return b.byteLength > 1000 ? b : null;
  } catch { return null; }
}

async function preload() {
  try {
    // ?iwer: emulador de Quest 3 (Immersive Web Emulation Runtime, MIT) para testar o modo VR sem óculos.
    if (params.has('iwer')) {
      const { XRDevice, metaQuest3 } = await import('iwer');
      const device = new XRDevice(metaQuest3);
      device.installRuntime({ forceInstall: true });
      window.__xrDevice = device;
    }
    progress('timeline', 0, 'A ler a cronologia…');
    timeline = await Timeline.load(ASSETS + 'data/timeline.json');
    progress('timeline', 1);
    audio = new AudioEngine();
    // Faixa: a final (timeline.json audio.track); senão a provisória já gravada; senão gerada aqui.
    progress('audio', 0.1, 'A carregar a música…');
    let bytes = await tryFetch(ASSETS + timeline.doc.audio.track);
    trackSource = 'final';
    if (!bytes) { bytes = await tryFetch(ASSETS + 'audio/sarab-provisoria.ogg'); trackSource = 'provisória'; }
    if (bytes) {
      progress('audio', 0.7, 'A descodificar a música…');
      await audio.load(bytes);
    } else {
      trackSource = 'provisória (gerada)';
      progress('audio', 0.2, 'A gerar a faixa provisória…');
      provisionalBuffer = await renderProvisional({ duration: timeline.duration, sampleRate: audio.ctx.sampleRate, onProgress: (x) => progress('audio', 0.2 + 0.8 * x) });
      audio.setBuffer(provisionalBuffer);
    }
    progress('audio', 1);
    progress('analysis', 0, 'A analisar os graves…');
    const a = timeline.doc.audio;
    analysis = await analyseBass(audio.buffer, { lowHz: a.bassLowHz, highHz: a.bassHighHz, windowMs: a.windowMs, minGapSeconds: a.minGapSeconds });
    beats = new BeatClock(analysis);
    progress('analysis', 1);
    await audio.setupSynth();
    // Acordes: data/chords.json se existir; com a faixa provisória, os acordes dela.
    let chords = null;
    try { const r = await fetch(ASSETS + 'data/chords.json'); if (r.ok) chords = await r.json(); } catch { /* sem acordes */ }
    if (!chords && trackSource.startsWith('provisória')) chords = chordsDoc(timeline.duration);
    music = new PointMusic(new ChordMap(chords));
    music.enabled = !params.has('nonotes');
    progress('build', 0.2, 'A construir o deserto…');
    await new Promise((r) => setTimeout(r, 0));
    rig = new Rig(timeline, window.innerWidth / window.innerHeight);
    world = new World(renderer, timeline, { debugCubes: DEBUG || params.has('greybox') });
    if (params.has('grelha')) world.scene.add(diagGrid(1400, timeline.eyeHeight));
    world.attach(rig);
    await world.monolitos.scanReady;   // rochas digitalizadas (se existirem) já carregadas antes de começar
    rig.onRecalibrate = (why) => log?.event('xr_recalibrate', currentT, currentXR, { why });
    audio.onStall = (state) => log?.event('audio_stall', currentT, currentXR, { state });
    world.terrain.loadMaps(ASSETS + 'textures/sand/', renderer).catch(() => {});   // CC0 opcionais (tools/fetch-textures.mjs)
    hud = new Hud($('hud')); hud.attach(rig.camera);
    clock = new Clock($('clock'), params.has('relogio')); clock.attach(rig.camera);
    gaze = new Gaze({ phaseAt: (t) => timeline.phase(t).id, enabled: !params.has('nogaze') });
    world.registerAttention(gaze.attention, () => rig.head(!!xr?.session).eye);
    log = new SessionLog({ enabled: !params.has('nolog'), meta: { track: trackSource, onsets: analysis.onsets.length, duration: audio.duration, params: Object.fromEntries(params) } });
    gaze.on((e) => log.event(e.type, currentT, currentXR, e));
    beats.onBeat((b) => { world.onBeat(b, currentT); log.event('beat', b.time, currentXR, { index: b.index, visual: b.visual, level: +b.level.toFixed(3) }); });
    xr = new XR(renderer);
    size();
    progress('build', 1, 'A compilar os shaders…');
    // Aquecimento: desenhar um momento de cada fase cria os programas da GPU antes de começar.
    const samples = timeline.phases.map((p) => Math.min(p.start + 3, timeline.duration - 1));
    for (let i = 0; i < samples.length; ++i) {
      step(samples[i], 1 / 60, null, null, true);
      await new Promise((r) => requestAnimationFrame(r));
      progress('warm', (i + 1) / samples.length);
    }
    startAt = Number(params.get('t')) || 0;
    step(startAt, 1 / 60, null, null, true);
    progress('warm', 1, `Pronto · faixa ${trackSource} · ${analysis.onsets.length} ataques`);
    startButton.disabled = false; startButton.textContent = 'Começar';
    $('tools').hidden = !DEBUG;
    if (await XR.supported()) { vrButton.hidden = false; vrButton.disabled = false; }
  } catch (e) {
    console.error(e);
    status.textContent = `Não foi possível carregar: ${e.message}`;
  }
}

// ---- um frame ----
let lastDiag = 0;
let currentT = 0, currentXR = null, lastPhase = -1, lastReal = performance.now() / 1000, startAt = 0;
let frames = 0, fpsTime = performance.now(), fps = 0;
const camPos = new THREE.Vector3();
function step(t, dt, xrFrame, xrTime, preview = false) {
  const vr = !!xrFrame;
  currentT = t; currentXR = xrTime;
  const now = performance.now() / 1000;
  let pose = null;
  if (vr) {
    pose = xrFrame.getViewerPose(xr.space); rig.updateVR(t, pose);
    // O three.js desenha o próximo frame com a pose neste espaço (o avanço fica um frame atrás, constante).
    if (pose) renderer.xr.setReferenceSpace(rig.xrSpace(xr.space));
  } else rig.updateDesktop(t, dt);
  const head = rig.head(vr);
  camPos.fromArray(head.eye);
  const travelled = timeline.travelled(t);
  const active = gaze.update(now, head.eye, head.forward, t, travelled, dt);
  if (!preview) beats.update(t);
  let pixelScale = renderer.getDrawingBufferSize(new THREE.Vector2()).y / 2 * rig.camera.projectionMatrix.elements[5];
  if (vr) { const layer = renderer.xr.getBaseLayer(); pixelScale = (layer?.framebufferHeight || 1600) / 2 * 1.0; }
  world.update({ t, dt, realTime: now, camera: camPos, gaze, gazeActive: active, beatClock: beats, attention: gaze.attention, pixelScale, forward: head.forward });
  world.render(rig.camera);
  if (preview) return;
  // Mudança de fase.
  const pi = timeline.phaseIndex(t);
  if (pi !== lastPhase) { log.event('phase', t, xrTime, { phase: timeline.phases[pi].id }); lastPhase = pi; }
  // Som: ouvinte orientado com a cabeça; notas do olhar na semicolcheia.
  audio.setListener([0, 0, 0], head.forward, head.up);
  if (!ended) audio.playNotes(music.update(audio.graphSeconds(), head.forward, active));
  log.frame(t, xrTime, head.eye, head.quaternion, { g: active ? 1 : 0 });
  // Diagnóstico em VR (de 2 em 2 s): pose crua, altura dos olhos no mundo, dolly, relógio do som.
  if (vr && now - lastDiag > 2) {
    lastDiag = now;
    const tp = pose?.transform.position;
    const drawn = new THREE.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld);
    log.event('xr_diag', t, xrTime, { camY: +drawn.y.toFixed(3), camZ: +drawn.z.toFixed(2), poseY: tp ? +tp.y.toFixed(3) : null, emulated: !!pose?.emulatedPosition, eyeY: +head.eye[1].toFixed(3), dollyZ: +rig.dolly.position.z.toFixed(2),
      calibY: +rig.calib.position.y.toFixed(3), calibrations: rig.calibrations, ctx: audio.ctx.state, ctxTime: +audio.ctx.currentTime.toFixed(2), graph: +audio.graphSeconds().toFixed(2), stalled: !!audio._stalled });
  }
  // Contador de tempo (T no PC, qualquer botão do comando no Quest).
  if (vr) {
    if (clock.pollButtons(xr.session)) log.event('clock_toggle', t, xrTime, { on: clock.on });
    // Manípulo: esquerda/direita ±10 s, cima/baixo fase seguinte/anterior.
    const move = clock.pollStick(xr.session, now);
    if (move && !ended) { if (move[0]) seekBy(10 * move[0]); else seekPhase(move[1]); }
  }
  clock.set(t, timeline.phases[pi].id, vr);
  ++frames;
  const nowMs = performance.now();
  if (nowMs - fpsTime > 500) { fps = frames * 1000 / (nowMs - fpsTime); frames = 0; fpsTime = nowMs; }
  if (DEBUG) {
    const st = world.stats();
    hud.set([
      `t ${t.toFixed(2)} s · ${fps.toFixed(0)} fps · ${st.calls} desenhos · ${(st.triangles / 1000).toFixed(0)}k triângulos`,
      `${timeline.describe(t)} · dolly ${travelled.toFixed(1)} m`,
      `graves ${beats.level(t).toFixed(2)} · último ataque ${beats.lastOnset > 0 ? (t - beats.lastOnset).toFixed(2) + ' s' : '—'} · ${analysis.onsets.length} ataques`,
      `olhar ${active ? 'ativo' : 'parado'}${vr ? ` · ${gaze.angularSpeed.toFixed(1)}°/s` : ''} · ${gaze.profile.describe()}`,
      `registo: ${log.describe()} · faixa ${trackSource}`,
      ...(vr ? [`VR: olhos a ${head.eye[1].toFixed(2)} m · colocações ${rig.calibrations} · som ${audio.ctx.state}${audio._stalled ? ' (parado, relógio de reserva)' : ''}`] : []),
    ], vr);
  }
}

function finish() {
  if (ended) return;
  ended = true; audio.stop();
  log.event('end', currentT, currentXR, {});
  log.flush();
  if (xr.session) xr.end();
  document.exitPointerLock?.();
  overlay.hidden = false; status.textContent = 'Fim.'; startButton.textContent = 'Recomeçar';
  $('tools').hidden = false; $('wav').hidden = !provisionalBuffer && trackSource === 'final';
  $('lock').hidden = true;
}

renderer.setAnimationLoop((time, xrFrame) => {
  if (!world || !started) return;
  const real = performance.now() / 1000, dt = Math.min(0.1, Math.max(0, real - lastReal)); lastReal = real;
  let t = audio.heardSeconds();
  if (t >= timeline.duration - 0.02 || audio.ended()) { finish(); t = Math.min(t, timeline.duration - 0.02); }
  step(t, dt, xrFrame || null, xrFrame ? time : null);
});

// ---- interação ----
const SENSITIVITY = 0.0022;
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas || !rig) return;
  rig.look.yaw -= e.movementX * SENSITIVITY;
  rig.look.pitch = Math.min(Math.max(rig.look.pitch - e.movementY * SENSITIVITY, -80 * Math.PI / 180), 80 * Math.PI / 180);
  if (e.movementX || e.movementY) gaze?.moved(performance.now() / 1000);
});
document.addEventListener('pointerlockchange', () => { $('lock').hidden = document.pointerLockElement === canvas || !started || ended || !!xr?.session; });
canvas.addEventListener('click', () => { if (started && !ended) canvas.requestPointerLock?.(); });
$('lock').addEventListener('click', () => canvas.requestPointerLock?.());

function begin(at) {
  overlay.hidden = true; started = true; ended = false;
  music.reset();
  audio.play(at);
  beats.update(at);
  log.event('play', at, null, {});
}
startButton.addEventListener('click', async () => {
  await audio.ctx.resume();
  rig.look.yaw = 0; rig.look.pitch = 0; rig.offset.set(0, 0, 0);
  gaze.mode = 'mouse';
  begin(ended ? 0 : startAt);
  canvas.requestPointerLock?.();
});
vrButton.addEventListener('click', async () => {
  await audio.ctx.resume();
  const at = ended || !started ? (ended ? 0 : startAt) : audio.graphSeconds();
  const scale = Math.min(Math.max(Number(params.get('vrscale')) || 0.65, 0.4), 1);
  try {
    await xr.enter({
      scale,
      onEnd: () => { rig.calibrated = false; rig.stopVR(); renderer.xr.setReferenceSpace(null); gaze.mode = 'mouse'; size(); log.event('xr_exit', currentT, null, {}); if (!ended) { overlay.hidden = false; audio.pause(); status.textContent = 'Em pausa.'; startButton.textContent = 'Continuar'; startAt = audio.offset; } },
      onReset: () => { rig.calibrated = false; log.event('xr_recenter', currentT, currentXR, {}); },
    });
  } catch (e) {
    console.error(e);
    status.textContent = `Não foi possível entrar em VR: ${e.message}`;
    return;
  }
  rig.startVR(world.scene); gaze.mode = 'vr'; lastDiag = 0; clock.pressed = true;
  log.event('xr_enter', at, null, { scale });
  begin(at);
});
$('wav').addEventListener('click', () => {
  const blob = encodeWav(audio.buffer);
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'sarab-provisoria.wav' });
  document.body.append(a); a.click(); a.remove();
});
$('log').addEventListener('click', () => log?.download());

function seekTo(t) {
  audio.seek(Math.max(0, Math.min(t, timeline.duration - 0.5))); music.reset(); clock.flash();
  log.event('seek', audio.offset, null, {});
}
function seekBy(seconds) { seekTo(audio.graphSeconds() + seconds); }
// dir = 1: início da fase seguinte; dir = −1: início desta fase (ou da anterior, se se está nos primeiros 2 s).
function seekPhase(dir) {
  const g = audio.graphSeconds(), i = timeline.phaseIndex(g);
  if (dir > 0) { const p = timeline.phases[i + 1]; if (p) seekTo(p.start); }
  else seekTo(timeline.phases[Math.max(0, g - timeline.phases[i].start < 2 ? i - 1 : i)].start);
}
window.addEventListener('keydown', (e) => {
  if (!started) return;
  if (e.code === 'KeyL') log.download();
  if (e.code === 'KeyT') clock.toggle();
  // Andar no tempo (sempre disponível, não só com ?debug): o contador aparece uns segundos a mostrar onde se ficou.
  if (ended) return;
  if (e.code === 'Space') { if (audio.playing) { audio.pause(); log.event('pause', audio.offset, null, {}); } else audio.play(audio.offset); e.preventDefault(); }
  if (e.code === 'ArrowRight') { seekBy(10); e.preventDefault(); }
  if (e.code === 'ArrowLeft') { seekBy(-10); e.preventDefault(); }
  if (e.code === 'PageDown') { seekPhase(1); e.preventDefault(); }
  if (e.code === 'PageUp') { seekPhase(-1); e.preventDefault(); }
  if (!DEBUG) return;
  if (e.code === 'KeyG') { gaze.enabled = !gaze.enabled; log.event('gaze_toggle', currentT, null, { enabled: gaze.enabled }); }
  if (e.code === 'KeyM') { music.enabled = !music.enabled; }
});
window.addEventListener('resize', () => { if (!xr?.session) size(); });

// Para os testes (Playwright): desenhar um tempo qualquer sem música, com a vista e o olhar escolhidos.
window.__sarab = {
  THREE, get timeline() { return timeline; }, get world() { return world; }, get gaze() { return gaze; }, get analysis() { return analysis; },
  get rig() { return rig; }, get audio() { return audio; }, get log() { return log; }, get renderer() { return renderer; },
  ready: () => !!world && !startButton.disabled,
  freeze() { started = false; },
  renderAt(t, { yaw = 0, pitch = 0, offset = [0, 0, 0], gazeOn = false, frames = 1 } = {}) {
    rig.look.yaw = yaw; rig.look.pitch = pitch; rig.offset.set(...offset);
    for (let i = 0; i < frames; ++i) { if (gazeOn) gaze.moved(performance.now() / 1000); step(t, 1 / 30, null, null, true); }
    return world.stats();
  },
};

$('hud').hidden = !DEBUG;
preload();
