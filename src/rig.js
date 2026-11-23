// Dolly: avança sozinho no caminho a velocidade constante (timeline.json camera.speedKeys), com a pessoa
// sentada. Hierarquia: dolly (posição no caminho) → calib (colocação da pessoa) → câmara.
// - Desktop: o rato roda a vista (pointer lock) e WASD desloca a pessoa dentro do dolly (para inspecionar).
// - VR: ao entrar, a pose da cabeça define a colocação: a cabeça fica à altura dos olhos do timeline.json e
//   virada para o caminho (−z), esteja a pessoa onde estiver no espaço «local». Repete-se quando o óculos
//   recentra (evento reset do espaço de referência).
import * as THREE from 'three';

export class Rig {
  constructor(timeline, aspect = 1) {
    this.timeline = timeline;
    this.dolly = new THREE.Group(); this.dolly.name = 'dolly';
    this.calib = new THREE.Group(); this.calib.name = 'calib';
    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.05, 16000);
    this.camera.rotation.order = 'YXZ';
    this.dolly.add(this.calib); this.calib.add(this.camera);
    this.look = { yaw: 0, pitch: 0 };
    this.offset = new THREE.Vector3();
    this.keys = new Set();
    this.calibrated = false;
    this.headWorld = new THREE.Matrix4();
    addEventListener('keydown', (e) => this.keys.add(e.code));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }
  travelled(t) { return this.timeline.travelled(t); }
  // Desktop: aplicar rato e WASD.
  updateDesktop(t, dt, lift = 0) {
    const speed = (this.keys.has('ShiftLeft') ? 8 : 2.5) * dt;
    const f = new THREE.Vector3(-Math.sin(this.look.yaw), 0, -Math.cos(this.look.yaw)), r = new THREE.Vector3(-f.z, 0, f.x);
    if (this.keys.has('KeyW')) this.offset.addScaledVector(f, speed);
    if (this.keys.has('KeyS')) this.offset.addScaledVector(f, -speed);
    if (this.keys.has('KeyD')) this.offset.addScaledVector(r, speed);
    if (this.keys.has('KeyA')) this.offset.addScaledVector(r, -speed);
    if (this.keys.has('KeyE')) this.offset.y += speed;
    if (this.keys.has('KeyQ')) this.offset.y -= speed;
    this.dolly.position.set(0, lift, -this.travelled(t));
    this.calib.position.set(this.offset.x, this.timeline.eyeHeight + this.offset.y, this.offset.z);
    this.calib.quaternion.identity();
    this.camera.position.set(0, 0, 0);
    this.camera.rotation.set(this.look.pitch, this.look.yaw, 0);
    this.dolly.updateMatrixWorld(true);
  }
  // VR: pose = XRViewerPose.transform no espaço «local».
  calibrate(pose) {
    const p = pose.position, q = pose.orientation;
    const quat = new THREE.Quaternion(q.x, q.y, q.z, q.w);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    this.calib.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
    const head = new THREE.Vector3(p.x, p.y, p.z).applyQuaternion(this.calib.quaternion);
    this.calib.position.set(-head.x, this.timeline.eyeHeight - head.y, -head.z);
    this.calibrated = true;
  }
  // Nos primeiros 1,5 s a colocação repete-se a cada frame (o tracking do Quest ainda assenta). Depois, se a
  // cabeça ficar mais de 0,6 m acima ou abaixo da altura dos olhos durante 1 s (a pessoa está sentada, isto só
  // acontece se o espaço de referência mudou), volta a colocar-se.
  updateVR(t, pose, lift = 0) {
    if (pose && !pose.emulatedPosition && performance.now() < this.settleUntil) this.calibrated = false;
    if (!this.calibrated && pose) { this.calibrate(pose.transform); this.calibrations = (this.calibrations || 0) + 1; }
    this.dolly.position.set(0, lift, -this.travelled(t));
    this.dolly.updateMatrixWorld(true);
    if (pose) {
      const m = new THREE.Matrix4().fromArray(pose.transform.matrix);
      this.headWorld.multiplyMatrices(this.calib.matrixWorld, m);
      const y = this.headWorld.elements[13];
      const off = Math.abs(y - (this.timeline.eyeHeight + lift)) > 0.6;
      this.offFrames = off ? (this.offFrames || 0) + 1 : 0;
      if (this.offFrames > 72) { this.calibrated = false; this.offFrames = 0; this.onRecalibrate?.('altura'); }
    }
  }
  // Em VR a câmara sai do dolly e vai para a raiz da cena: a colocação e o avanço passam a ir no próprio
  // espaço de referência do WebXR (xrSpace). No Quest 3 o three.js desenhava com a pose crua (olhos rente ao
  // chão e parados na origem) apesar de a câmara estar dentro do dolly; com o espaço deslocado, a pose que o
  // óculos entrega já vem no mundo da Sarāb.
  startVR(scene) {
    this.calibrated = false; this.settleUntil = performance.now() + 1500; this.offFrames = 0; this.calibrations = 0;
    if (scene) scene.add(this.camera);
  }
  stopVR() {
    this.calib.add(this.camera);
    this.camera.position.set(0, 0, 0); this.camera.quaternion.identity(); this.camera.scale.set(1, 1, 1);
  }
  // Espaço de referência deslocado: pose nele = calib.matrixWorld × pose no espaço base.
  xrSpace(base) {
    const inv = this.calib.matrixWorld.clone().invert();
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    inv.decompose(p, q, s);
    return base.getOffsetReferenceSpace(new XRRigidTransform({ x: p.x, y: p.y, z: p.z, w: 1 }, { x: q.x, y: q.y, z: q.z, w: q.w }));
  }
  // Olhos (posição), direção do olhar e quaternião da cabeça no mundo.
  head(vr) {
    const m = vr ? this.headWorld : this.camera.matrixWorld;
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(pos, quat, s);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat), up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    return { eye: pos.toArray(), forward: fwd.toArray(), up: up.toArray(), quaternion: [quat.x, quat.y, quat.z, quat.w] };
  }
}
