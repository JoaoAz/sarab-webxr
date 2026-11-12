// Sessão WebXR (immersive-vr) no Quest. O prysmatic-journey tinha um apresentador próprio porque desenhava
// com as matrizes do renderer C++ (mão esquerda, cm); a Sarāb usa cenas three.js normais, por isso usa o
// WebXRManager do three.js, que já trata das matrizes por olho, do framebuffer e do relógio dos frames.
// Fica aqui o que é da Sarāb: espaço «local» (sentado), escala do framebuffer e foveação.
export class XR {
  constructor(renderer) { this.renderer = renderer; this.session = null; this.space = null; }
  static async supported() {
    try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); } catch { return false; }
  }
  // scale: fração da resolução recomendada pelo óculos (0,4 a 1).
  async enter({ scale = 0.8, foveation = 1, onEnd, onReset } = {}) {
    const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local'], optionalFeatures: ['hand-tracking'] });
    const xr = this.renderer.xr;
    xr.enabled = true;
    xr.setReferenceSpaceType('local');
    xr.setFramebufferScaleFactor(scale);
    await xr.setSession(session);
    xr.setFoveation(foveation);
    this.session = session;
    this.space = xr.getReferenceSpace();
    this.space?.addEventListener?.('reset', () => onReset?.());
    session.addEventListener('end', () => { this.session = null; xr.enabled = false; onEnd?.(); });
    return session;
  }
  end() { return this.session?.end(); }
}
