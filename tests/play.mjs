// Teste de reprodução: carrega, carrega em «Começar» a partir de ?t=, deixa tocar uns segundos, mexe o rato
// para ativar o olhar e confirma que os ataques disparam, que há notas, e que o registo da sessão tem frames,
// ataques e eventos do olhar. Também mede desenhos e triângulos em vários tempos e compara a resposta ao olhar.
// Uso: npm run dev (noutra janela) e depois node tests/play.mjs [url]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }

const base = process.argv[2] || 'http://localhost:5190/';
const out = new URL('./out/', import.meta.url).pathname; fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(180000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(base + '?debug&t=58&scale=0.35');   // resolução baixa: o browser do teste desenha em software
await page.waitForFunction(() => window.__sarab?.ready(), null, { timeout: 240000 });
await page.click('#start');
// Sem pointer lock em headless: simular o olhar ativo como o rato faria.
for (let i = 0; i < 40; ++i) { await page.evaluate(() => { const g = window.__sarab.gaze, r = window.__sarab.rig; r.look.yaw += 0.02; g.moved(performance.now() / 1000); }); await page.waitForTimeout(100); }
await page.waitForTimeout(1500);
const r = await page.evaluate(() => {
  const s = window.__sarab, lines = s.log.lines.map((l) => JSON.parse(l));
  const count = (type) => lines.filter((l) => l.type === type).length;
  return { t: s.audio.heardSeconds(), playing: s.audio.playing, frames: count('frame'), beats: count('beat'), phases: lines.filter((l) => l.type === 'phase').map((l) => l.phase),
    episodes: count('gaze_episode'), actives: count('gaze_active'), reactions: count('gaze_reaction'), hud: document.getElementById('hud').textContent };
});
console.log(JSON.stringify(r, null, 1));
await page.screenshot({ path: out + 'play-hud.png' });
// Resposta ao olhar: mesmo tempo, olhar parado vs. ativo sobre a muralha.
await page.evaluate(() => { window.__sarab.audio.pause(); window.__sarab.freeze(); document.getElementById('overlay').hidden = true; });
const stats = {};
for (const t of [5, 60, 100, 104, 130, 200, 330]) stats[t] = await page.evaluate((t) => ({ ...window.__sarab.renderAt(t), terreno: Math.round(window.__sarab.world.terrain.triangles()) }), t);
console.log('desenhos/triângulos (desktop, uma vista):', JSON.stringify(stats));
await page.evaluate(() => { window.__sarab.gaze.lastMove = -1e9; window.__sarab.renderAt(92, { pitch: 0.18, yaw: 0.25, frames: 3 }); });
await page.screenshot({ path: out + 'gaze-off.png', timeout: 180000 });
await page.evaluate(() => window.__sarab.renderAt(92, { pitch: 0.18, yaw: 0.25, gazeOn: true, frames: 20 }));
await page.screenshot({ path: out + 'gaze-on.png', timeout: 180000 });
if (errors.length) console.log('ERROS:\n' + errors.join('\n'));
await browser.close();
const ok = r.playing && r.beats > 3 && r.frames > 20 && r.actives > 0 && errors.length === 0;
console.log(ok ? 'OK' : 'FALHOU');
process.exit(ok ? 0 : 1);
