// Teste de fumo: abre a página com o Chromium do Playwright, espera pelo carregamento (faixa, análise,
// shaders), confirma que não há erros de consola e grava screenshots de vários tempos em tests/out/.
// Uso: npm run dev (noutra janela) e depois node tests/smoke.mjs [url]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
import fs from 'node:fs';

const url = process.argv[2] || 'http://localhost:5190/';
const out = new URL('./out/', import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|GPU stall/.test(m.text())) errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
// Sem rede para o CDN (ex.: numa máquina de CI), servir o three do node_modules no lugar do jsdelivr.
if (process.env.ROUTE_CDN) {
  const root = new URL('../node_modules/three/', import.meta.url).pathname;
  await page.route('https://cdn.jsdelivr.net/npm/three@0.187.0/**', (route) => {
    const file = root + route.request().url().split('three@0.187.0/')[1];
    route.fulfill({ path: file, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
  });
}
await page.goto(url + (url.includes('?') ? '&' : '?') + (process.env.QUERY ?? 'debug'));
await page.waitForFunction(() => window.__sarab?.ready() || /Não foi possível|Could not/.test(document.getElementById('status').textContent), null, { timeout: 240000 });
const status = await page.textContent('#status');
console.log('estado:', status);
const shots = JSON.parse(process.env.SHOTS || '[]');
for (const s of shots) {
  await page.evaluate((s) => { document.getElementById('overlay').hidden = true; return window.__sarab.renderAt(s.t, s); }, s);
  await page.waitForTimeout(50);
  await page.screenshot({ path: `${out}${s.name}.png` });
  console.log('screenshot', s.name);
}
const info = await page.evaluate(() => ({ onsets: window.__sarab.analysis?.onsets.length, first: window.__sarab.analysis?.onsets.slice(0, 12), duration: window.__sarab.audio?.duration }));
console.log(JSON.stringify(info));
if (errors.length) { console.log('ERROS:\n' + errors.join('\n')); }
await browser.close();
process.exit(errors.some((e) => e.startsWith('pageerror') || e.startsWith('error')) ? 1 : 0);
