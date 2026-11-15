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

// Contador de tempo da viagem (mm:ss e fase), para se poder dizer «aos 02:35 muda isto». Liga e desliga com a
// tecla T no PC e com qualquer botão do comando no Quest; ?relogio abre já ligado. A escolha fica guardada.
// No PC é texto em cima ao centro; em VR é um painel pequeno preso à cabeça, em baixo.
export class Clock {
  constructor(element, startOn = false) {
    this.el = element;
    let saved = null;
    try { saved = localStorage.getItem('sarab-relogio'); } catch { /* sem armazenamento */ }
    this.on = startOn || saved === '1';
    this.canvas = document.createElement('canvas'); this.canvas.width = 512; this.canvas.height = 128;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.065),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    this.mesh.position.set(0, -0.2, -1.0); this.mesh.rotation.x = -0.2; this.mesh.renderOrder = 1001; this.mesh.visible = false;
    this.text = ''; this.pressed = true; this.flashUntil = 0; this.stickNext = 0; this.stickHeld = false;   // true: um botão ainda carregado ao entrar em VR não conta
  }
  attach(camera) { camera.add(this.mesh); }
  toggle() {
    this.on = !this.on; this.text = '';
    try { localStorage.setItem('sarab-relogio', this.on ? '1' : '0'); } catch { /* sem armazenamento */ }
    return this.on;
  }
  // Botões dos comandos (gatilho, punho, A/B/X/Y; o clique do manípulo não conta): liga ou desliga ao carregar. Devolve true se mudou.
  pollButtons(session) {
    let any = false;
    for (const src of session?.inputSources ?? []) (src.gamepad?.buttons ?? []).forEach((b, i) => { if (b.pressed && i !== 2 && i !== 3) any = true; });
    const changed = any && !this.pressed;
    this.pressed = any;
    if (changed) this.toggle();
    return changed;
  }
  // Mostra o contador durante uns segundos mesmo desligado (depois de um salto no tempo).
  flash(seconds = 3) { this.flashUntil = performance.now() + seconds * 1000; }
  // Manípulos dos comandos: devolve [±1, 0] (esquerda/direita), [0, ±1] (baixo/cima) ou null. Um empurrão dá um
  // passo; mantido, repete de 0,4 em 0,4 s.
  pollStick(session, now) {
    let x = 0, y = 0;
    for (const src of session?.inputSources ?? []) {
      const a = src.gamepad?.axes; if (!a || a.length < 4) continue;
      if (Math.abs(a[2]) > Math.abs(x)) x = a[2];
      if (Math.abs(a[3]) > Math.abs(y)) y = a[3];
    }
    const pushed = Math.max(Math.abs(x), Math.abs(y)) > 0.6;
    if (!pushed) { this.stickHeld = false; return null; }
    if (this.stickHeld && now < this.stickNext) return null;
    this.stickNext = now + (this.stickHeld ? 0.4 : 0.6); this.stickHeld = true;
    return Math.abs(x) >= Math.abs(y) ? [Math.sign(x), 0] : [0, -Math.sign(y)];
  }
  static format(t) { const s = Math.max(0, Math.floor(t)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
  set(t, phase, vr) {
    const show = this.on || performance.now() < this.flashUntil;
    this.el.hidden = !show || vr; this.mesh.visible = show && vr;
    if (!show) return;
    const text = Clock.format(t) + ' · ' + phase, key = text + (vr ? '|vr' : '|pc');
    if (key === this.text) return;
    this.text = key;
    if (!vr) { this.el.textContent = text; return; }
    const c = this.ctx;
    c.clearRect(0, 0, 512, 128);
    c.fillStyle = 'rgba(0,0,0,0.5)'; c.beginPath(); c.roundRect(0, 0, 512, 128, 28); c.fill();
    c.textBaseline = 'middle';
    c.fillStyle = '#f0e6d4'; c.font = '600 72px ui-monospace, monospace'; c.fillText(Clock.format(t), 28, 68);
    c.fillStyle = '#b8ad9a'; c.font = '34px ui-monospace, monospace'; c.fillText(phase, 262, 70);
    this.texture.needsUpdate = true;
  }
}
