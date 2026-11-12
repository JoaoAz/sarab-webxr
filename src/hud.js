// HUD de depuração (?debug): texto no canto no desktop; em VR, um pequeno painel preso à cabeça, em baixo.
import * as THREE from 'three';

export class Hud {
  constructor(element) {
    this.el = element;
    this.canvas = document.createElement('canvas'); this.canvas.width = 1024; this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.16),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    this.mesh.position.set(0, -0.32, -1.1); this.mesh.rotation.x = -0.28; this.mesh.renderOrder = 1000; this.mesh.visible = false;
    this.last = 0;
  }
  attach(camera) { camera.add(this.mesh); }
  set(lines, vr) {
    const now = performance.now();
    if (now - this.last < 250) return;
    this.last = now;
    if (!vr) { this.el.textContent = lines.join('\n'); this.mesh.visible = false; return; }
    const c = this.ctx;
    c.clearRect(0, 0, 1024, 256);
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, 0, 1024, 256);
    c.fillStyle = '#d8dee8'; c.font = '26px ui-monospace, monospace';
    lines.slice(0, 7).forEach((l, i) => c.fillText(l, 18, 38 + i * 34));
    this.texture.needsUpdate = true; this.mesh.visible = true;
  }
}
