// Medida relativa do custo por frame (SwiftShader no CPU: serve para comparar antes/depois, não dá fps do Quest).
// Uso: npm run dev (noutra janela) e depois node tests/perf.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto((process.argv[2] || 'http://localhost:5190/') + '?');
await page.waitForFunction(() => window.__sarab?.ready(), null, { timeout: 240000 });
const res = await page.evaluate(async () => {
  document.getElementById('overlay').hidden = true;
  const S = window.__sarab, gl = S.renderer.getContext(), px = new Uint8Array(4), out = {};
  for (const [t, yaw] of [[60, 0], [130, 0.6], [200, -0.6], [280, 0.6], [360, 0]]) {
    S.renderAt(t, { yaw, frames: 3 }); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const N = 12, t0 = performance.now();
    for (let i = 0; i < N; ++i) { S.renderAt(t, { yaw }); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    out[t] = { ms: +((performance.now() - t0) / N).toFixed(1), ...S.world.stats() };
  }
  return out;
});
console.log(JSON.stringify(res));
await browser.close();
