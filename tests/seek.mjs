// Teste de andar no tempo: no PC com as teclas (sem ?debug) e em VR (emulador IWER) com o manípulo do comando.
// Uso: npm run dev (noutra janela) e depois node tests/seek.mjs [url]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const base = process.argv[2] || 'http://localhost:5190/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const open = async (query) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + query);
  await page.waitForFunction(() => window.__sarab?.ready(), null, { timeout: 240000 });
  return page;
};
const time = (page) => page.evaluate(() => window.__sarab.audio.graphSeconds());
const res = {};
// PC, sem ?debug.
{
  const page = await open('?t=100');
  await page.click('#start');
  await page.waitForTimeout(1500);
  const a = await time(page); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
  const b = await time(page); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(300);
  const c = await time(page); await page.keyboard.press('PageDown'); await page.waitForTimeout(300);
  const d = await time(page);
  const clock = await page.evaluate(() => ({ hidden: document.getElementById('clock').hidden, text: document.getElementById('clock').textContent }));
  res.pc = { a: +a.toFixed(1), direita: +b.toFixed(1), esquerda2: +c.toFixed(1), faseSeguinte: +d.toFixed(1), clock };
  res.pcOk = b - a > 8 && b - c > 15 && d >= 105 && d < 110 && !clock.hidden;
  await page.close();
}
// VR, manípulo do comando direito.
{
  const page = await open('?iwer&vrscale=0.4&t=100');
  await page.waitForFunction(() => !document.getElementById('vr').hidden, null, { timeout: 60000 });
  await page.click('#vr');
  await page.waitForFunction(() => window.__sarab.rig.calibrated, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const stick = (x, y) => page.evaluate(([x, y]) => window.__xrDevice.controllers.right.updateAxes('thumbstick', x, y), [x, y]);
  const a = await time(page); await stick(1, 0); await page.waitForTimeout(2500); await stick(0, 0); await page.waitForTimeout(2500);
  const b = await time(page); await stick(0, -1); await page.waitForTimeout(2500); await stick(0, 0); await page.waitForTimeout(2500);
  const c = await time(page);
  res.vr = { a: +a.toFixed(1), direita: +b.toFixed(1), cima: +c.toFixed(1) };
  res.vrOk = b - a > 9 && c >= 105 && c > b;
  await page.close();
}
console.log(JSON.stringify(res, null, 1));
if (errors.length) console.log('ERROS:\n' + errors.join('\n'));
await browser.close();
const ok = res.pcOk && res.vrOk && !errors.length;
console.log(ok ? 'OK' : 'FALHOU');
process.exit(ok ? 0 : 1);
