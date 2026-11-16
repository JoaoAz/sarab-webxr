// Renderização da Sarāb: junta céu, dunas, atmosfera e as cenas de cada fase, e passa-lhes por frame os
// parâmetros da cronologia, o pulso dos graves e o olhar. A lógica (timeline, audio, gaze) não está aqui.
import * as THREE from 'three';
import { makeShared, writeGazeUniforms } from './shaderlib.js';
import { Sky } from './sky.js';
import { Terrain } from './terrain.js';
import { Atmosphere } from './atmosphere.js';
import { Sparks } from './sparks.js';
import { PortalScene } from './scenes/portal.js';
import { GreyboxScene, DebugCubes } from './scenes/greybox.js';
import { MonolithField } from './scenes/monolitos.js';
import { Comets } from './scenes/cometas.js';
import { Dome } from './scenes/cupula.js';
import { F, P } from './gaze.js';

export class World {
  constructor(renderer, timeline, { debugCubes = false } = {}) {
    this.renderer = renderer; this.timeline = timeline;
    this.scene = new THREE.Scene();
    this.shared = makeShared();
    this.sky = new Sky(this.shared);
    this.terrain = new Terrain(this.shared);
    this.atmosphere = new Atmosphere(this.shared);
    this.sparks = new Sparks(this.shared);
    // Vento das partículas: a direção vira em cada ataque dos graves, a velocidade e a densidade seguem o nível.
    this.wind = { angle: 0.33, target: 0.33, kick: 0, speed: 1, density: 1, side: 1 };
    const ctx = { shared: this.shared, timeline };
    this.levitate = timeline.phases.find((p) => p.levitate)?.levitate || null;
    this.portal = new PortalScene(ctx);
    this.greybox = new GreyboxScene(ctx);
    this.monolitos = new MonolithField(ctx);
    this.cometas = new Comets(ctx);
    this.cupula = new Dome(ctx);
    this.scenes = [this.portal, this.monolitos, this.greybox, this.cometas, this.cupula];
    this.scene.add(this.sky.mesh, this.terrain.group, this.atmosphere.group, this.sparks.mesh, ...this.scenes.map((s) => s.group));
    this.debug = debugCubes ? new DebugCubes(ctx) : null;
  }
  // Os cubos de teste vão presos ao dolly (andam com a câmara).
  attach(rig) { this.scene.add(rig.dolly); if (this.debug) rig.dolly.add(this.debug.group); }
  onBeat(beat, t) {
    if (beat.visual) {
      const w = this.wind;
      w.side = -w.side;
      w.target = 0.33 + w.side * (0.35 + 0.75 * Math.random()) * (0.5 + beat.level);   // até ~±70° em torno do vento dominante
      w.kick = Math.min(1.6, w.kick + 0.5 + beat.level);
    }
    for (const s of this.scenes) s.onBeat?.(beat, t); this.debug?.onBeat(beat);
  }
  registerAttention(attention, getEye) {
    attention.add('portal', F.muralha, this.portal.centre, 5);
    for (const [i, m] of this.monolitos.attentionStones.entries()) attention.add('monolito' + i, F.monolitos, m.centre.toArray(), 3);
    attention.add('astro', F.astros, () => {
      const e = getEye(), d = this.sky.uniforms.uAstroDir.value;
      return [e[0] + d.x * 1000, e[1] + d.y * 1000, e[2] + d.z * 1000];
    }, Math.tan(THREE.MathUtils.degToRad(this.sky.uniforms.uAstroSize.value * 0.5)) * 1000 + 20);
    if (this.debug) attention.add('cubo', F.areia, () => this.debug.gazeWorld, 0.3);
  }
  // f: { t, dt, realTime, camera (Vector3, posição dos olhos), cameraZ, gaze, beatClock, attention, pixelScale, eye, forward }
  update(f) {
    const p = this.timeline.params(f.t), phase = this.timeline.phase(f.t);
    const s = this.shared;
    s.uTime.value = f.t; s.uRealTime.value = f.realTime;
    // Levitação (fase com «levitate» no timeline.json): a partir de levitate.from as pedras sobem devagar,
    // arrancando suavemente (ramp s) e depois a velocidade constante; cada pedra tem a sua velocidade.
    if (this.levitate) {
      const e = Math.max(0, f.t - this.levitate.from), r = this.levitate.ramp ?? 20;
      s.uLevitate.value = e < r ? e * e / (2 * r) : e - r / 2;
      s.uLevitateCfg.value.set(this.levitate.height ?? 15, this.levitate.rise ?? 30, this.levitate.spin ?? 1);
    }
    s.uCameraPos.value.copy(f.camera);
    s.uLightDir.value.set(...p.lightDir);
    s.uLightColor.value.setRGB(...p.lightColor).multiplyScalar(p.lightIntensity);
    s.uAmbientSky.value.setRGB(...p.ambientSky).multiplyScalar(p.ambientIntensity);
    s.uAmbientGround.value.setRGB(...p.ambientGround).multiplyScalar(p.ambientIntensity);
    s.uFogColor.value.setRGB(...p.fogColor); s.uFogDensity.value = p.fogDensity; s.uFogFalloff.value = p.fogFalloff;
    s.uBeat.value = f.beatClock.pulse(f.t); s.uBass.value = f.beatClock.level(f.t);
    s.uLocalLight.value.w = 0;
    {
      const w = this.wind, dt = Math.min(f.dt, 0.1), bass = s.uBass.value;
      w.kick *= Math.exp(-dt / 0.45);
      w.angle += (w.target - w.angle) * Math.min(1, dt / 0.7);
      w.target += (0.33 - w.target) * Math.min(1, dt / 4);
      const speed = 0.35 + 2.2 * bass + 2.6 * w.kick;                 // quase parado nos silêncios, rajada nos ataques
      w.speed += (speed - w.speed) * Math.min(1, dt / 0.25);
      w.density += ((0.45 + 1.1 * bass + 0.35 * w.kick) - w.density) * Math.min(1, dt / 0.5);
      s.uWind.value.x += Math.cos(w.angle) * w.speed * dt * 2.2;
      s.uWind.value.z += Math.sin(w.angle) * w.speed * dt * 2.2;
      s.uFlow.value.set(w.density, Math.min(1, 0.6 * bass + 0.5 * w.kick), s.uFlow.value.z + (0.25 + 1.2 * bass + 1.5 * w.kick) * dt, 0);
    }
    writeGazeUniforms(s, f.gaze);
    const respond = f.gaze.u_respond;
    const astroGaze = f.attention.value('astro') * Math.min(1, respond[8 * F.astros + P.grow] * 4.5);
    this.sky.set(p, f.realTime, astroGaze);
    this.terrain.update(f.camera, p);
    // Rajada de areia para onde se olha (areia e monólitos, propriedade levitate).
    let gustPoint = null, gust = 0;
    if (f.gazeActive && f.forward[1] < -0.06) {
      const d = f.camera.y / -f.forward[1];
      if (d > 2 && d < 30) {
        gustPoint = [f.camera.x + f.forward[0] * d, 0, f.camera.z + f.forward[2] * d];
        gust = Math.min(1, 2.5 * Math.max(respond[8 * F.areia + P.levitate], respond[8 * F.monolitos + P.levitate] * respond[8 * F.monolitos + 7]));
      }
    }
    this.atmosphere.update(f.camera, p, phase.id, f.pixelScale, gustPoint, gust, f.dt);
    this.sparks.update(p, f.pixelScale);
    const frame = { t: f.t, dt: f.dt, params: p, cameraZ: f.camera.z, respond };
    for (const sc of this.scenes) sc.update(frame);
    this.debug?.update({ dt: f.dt, attention: f.attention.value('cubo') });
    this.renderer.toneMappingExposure = p.exposure * this.timeline.fade(f.t);
    return p;
  }
  render(camera) { this.renderer.render(this.scene, camera); }
  stats() { const i = this.renderer.info.render; return { calls: i.calls, triangles: i.triangles }; }
}
