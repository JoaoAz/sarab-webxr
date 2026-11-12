import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import fs from 'node:fs';
import path from 'node:path';

// Recebe os registos de sessão (JSONL) que o browser envia para POST /__session-log e guarda-os em
// sessions/. Assim o registo feito no Quest chega ao PC sem descarregar ficheiros no óculos.
function sessionLogSink() {
  const handler = (req, res, next) => {
    if (req.method !== 'POST' || !req.url.startsWith('/__session-log')) return next();
    const name = (new URL(req.url, 'http://x').searchParams.get('name') || `sessao-${Date.now()}`).replace(/[^\w.-]/g, '_');
    const dir = path.resolve('sessions');
    fs.mkdirSync(dir, { recursive: true });
    const out = fs.createWriteStream(path.join(dir, name.endsWith('.jsonl') ? name : name + '.jsonl'), { flags: 'a' });
    req.pipe(out);
    req.on('end', () => { res.statusCode = 204; res.end(); });
  };
  return {
    name: 'sarab-session-log',
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}

// Modo «quest» (npm run quest / Iniciar-VR.cmd): HTTPS com certificado local e aberto à rede, porque o browser do
// Quest só deixa entrar em WebXR em HTTPS. O browser avisa do certificado na primeira vez: «Avançadas» → continuar.
export default defineConfig(({ mode }) => {
  const quest = mode === 'quest';
  return {
    base: './',
    plugins: [sessionLogSink(), ...(quest ? [basicSsl({ name: 'sarab' })] : [])],
    server: quest ? { host: true, port: 5443 } : { host: 'localhost', port: 5190 },
    preview: quest ? { host: true, port: 5443 } : { host: 'localhost', port: 5191 },
    build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  };
});
