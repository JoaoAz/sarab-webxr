// Renderização da Sarāb: junta céu, dunas, atmosfera, nuvem aos pés, cenas de cada fase, túnel do final
// e mãos/gestos, passando-lhes por frame a cronologia, o som, o vento, o tom (grade) e a falha da simulação.
import * as THREE from 'three';
import { makeShared, writeGazeUniforms } from './shaderlib.js';
import { Sky } from './sky.js';
import { Terrain } from './terrain.js';
import { Atmosphere } from './atmosphere.js';
import { Sparks } from './sparks.js';
import { FootCloud } from './footcloud.js';
import { PortalScene } from './scenes/portal.js';
import { GreyboxScene, DebugCubes } from './scenes/greybox.js';
import { MonolithField } from './scenes/monolitos.js';
import { Comets } from './scenes/cometas.js';
import { Dome } from './scenes/cupula.js';
import { TunnelScene } from './scenes/tunnel.js';
import { Hands } from './hands.js';
import { tubeAt, gradeAt, footCloudAt, smooth } from './timeline.js';
import { F, P } from './gaze.js';

const BLACK_CLEAR = new THREE.Color(0x000000);

export class World {
  constructor(renderer, timeline, { debugCubes = false, assets = './' } = {}) {
    this.renderer = renderer; this.timeline = timeline;
    this.scene = new THREE.Scene();
    this.shared = makeShared();
    this.sky = new Sky(this.shared);
    this.terrain = new Terrain(this.shared);
    this.atmosphere = new Atmosphere(this.shared);
    this.sparks = new Sparks(this.shared);
    this.footCloud = new FootCloud(this.shared);
    this.tunnel = new TunnelScene(this.shared);
    this.hands = new Hands(this.shared);
    this.wind = { angle: 0.33, target: 0.33, kick: 0, speed: 1, density: 1, side: 1 };
    this.frozenReal = -1;
    this.lastCam = null; this.approachSmooth = 0;
    this.tube = tubeAt(timeline, 0);
    const ctx = { shared: this.shared, timeline, assets };
    this.levitate = timeline.phases.find((p) => p.levitate)?.levitate || null;
    this.portal = new PortalScene(ctx);
    this.greybox = new GreyboxScene(ctx);
    this.monolitos = new MonolithField(ctx);
    this.cometas = new Comets(ctx);
    this.cupula = new Dome(ctx);
    this.scenes = [this.portal, this.monolitos, this.greybox, this.cometas, this.cupula];
    this.scene.add(
      this.sky.mesh, this.terrain.group, this.atmosphere.group, this.sparks.mesh,
      this.footCloud.mesh, this.tunnel.group, this.hands.group,
      ...this.scenes.map((s) => s.group),
    );
    this.debug = debugCubes ? new DebugCubes(ctx) : null;
  }

  attach(rig) { this.scene.add(rig.dolly); if (this.debug) rig.dolly.add(this.debug.group); }

  onBeat(beat, t) {
    if (beat.visual) {
      const w = this.wind;
      w.side = -w.side;
      w.target = 0.33 + w.side * (0.35 + 0.75 * Math.random()) * (0.5 + beat.level);
      w.kick = Math.min(1.6, w.kick + 0.5 + beat.level);
    }
    for (const s of this.scenes) s.onBeat?.(beat, t);
    this.debug?.onBeat(beat);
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

  update(f) {
    const p = this.timeline.params(f.t), phase = this.timeline.phase(f.t);
    const s = this.shared;
    const tube = tubeAt(this.timeline, f.t);
    this.tube = tube;
    const frozen = tube.frozen >= 0;
    if (frozen) { if (this.frozenReal < 0) this.frozenReal = f.realTime; }
    else this.frozenReal = -1;
    const simT = frozen ? tube.frozen : f.t;
    const simReal = frozen ? this.frozenReal : f.realTime;
    const fade = this.timeline.fade(f.t);

    s.uTime.value = simT;
    s.uRealTime.value = simReal;
    s.uFade.value = fade;

    // Levitação escalonada (fase com «levitate»): cada pedra arranca à sua hora em levitateTime.
    if (this.levitate) {
      const e = Math.max(0, simT - (this.levitate.from ?? 312));
      s.uLevitate.value = e;
      s.uLevitateCfg.value.set(this.levitate.height ?? 15, this.levitate.rise ?? 30, this.levitate.spin ?? 1);
      s.uLevitateTiming.value.set(this.levitate.ramp ?? 20, this.levitate.spread ?? 40);
      s.uFloat.value = this.levitate.drift ?? 1;
    }

    // Tom da imagem toda (grade) e parâmetros do túnel (tube).
    const [gBw, gCon, gRed] = gradeAt(this.timeline, f.t);
    s.uGrade.value.set(gBw, gCon, gRed, 0);
    s.uTube.value.set(tube.invert, tube.radius, f.t, 1e6);
    s.uTube2.value.set(tube.tunnel ? 1 : 0, tube.systems, tube.colour, tube.ghost);

    s.uCameraPos.value.copy(f.camera);
    s.uLightDir.value.set(...p.lightDir);
    s.uLightColor.value.setRGB(...p.lightColor).multiplyScalar(p.lightIntensity);
    s.uAmbientSky.value.setRGB(...p.ambientSky).multiplyScalar(p.ambientIntensity);
    s.uAmbientGround.value.setRGB(...p.ambientGround).multiplyScalar(p.ambientIntensity);
    s.uFogColor.value.setRGB(...p.fogColor); s.uFogDensity.value = p.fogDensity; s.uFogFalloff.value = p.fogFalloff;
    s.uBeat.value = f.beatClock.pulse(f.t); s.uBass.value = f.beatClock.level(f.t);
    s.uLocalLight.value.w = 0;

    // Vento + aspiração para o portal no início (timeline.json «suction»).
    {
      const w = this.wind, dt = frozen ? 0 : Math.min(f.dt, 0.1), bass = s.uBass.value;
      w.kick *= Math.exp(-dt / 0.45);
      w.angle += (w.target - w.angle) * Math.min(1, dt / 0.7);
      w.target += (0.33 - w.target) * Math.min(1, dt / 4);
      const speed = 0.35 + 2.2 * bass + 2.6 * w.kick;
      w.speed += (speed - w.speed) * Math.min(1, dt / 0.25);
      w.density += ((0.45 + 1.1 * bass + 0.35 * w.kick) - w.density) * Math.min(1, dt / 0.5);

      let suck = 0, tx = 0, tz = 0;
      const sc = this.timeline.doc.suction;
      if (sc) {
        const from = sc.from ?? 0, to = sc.to ?? 105;
        suck = (sc.strength ?? 1) * smooth(from, from + 6, f.t) * (1 - smooth(to - 8, to, f.t));
        const c = this.portal.centre;
        const dx = c[0] - f.camera.x, dz = c[2] - f.camera.z, dl = Math.hypot(dx, dz);
        if (dl > 1) { tx = dx / dl; tz = dz / dl; }
      }
      let approach = 0;
      if (this.lastCam && dt > 1e-4) approach = Math.max(0, ((f.camera.x - this.lastCam[0]) * tx + (f.camera.z - this.lastCam[1]) * tz) / dt);
      this.lastCam = [f.camera.x, f.camera.z];
      this.approachSmooth += (Math.min(approach, 8) - this.approachSmooth) * Math.min(1, dt);
      const flow = suck * (this.approachSmooth + 2.6);
      const own = 1 - 0.9 * Math.min(1, suck);
      s.uWind.value.x += Math.cos(w.angle) * w.speed * dt * 2.2 * own + tx * flow * dt;
      s.uWind.value.z += Math.sin(w.angle) * w.speed * dt * 2.2 * own + tz * flow * dt;
      s.uFlow.value.set(w.density, Math.min(1, 0.6 * bass + 0.5 * w.kick), s.uFlow.value.z + (0.25 + 1.2 * bass + 1.5 * w.kick) * dt, 0);
    }

    writeGazeUniforms(s, f.gaze);
    const respond = f.gaze.u_respond;
    const astroGaze = f.attention.value('astro') * Math.min(1, respond[8 * F.astros + P.grow] * 4.5);

    const pureTunnel = tube.ghost >= 0.999;
    this.sky.mesh.visible = !pureTunnel;
    this.terrain.group.visible = !pureTunnel;
    this.atmosphere.group.visible = !pureTunnel;
    this.monolitos.group.visible = !pureTunnel;

    if (!pureTunnel) {
      this.sky.set(p, simReal, astroGaze);
      this.terrain.update(f.camera, p);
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
    } else {
      this.sparks.mesh.visible = false;
    }

    const fc = footCloudAt(this.timeline, f.t);
    this.footCloud.update(f.feet || f.camera, pureTunnel ? { ...fc, opacity: 0 } : fc, simReal);
    this.tunnel.update(tube);

    const frame = { t: f.t, dt: f.dt, params: p, cameraZ: f.camera.z, respond };
    for (const sc of this.scenes) sc.update(frame);
    this.debug?.update({ dt: f.dt, attention: f.attention.value('cubo') });
    this.renderer.setClearColor(BLACK_CLEAR, 1);
    this.renderer.toneMappingExposure = p.exposure * fade;
    return p;
  }

  render(camera) { this.renderer.render(this.scene, camera); }
  stats() { const i = this.renderer.info.render; return { calls: i.calls, triangles: i.triangles }; }
}
