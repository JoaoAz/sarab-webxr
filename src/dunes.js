// Porta em JS de duneHeight (shaderlib.js DUNES), para pousar objetos no chão. Tem de ficar igual ao GLSL.
const fract = (x) => x - Math.floor(x);
function hash12(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(hash12(ix, iy), hash12(ix + 1, iy), ux), L(hash12(ix, iy + 1), hash12(ix + 1, iy + 1), ux), uy);
}
function fbm3(x, y) {
  let s = 0, a = 0.5;
  for (let i = 0; i < 3; ++i) { s += a * vnoise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.3; a *= 0.5; }
  return s;
}
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function duneHeight(x, z) {
  const wx = x * 0.0045, wz = z * 0.0045;
  const warpX = fbm3(wx + 3.1, wz + 1.7), warpZ = fbm3(wx + 8.3, wz + 2.9);
  const ux = x * 0.018 + warpX * 2.6, uz = z * 0.018 + warpZ * 2.6;
  let crest = 1 - Math.abs(Math.sin(ux * 0.8 + uz * 0.55));
  crest = Math.pow(crest, 1.7);
  const big = fbm3(x * 0.0025 + 5.0, z * 0.0025 + 1.0);
  const h = 17 * crest * (0.35 + big) + 10 * big;
  const corridor = smoothstep(5, 32, Math.abs(x));
  const near = 0.3 * (vnoise(x * 0.07, z * 0.07) - 0.5) + 0.3 * (big - 0.5);
  return near + (h - 3 - near) * corridor;
}
