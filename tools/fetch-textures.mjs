// Descarrega uma textura CC0 de areia do Poly Haven para public/textures/sand/ (albedo.jpg + normal.jpg).
// Uso:  node tools/fetch-textures.mjs            (escolhe uma textura da categoria «sand»)
//       node tools/fetch-textures.mjs coast_sand_01 2k   (escolhe a textura e a resolução)
// Sem estes ficheiros a areia continua procedimental; com eles mistura-se a textura por cima.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'textures', 'sand');
const API = 'https://api.polyhaven.com';
const UA = { 'User-Agent': 'sarab-webxr-fetch-textures' };
const [wanted, res = '2k'] = process.argv.slice(2);
const PREFERRED = ['coast_sand_01', 'coast_sand_02', 'aerial_beach_01', 'sand_01', 'gravelly_sand', 'aerial_sand'];

async function json(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

async function pick() {
  if (wanted) return wanted;
  const list = await json(`${API}/assets?type=textures&categories=sand`);
  const slugs = Object.keys(list);
  if (!slugs.length) throw new Error('o Poly Haven não devolveu texturas de areia');
  return PREFERRED.find((s) => slugs.includes(s)) ?? slugs.sort((a, b) => (list[b].download_count ?? 0) - (list[a].download_count ?? 0))[0];
}

const slug = await pick();
const files = await json(`${API}/files/${slug}`);
const url = (map) => files[map]?.[res]?.jpg?.url ?? files[map]?.['1k']?.jpg?.url;
const albedo = url('Diffuse'), normal = url('nor_gl');
if (!albedo || !normal) throw new Error(`${slug} não tem Diffuse/nor_gl em jpg`);
await mkdir(out, { recursive: true });
for (const [name, u] of [['albedo.jpg', albedo], ['normal.jpg', normal]]) {
  const r = await fetch(u, { headers: UA });
  if (!r.ok) throw new Error(`${u}: ${r.status}`);
  await writeFile(join(out, name), Buffer.from(await r.arrayBuffer()));
  console.log(`${name} ← ${u}`);
}
await writeFile(join(out, 'FONTE.txt'), `Poly Haven (CC0): https://polyhaven.com/a/${slug} (${res})\n`);
console.log(`Pronto: ${slug} em public/textures/sand/. Recarregar a página.`);
