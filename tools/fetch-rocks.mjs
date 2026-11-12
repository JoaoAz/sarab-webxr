// Descarrega rochas digitalizadas CC0 do Poly Haven, simplifica-as e grava-as num formato compacto em
// public/models/rocks/ (um .bin por rocha, a textura de cor e um index.json). Sem estes ficheiros, a cena usa
// as formações geradas pelo código.
// Uso:  node tools/fetch-rocks.mjs                       (escolhe até 6 rochas da categoria «rocks»)
//       node tools/fetch-rocks.mjs boulder_01 rock_07   (escolhe as rochas pelo nome do Poly Haven)
// Opções: --tris=9000 (triângulos por rocha depois de simplificar), --res=2k (resolução da textura).
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

// Algumas digitalizações têm a malha cortada em muitas ilhas (costuras de uv) e a simplificação normal pára
// longe do alvo; nesse caso usa-se a simplificação «sloppy», que ignora a topologia, e compactam-se os vértices.
export async function sloppy(g, tris) {
  await MeshoptSimplifier.ready;
  const pos = Float32Array.from(g.attributes.position.array);
  const [index] = MeshoptSimplifier.simplifySloppy(Uint32Array.from(g.index.array), pos, 3, null, Math.floor(tris) * 3, 1);
  const remap = new Map(), keep = [];
  const out = new Uint32Array(index.length);
  for (let i = 0; i < index.length; ++i) {
    let k = remap.get(index[i]);
    if (k === undefined) { k = keep.length; remap.set(index[i], k); keep.push(index[i]); }
    out[i] = k;
  }
  const h = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = g.getAttribute(name); if (!a) continue;
    const n = a.itemSize, arr = new Float32Array(keep.length * n);
    keep.forEach((v, i) => { for (let c = 0; c < n; ++c) arr[i * n + c] = a.array[v * n + c]; });
    h.setAttribute(name, new THREE.BufferAttribute(arr, n));
  }
  h.setIndex(new THREE.BufferAttribute(out, 1));
  return h;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'models', 'rocks');
const API = 'https://api.polyhaven.com';
const UA = { 'User-Agent': 'sarab-webxr-fetch-rocks' };
const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const wanted = args.filter((a) => !a.startsWith('--'));
const TRIS = Number(opt.tris) || 9000, RES = opt.res || '2k';
// Preferência: formas grandes de rocha nua; fora: musgo, neve, molhado, muros, seixos.
const LIKE = /boulder|cliff|rock_face|formation|monolith|outcrop|desert|sandstone|namaqualand|rock_\d/;
const SKIP = /moss|snow|wet|wall|brick|pebble|gravel|path|ground|tile|statue|bust|ruin/;

async function json(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}
async function bytes(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function pick() {
  if (wanted.length) return wanted;
  const list = await json(`${API}/assets?type=models&categories=rocks`);
  const slugs = Object.keys(list).filter((s) => !SKIP.test(s));
  slugs.sort((a, b) => (LIKE.test(b) - LIKE.test(a)) || ((list[b].download_count ?? 0) - (list[a].download_count ?? 0)));
  if (!slugs.length) throw new Error('o Poly Haven não devolveu rochas');
  console.log('Disponíveis:', slugs.join(', '));
  return slugs.slice(0, 6);
}

// glTF → uma BufferGeometry (todas as malhas e primitivas, com as transformações dos nós).
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function accessor(gltf, bins, i) {
  const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], T = COMP[a.componentType], n = SIZE[a.type];
  const buf = bins[v.buffer], off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = v.byteStride ?? 0;
  const out = new (T === Float32Array ? Float32Array : T)(a.count * n);
  if (!stride || stride === n * T.BYTES_PER_ELEMENT) {
    out.set(new T(buf.buffer, buf.byteOffset + off, a.count * n));
  } else {
    for (let k = 0; k < a.count; ++k) out.set(new T(buf.buffer, buf.byteOffset + off + k * stride, n), k * n);
  }
  if (a.normalized && T !== Float32Array) { const f = new Float32Array(out.length), m = T === Uint8Array ? 255 : T === Uint16Array ? 65535 : 1; for (let k = 0; k < out.length; ++k) f[k] = out[k] / m; return f; }
  return out;
}
function geometryOf(gltf, bins) {
  const parts = [];
  const visit = (ni, parent) => {
    const node = gltf.nodes[ni], m = new THREE.Matrix4();
    if (node.matrix) m.fromArray(node.matrix);
    else m.compose(new THREE.Vector3(...(node.translation ?? [0, 0, 0])), new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(node.scale ?? [1, 1, 1])));
    const world = parent.clone().multiply(m);
    if (node.mesh !== undefined) for (const prim of gltf.meshes[node.mesh].primitives) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(accessor(gltf, bins, prim.attributes.POSITION), 3));
      if (prim.attributes.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(accessor(gltf, bins, prim.attributes.NORMAL), 3));
      if (prim.attributes.TEXCOORD_0 !== undefined) g.setAttribute('uv', new THREE.BufferAttribute(accessor(gltf, bins, prim.attributes.TEXCOORD_0), 2));
      if (prim.indices !== undefined) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(accessor(gltf, bins, prim.indices)), 1));
      g.applyMatrix4(world);
      parts.push(g);
    }
    for (const c of node.children ?? []) visit(c, world);
  };
  const scene = gltf.scenes[gltf.scene ?? 0];
  for (const ni of scene.nodes) visit(ni, new THREE.Matrix4());
  if (parts.length === 1) return parts[0];
  // Todas as primitivas com os mesmos atributos e indexadas, para se poderem juntar.
  for (const g of parts) {
    if (!g.index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i), 1));
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
  }
  return mergeGeometries(parts, false);
}

if (process.argv[1]?.endsWith('fetch-rocks.mjs')) await main();
async function main() {
const slugs = await pick();
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const index = [];
for (const slug of slugs) {
  try {
    const files = await json(`${API}/files/${slug}`);
    const entry = files.gltf?.['1k']?.gltf ?? files.gltf?.['2k']?.gltf;
    if (!entry) { console.log(`${slug}: sem glTF, salto`); continue; }
    const gltf = JSON.parse((await bytes(entry.url)).toString('utf8'));
    const inc = entry.include ?? {};
    const bins = [];
    for (const b of gltf.buffers) bins.push(await bytes(inc[b.uri]?.url ?? new URL(b.uri, entry.url).href));
    let g = geometryOf(gltf, bins);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const before = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (before > TRIS) {
      const verts = g.attributes.position.count;
      g = await new SimplifyModifier().modify(g, Math.floor(verts * (1 - TRIS / before)));
      if (g.index.count / 3 > TRIS * 1.4) g = await sloppy(g, TRIS);
    }
    g.computeVertexNormals();
    // Normaliza: base em y = 0, centrado em xz, tamanho máximo 1.
    g.computeBoundingBox();
    const bb = g.boundingBox, c = new THREE.Vector3(); bb.getCenter(c);
    const size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
    g.translate(-c.x, -bb.min.y, -c.z); g.scale(1 / size, 1 / size, 1 / size);
    g.computeBoundingBox();
    const pos = Float32Array.from(g.attributes.position.array), nor = Float32Array.from(g.attributes.normal.array);
    const uv = g.getAttribute('uv') ? Float32Array.from(g.getAttribute('uv').array) : new Float32Array(pos.length / 3 * 2);
    const idx = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
    // Ordem no .bin: posições (3 floats), normais (3), uv (2), índices (uint32).
    const bin = Buffer.concat([pos, nor, uv, idx].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
    await writeFile(join(out, `${slug}.bin`), bin);
    // Textura de cor: a do Poly Haven (Diffuse) na resolução pedida, ou a que vem com o glTF.
    const diff = files.Diffuse?.[RES]?.jpg?.url ?? files.Diffuse?.['1k']?.jpg?.url ?? Object.entries(inc).find(([k]) => /diff/i.test(k))?.[1]?.url;
    if (diff) await writeFile(join(out, `${slug}_diff.jpg`), await bytes(diff));
    const box = g.boundingBox;
    index.push({ slug, verts: pos.length / 3, tris: idx.length / 3, texture: diff ? `${slug}_diff.jpg` : null,
      dims: [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z].map((v) => +v.toFixed(4)) });
    console.log(`${slug}: ${Math.round(before)} → ${idx.length / 3} triângulos`);
  } catch (e) { console.log(`${slug}: falhou (${e.message})`); }
}
if (!index.length) throw new Error('nenhuma rocha descarregada');
await writeFile(join(out, 'index.json'), JSON.stringify({ rocks: index }, null, 1));
await writeFile(join(out, 'FONTE.txt'), index.map((r) => `Poly Haven (CC0): https://polyhaven.com/a/${r.slug}`).join('\n') + '\n');
console.log(`Pronto: ${index.length} rochas em public/models/rocks/. Reinicia o Iniciar-VR.cmd.`);
}
