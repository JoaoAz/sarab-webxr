// Teste do modo VR com o emulador IWER (Quest 3): entra na sessão, confirma a colocação da cabeça à altura
// dos olhos, roda a cabeça devagar (não deve ativar o olhar) e depressa (deve), e verifica o registo com
// tempos XR. Uso: npm run dev (noutra janela) e depois node tests/vr.mjs [url]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const base = process.argv[2] || 'http://localhost:5190/';
const out = new URL('./out/', import.meta.url).pathname; fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(base + '?debug&iwer&relogio&vrscale=0.4&t=100');
await page.waitForFunction(() => window.__sarab?.ready() && !document.getElementById('vr').hidden, null, { timeout: 240000 });
// A cabeça começa fora do centro e virada 40° para a esquerda: a colocação tem de a pôr no caminho, virada para −z.
await page.evaluate(() => { const d = window.__xrDevice; d.position.set(0.3, 1.1, 0.2); d.quaternion.set(0, Math.sin(0.35), 0, Math.cos(0.35)); });
await page.click('#vr');
await page.waitForFunction(() => window.__sarab.rig.calibrated, null, { timeout: 60000 });
const sample = () => page.evaluate(() => { const s = window.__sarab, h = s.rig.head(true); return { eye: h.eye.map((v) => +v.toFixed(3)), fwd: h.forward.map((v) => +v.toFixed(3)), active: s.gaze.pointing, speed: +s.gaze.angularSpeed.toFixed(1), t: +s.audio.heardSeconds().toFixed(2) }; });
const xrCam = () => page.evaluate(() => { const s = window.__sarab, c = s.renderer.xr.getCamera(); const p = new s.THREE.Vector3().setFromMatrixPosition(c.matrixWorld); return { cam: p.toArray().map((v) => +v.toFixed(2)), t: +s.audio.heardSeconds().toFixed(2) }; });
const EYE = await page.evaluate(() => window.__sarab.timeline.eyeHeight);
const start = await sample();
await page.waitForTimeout(600); const cam0 = await xrCam(); await page.waitForTimeout(2000); const cam1 = await xrCam();
console.log('câmara XR desenhada:', JSON.stringify(cam0), '→', JSON.stringify(cam1));
console.log('ao entrar:', JSON.stringify(start));
const turn = async (degPerSecond, seconds) => {
  const steps = Math.round(seconds * 10);
  for (let i = 0; i < steps; ++i) {
    await page.evaluate((d) => { const dev = window.__xrDevice, q = dev.quaternion; const a = Math.atan2(q.y, q.w) * 2 + d * Math.PI / 180; dev.quaternion.set(0, Math.sin(a / 2), 0, Math.cos(a / 2)); }, degPerSecond / 10);
    await page.waitForTimeout(100);
  }
  return sample();
};
const slow = await turn(2, 2);
console.log('a rodar a 2°/s:', JSON.stringify(slow));
const fast = await turn(40, 1.5);
console.log('a rodar a 40°/s:', JSON.stringify(fast));
await page.waitForTimeout(500);
await page.screenshot({ path: out + 'vr-iwer.png' });
const log = await page.evaluate(() => {
  const lines = window.__sarab.log.lines.map((l) => JSON.parse(l));
  const xrFrames = lines.filter((l) => l.type === 'frame' && l.xr !== null);
  return { xrFrames: xrFrames.length, firstXR: xrFrames[0], events: [...new Set(lines.map((l) => l.type))], phases: lines.filter((l) => l.type === 'phase').map((l) => l.phase) };
});
console.log('registo:', JSON.stringify(log));
await page.evaluate(() => window.__sarab.freeze());
await browser.close();
const camOk = Math.abs(cam0.cam[1] - EYE) < 0.1 && cam1.cam[2] < cam0.cam[2] - 1 && cam1.t > cam0.t + 1;
if (!camOk) console.log('A câmara XR não está no dolly ou não avança');
const ok = camOk && Math.abs(start.eye[1] - EYE) < 0.05 && Math.abs(start.eye[0]) < 0.05 && start.fwd[2] < -0.99 && !slow.active && fast.active && log.xrFrames > 3 && errors.length === 0;
if (errors.length) console.log('ERROS:\n' + errors.join('\n'));
console.log(ok ? 'OK' : 'FALHOU');
process.exit(ok ? 0 : 1);
