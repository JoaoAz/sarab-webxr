// Registo de sessão em JSONL, no espírito do --record-session do Prismatic: uma linha por frame com a pose
// da cabeça, e uma linha por acontecimento (olhar, ataques dos graves, fases, reações mostradas).
// Cada linha leva o tempo da faixa (t, s) e, em VR, o tempo do frame XR (xr, ms, o DOMHighResTimeStamp
// que o WebXR passa ao requestAnimationFrame da sessão).
// Envio: de 5 em 5 s para POST /__session-log (o servidor do Vite guarda em sessions/). Sem servidor
// (por exemplo numa versão publicada), fica tudo em memória e pode ser descarregado no fim (tecla L).
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

export class SessionLog {
  constructor({ enabled = true, meta = {} } = {}) {
    this.enabled = enabled;
    this.lines = []; this.pending = []; this.sent = 0;
    this.name = `sarab-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
    this.remote = true;
    this.counts = { frame: 0, event: 0 };
    this.write({ type: 'session', version: 1, started: new Date().toISOString(), userAgent: navigator.userAgent, ...meta });
    this.timer = enabled ? setInterval(() => this.flush(), 5000) : 0;
    addEventListener('pagehide', () => this.flush(true));
  }
  write(obj) {
    if (!this.enabled) return;
    const line = JSON.stringify(obj);
    this.lines.push(line); this.pending.push(line);
  }
  // Pose por frame. position: metros no mundo; quaternion: [x, y, z, w]; xrTime: ms ou null.
  frame(t, xrTime, position, quaternion, extra) {
    ++this.counts.frame;
    this.write({ type: 'frame', t: round(t), xr: xrTime == null ? null : round(xrTime, 2),
      p: position.map((v) => round(v)), q: quaternion.map((v) => round(v, 5)), ...extra });
  }
  event(type, t, xrTime, data = {}) {
    ++this.counts.event;
    this.write({ type, t: round(t), xr: xrTime == null ? null : round(xrTime, 2), ...data });
  }
  async flush(final = false) {
    if (!this.enabled || !this.remote || !this.pending.length) return;
    const body = this.pending.join('\n') + '\n';
    this.pending = [];
    const url = `__session-log?name=${encodeURIComponent(this.name)}`;
    try {
      if (final && navigator.sendBeacon) { navigator.sendBeacon(url, body); return; }
      const r = await fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/x-ndjson' } });
      if (!r.ok) throw new Error(String(r.status));
      this.sent += body.length;
    } catch {
      // Sem servidor de registo: deixar de tentar e guardar só em memória.
      this.remote = false;
    }
  }
  download() {
    const blob = new Blob([this.lines.join('\n') + '\n'], { type: 'application/x-ndjson' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: this.name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  describe() { return `${this.counts.frame} frames · ${this.counts.event} eventos · ${this.remote ? 'a enviar' : 'só em memória'}`; }
}
