// Grava a faixa provisória em public/audio/sarab-provisoria.ogg (e .wav ao lado, se pedido com --wav), para não
// ter de ser gerada no browser (no Quest demoraria). Precisa do servidor de desenvolvimento a correr (npm run dev),
// do Playwright (npx playwright, com o Chromium) e do ffmpeg no PATH.
// Uso: node tools/render-provisional.mjs [http://localhost:5190/] [--wav]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(execFileSync('npm', ['root', '-g'], { shell: true }).toString().trim() + '/playwright')); }

const url = process.argv.find((a) => a.startsWith('http')) || 'http://localhost:5190/';
const keepWav = process.argv.includes('--wav');
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(url + 'tests/blank.html');
console.log('A gerar 7 min de áudio (pode demorar um minuto)…');
const b64 = await page.evaluate(async () => {
  const { renderProvisional } = await import('/src/provisional.js');
  const { encodeWav } = await import('/src/audio.js');
  const timeline = await (await fetch('/data/timeline.json')).json();
  const buffer = await renderProvisional({ duration: timeline.duration });
  const bytes = new Uint8Array(await encodeWav(buffer).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}, null);
await browser.close();
const wav = new URL('../public/audio/sarab-provisoria.wav', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
fs.writeFileSync(wav, Buffer.from(b64, 'base64'));
const ogg = wav.replace(/\.wav$/, '.ogg');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libopus', '-b:a', '160k', ogg], { stdio: 'inherit' });
if (!keepWav) fs.unlinkSync(wav);
console.log('Gravado:', ogg);
