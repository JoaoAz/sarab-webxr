// Sarāb: arranque, carregamento, ciclo de frames (desktop e WebXR), mãos/gestos, som espacial e teclas.
import * as THREE from 'three';
import { diagGrid } from './diag.js';
import { Timeline, tubeAt } from './timeline.js';
import { AudioEngine, BeatClock, ChordMap, PointMusic, analyseBass, encodeWav } from './audio.js';
import { renderProvisional, chordsDoc } from './provisional.js';
import { Gaze } from './gaze.js';
import { SessionLog } from './session-log.js';
import { Rig } from './rig.js';
import { XR } from './xr.js';
import { World } from './world.js';
import { Hud, Clock } from './hud.js';

const params = new URLSearchParams(location.search);
const ASSETS = import.meta.env ? './' : './public/';
const DEBUG = params.has('debug');
const TEST_HANDS = params.has('maos');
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
    if (!r.ok || (r.headers.get('content-type') || '').includes('text/html')) return null;
    const b = await r.arrayBuffer(); return b.byteLength > 1000 ? b : null;
  } catch { return null; }
}

async function preload() {
  try {
    if (params.has('iwer')) {
      const { XRDevice, metaQuest3 } = await import('iwer');
      const device = new XRDevice(metaQuest3);
      device.installRuntime({ forceInstall: true });
      window.__xrDevice = device;
    }
    progress('timeline', 0, 'Reading the timeline…');
    timeline = await Timeline.load(ASSETS + 'data/timeline.json');
    progress('timeline', 1);

    audio = new AudioEngine();
    progress('audio', 0.1, 'Loading the music…');
    const a = timeline.doc.audio;
    let loadedLayers = false;
    if (Array.isArray(a.layers) && a.layers.length) {
      loadedLayers = await audio.loadLayers(a.layers, (file) => tryFetch(ASSETS + file), timeline.duration);
      if (loadedLayers) trackSource = 'camadas';
    }
    if (!loadedLayers) {
      let bytes = await tryFetch(ASSETS + a.track);
      trackSource = 'final';
      if (!bytes) { bytes = await tryFetch(ASSETS + 'audio/sarab-provisoria.ogg'); trackSource = 'provisória'; }
      if (bytes) {
        progress('audio', 0.7, 'Decoding the music…');
        await audio.load(bytes);
      } else {
        trackSource = 'provisória (gerada)';
        progress('audio', 0.2, 'Generating the provisional track…');
        provisionalBuffer = await renderProvisional({ duration: timeline.duration, sampleRate: audio.ctx.sampleRate, onProgress: (x) => progress('audio', 0.2 + 0.8 * x) });
        audio.setBuffer(provisionalBuffer);
      }
    }
    progress('audio', 1);

    progress('analysis', 0, 'Analysing the bass…');
    analysis = await analyseBass(audio.buffer, { lowHz: a.bassLowHz, highHz: a.bassHighHz, windowMs: a.windowMs, minGapSeconds: a.minGapSeconds });
    beats = new BeatClock(analysis);
    progress('analysis', 1);

    await audio.setupSynth(a, (t) => timeline.travelled(t));

    // Acordes: audio/sarab-provisoria.chords.json ou data/chords.json.
    let chords = null;
    for (const file of ['audio/sarab-provisoria.chords.json', 'data/chords.json']) {
      try {
        const r = await fetch(ASSETS + file);
        if (r.ok && !(r.headers.get('content-type') || '').includes('text/html')) { chords = await r.json(); break; }
      } catch { /* próximo */ }
    }
    if (!chords && trackSource.startsWith('provisória')) chords = chordsDoc(timeline.duration);
    music = new PointMusic(new ChordMap(chords));
    music.enabled = !params.has('nonotes');

    progress('build', 0.2, 'Building the desert…');
    await new Promise((r) => setTimeout(r, 0));
    rig = new Rig(timeline, window.innerWidth / window.innerHeight);
    world = new World(renderer, timeline, { debugCubes: DEBUG || params.has('greybox'), assets: ASSETS });
    if (params.has('grelha')) world.scene.add(diagGrid(1400, timeline.eyeHeight));
    world.attach(rig);
    await Promise.all([world.monolitos.scanReady, world.hands.load(ASSETS, audio)]);
    rig.onRecalibrate = (why) => log?.event('xr_recalibrate', currentT, currentXR, { why });
    audio.onStall = (state) => log?.event('audio_stall', currentT, currentXR, { state });
    world.terrain.loadMaps(ASSETS + 'textures/sand/', renderer).catch(() => {});
    hud = new Hud($('hud')); hud.attach(rig.camera);
    clock = new Clock($('clock'), params.has('relogio')); clock.attach(rig.camera);
    gaze = new Gaze({ phaseAt: (t) => timeline.phase(t).id, enabled: !params.has('nogaze') });
    world.registerAttention(gaze.attention, () => rig.head(!!xr?.session).eye);
    log = new SessionLog({ enabled: !params.has('nolog'), meta: { track: trackSource, onsets: analysis.onsets.length, duration: audio.duration, params: Object.fromEntries(params) } });
    gaze.on((e) => log.event(e.type, currentT, currentXR, e));
    beats.onBeat((b) => { world.onBeat(b, currentT); log.event('beat', b.time, currentXR, { index: b.index, visual: b.visual, level: +b.level.toFixed(3) }); });
    xr = new XR(renderer);
    size();

    progress('build', 1, 'Compiling shaders…');
    const samples = [...timeline.phases.map((p) => Math.min(p.start + 3, timeline.duration - 1)), 418, 430];
    for (let i = 0; i < samples.length; ++i) {
      step(samples[i], 1 / 60, null, null, true);
      await new Promise((r) => requestAnimationFrame(r));
      progress('warm', (i + 1) / samples.length);
    }
    startAt = Number(params.get('t')) || 0;
    step(startAt, 1 / 60, null, null, true);
    progress('warm', 1, DEBUG ? `Ready · track ${trackSource} · ${analysis.onsets.length} onsets` : 'Ready');
    startButton.disabled = false; startButton.textContent = 'Start';
    $('tools').hidden = !DEBUG;
    if (await XR.supported()) { vrButton.hidden = false; vrButton.disabled = false; }
  } catch (e) {
    console.error(e);
    status.textContent = `Could not load: ${e.message}`;
  }
}

// ---- um frame ----
let lastDiag = 0;
let currentT = 0, currentXR = null, lastPhase = -1, lastReal = performance.now() / 1000, startAt = 0;
let frames = 0, fpsTime = performance.now(), fps = 0;
const camPos = new THREE.Vector3(), drawSize = new THREE.Vector2();
function step(t, dt, xrFrame, xrTime, preview = false) {
  const vr = !!xrFrame;
  currentT = t; currentXR = xrTime;
  const now = performance.now() / 1000;
  const tube = tubeAt(timeline, t);
  let pose = null, xrOffsetSpace = null;
  if (vr) {
    pose = xrFrame.getViewerPose(xr.space); rig.updateVR(t, pose, tube.lift);
    if (pose) {
      xrOffsetSpace = rig.xrSpace(xr.space);
      renderer.xr.setReferenceSpace(xrOffsetSpace);
    }
  } else rig.updateDesktop(t, dt, tube.lift);
  const head = rig.head(vr);
  camPos.fromArray(head.eye);
  const travelled = timeline.travelled(t);
  const active = gaze.update(now, head.eye, head.forward, t, travelled, dt);
  if (!preview) beats.update(t);
  renderer.getDrawingBufferSize(drawSize);
  let pixelScale = drawSize.y / 2 * rig.camera.projectionMatrix.elements[5];
  let vp = [drawSize.x, drawSize.y];
  if (vr) {
    const layer = renderer.xr.getBaseLayer();
    const h = layer?.framebufferHeight || 1600, w = (layer?.framebufferWidth || 3200) * 0.5;
    pixelScale = h / 2 * 1.0;
    vp = [w, h];
  }
  const p = world.update({
    t, dt, realTime: now, camera: camPos, feet: rig.dolly.position,
    gaze, gazeActive: active, beatClock: beats, attention: gaze.attention, pixelScale, forward: head.forward,
  });

  // Mãos (WebXR hand-tracking / comandos, ou mãos sintéticas com ?maos).
  let handInput = [{ active: false }, { active: false }];
  if (vr && xrOffsetSpace) handInput = world.hands.readXR(xrFrame, xrOffsetSpace, xr.session);
  else if (!vr && TEST_HANDS) handInput = world.hands.synthetic(rig.camera.matrixWorld, now);
  world.hands.setEnvironment(t, p);
  world.hands.update(dt, now, handInput, camPos, rig.dolly.position, t, audio, vp);

  world.render(rig.camera);
  if (preview) return;

  const pi = timeline.phaseIndex(t);
  if (pi !== lastPhase) { log.event('phase', t, xrTime, { phase: timeline.phases[pi].id }); lastPhase = pi; }
  audio.setListener([0, 0, 0], head.forward, head.up);
  audio.updateSpatial(t, { head: head.eye, dolly: [rig.dolly.position.x, rig.dolly.position.y, rig.dolly.position.z], params: p, tube });
  // Com mãos ativas em VR a música vem das mãos; sem mãos, mantém as notas do olhar.
  if (!ended && !world.hands.anyActive()) audio.playNotes(music.update(audio.graphSeconds(), head.forward, active));
  log.frame(t, xrTime, head.eye, head.quaternion, { g: active ? 1 : 0 });

  if (vr && now - lastDiag > 2) {
    lastDiag = now;
    const tp = pose?.transform.position;
    const drawn = new THREE.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld);
    log.event('xr_diag', t, xrTime, { camY: +drawn.y.toFixed(3), camZ: +drawn.z.toFixed(2), poseY: tp ? +tp.y.toFixed(3) : null, emulated: !!pose?.emulatedPosition, eyeY: +head.eye[1].toFixed(3), dollyZ: +rig.dolly.position.z.toFixed(2),
      calibY: +rig.calib.position.y.toFixed(3), calibrations: rig.calibrations, ctx: audio.ctx.state, ctxTime: +audio.ctx.currentTime.toFixed(2), graph: +audio.graphSeconds().toFixed(2), stalled: !!audio._stalled });
  }
  if (vr) {
    if (clock.pollButtons(xr.session)) log.event('clock_toggle', t, xrTime, { on: clock.on });
    const move = clock.pollStick(xr.session, now);
    if (move && !ended) { if (move[0]) seekBy(10 * move[0]); else seekPhase(move[1]); }
  }
  clock.set(t, timeline.phases[pi].id, vr);
  ++frames;
  const nowMs = performance.now();
  if (nowMs - fpsTime > 500) { fps = frames * 1000 / (nowMs - fpsTime); frames = 0; fpsTime = nowMs; }
  if (DEBUG) {
    const st = world.stats();
    const activeSrcs = (audio.spatialVoices ?? []).filter((v) => v.level > 0.002).map((v) => `${v.id} ${v.level.toFixed(2)}`).join(' · ') || 'sem fontes';
    hud.set([
      `t ${t.toFixed(2)} s · ${fps.toFixed(0)} fps · ${st.calls} desenhos · ${(st.triangles / 1000).toFixed(0)}k triângulos`,
      `${timeline.describe(t)} · dolly ${travelled.toFixed(1)} m`,
      `graves ${beats.level(t).toFixed(2)} · último ataque ${beats.lastOnset > 0 ? (t - beats.lastOnset).toFixed(2) + ' s' : '—'} · ${analysis.onsets.length} ataques`,
      `som: ${activeSrcs} · rev ${p.reverbDecay.toFixed(1)}s ×${p.reverbWet.toFixed(2)}`,
      `mãos: ${world.hands.debugLine()} · faixa ${trackSource}`,
      ...(vr ? [`VR: olhos a ${head.eye[1].toFixed(2)} m · colocações ${rig.calibrations} · som ${audio.ctx.state}${audio._stalled ? ' (reserva)' : ''}`] : []),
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
  overlay.hidden = false; status.textContent = 'The end.'; startButton.textContent = 'Restart';
  $('tools').hidden = false; $('wav').hidden = !provisionalBuffer && trackSource !== 'provisória (gerada)';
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
const PITCH_MAX = 80 * Math.PI / 180;
function turn(dx, dy) {
  rig.look.yaw -= dx;
  rig.look.pitch = Math.min(Math.max(rig.look.pitch - dy, -PITCH_MAX), PITCH_MAX);
  if (dx || dy) gaze?.moved(performance.now() / 1000);
}
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas || !rig) return;
  turn(e.movementX * SENSITIVITY, e.movementY * SENSITIVITY);
});
// Ecrãs táteis (telemóvel, tablet): arrastar o dedo puxa a paisagem, como numa foto 360°. Sem pointer lock.
const TOUCH_SENSITIVITY = 0.0045;
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || !started || ended || drag) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id || !rig) return;
  turn(-(e.clientX - drag.x) * TOUCH_SENSITIVITY, -(e.clientY - drag.y) * TOUCH_SENSITIVITY);
  drag.x = e.clientX; drag.y = e.clientY;
});
const endDrag = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
const coarse = matchMedia('(pointer: coarse)').matches;
const lockPointer = () => { if (coarse) return; try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* sem pointer lock */ } };
document.addEventListener('pointerlockchange', () => { $('lock').hidden = document.pointerLockElement === canvas || !started || ended || !!xr?.session; });
canvas.addEventListener('click', () => { if (started && !ended) lockPointer(); });
$('lock').addEventListener('click', lockPointer);

function begin(at) {
  overlay.hidden = true; started = true; ended = false;
  music.reset(); world.hands.music.reset();
  audio.play(at);
  beats.update(at);
  log.event('play', at, null, {});
}
startButton.addEventListener('click', async () => {
  await audio.ctx.resume();
  rig.look.yaw = 0; rig.look.pitch = 0; rig.offset.set(0, 0, 0);
  gaze.mode = 'mouse';
  begin(ended ? 0 : startAt);
  lockPointer();
});
vrButton.addEventListener('click', async () => {
  await audio.ctx.resume();
  const at = ended || !started ? (ended ? 0 : startAt) : audio.graphSeconds();
  const scale = Math.min(Math.max(Number(params.get('vrscale')) || 0.65, 0.4), 1);
  try {
    await xr.enter({
      scale,
      onEnd: () => { rig.calibrated = false; rig.stopVR(); renderer.xr.setReferenceSpace(null); gaze.mode = 'mouse'; size(); log.event('xr_exit', currentT, null, {}); if (!ended) { overlay.hidden = false; audio.pause(); status.textContent = 'Paused.'; startButton.textContent = 'Continue'; startAt = audio.offset; } },
      onReset: () => { rig.calibrated = false; log.event('xr_recenter', currentT, currentXR, {}); },
    });
  } catch (e) {
    console.error(e);
    status.textContent = `Could not enter VR: ${e.message}`;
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
  audio.seek(Math.max(0, Math.min(t, timeline.duration - 0.5))); music.reset(); world.hands.music.reset();
  log.event('seek', audio.offset, null, {});
}
function seekBy(seconds) { seekTo(audio.graphSeconds() + seconds); }
function seekPhase(dir) {
  const g = audio.graphSeconds(), i = timeline.phaseIndex(g);
  if (dir > 0) { const p = timeline.phases[i + 1]; if (p) seekTo(p.start); }
  else seekTo(timeline.phases[Math.max(0, g - timeline.phases[i].start < 2 ? i - 1 : i)].start);
}
window.addEventListener('keydown', (e) => {
  if (!started) return;
  if (e.code === 'KeyL') log.download();
  if (e.code === 'KeyT') clock.toggle();
  if (ended) return;
  if (e.code === 'Space') { if (audio.playing) { audio.pause(); log.event('pause', audio.offset, null, {}); } else audio.play(audio.offset); e.preventDefault(); }
  if (e.code === 'ArrowRight') { seekBy(10); e.preventDefault(); }
  if (e.code === 'ArrowLeft') { seekBy(-10); e.preventDefault(); }
  if (e.code === 'PageDown') { seekPhase(1); e.preventDefault(); }
  if (e.code === 'PageUp') { seekPhase(-1); e.preventDefault(); }
  if (!DEBUG) return;
  if (e.code === 'KeyG') { gaze.enabled = !gaze.enabled; log.event('gaze_toggle', currentT, null, { enabled: gaze.enabled }); }
  if (e.code === 'KeyM') { music.enabled = !music.enabled; world.hands.music.enabled = music.enabled; }
});
window.addEventListener('resize', () => { if (!xr?.session) size(); });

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
