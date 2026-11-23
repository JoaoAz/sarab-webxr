// Pedaços de GLSL partilhados pelos materiais da Sarāb: ruído, nevoeiro de altura, luz da fase e o olhar
// (u_point, u_respond, u_trail). Literais float em todos os construtores (lição ANGLE do cubo-webxr).
import * as THREE from 'three';

// Uniforms comuns, atualizados uma vez por frame pelo World e partilhados por referência por todos os materiais.
export function makeShared() {
  return {
    uTime: { value: 0 },                       // tempo da faixa (s)
    uRealTime: { value: 0 },                   // tempo real (s), para o vento e o cintilar
    uCameraPos: { value: new THREE.Vector3() },
    uLightDir: { value: new THREE.Vector3(0, 1, 0) },
    uLightColor: { value: new THREE.Color() },
    uAmbientSky: { value: new THREE.Color() },
    uAmbientGround: { value: new THREE.Color() },
    uFogColor: { value: new THREE.Color() },
    uFogDensity: { value: 0.01 },
    uFogFalloff: { value: 0.08 },
    uLocalLight: { value: new THREE.Vector4(0, -1000, 0, 0) },   // luz que vem da estrutura: posição + intensidade
    uLocalColor: { value: new THREE.Color(1, 0.9, 0.75) },
    uDustTint: { value: new THREE.Color(0.5, 0.45, 0.4) },      // cor da areia da fase (pó acumulado na pedra)
    uWind: { value: new THREE.Vector3() },     // deslocamento acumulado do vento (m): direção e velocidade seguem a música
    uFlow: { value: new THREE.Vector4(1, 0, 1, 0) },   // x: densidade (×), y: agitação (0..1), z: subida acumulada (m), w: livre
    uNoise: { value: noiseTexture() },         // rede de valores ao acaso para o ruído barato (TNOISE)
    uBeat: { value: 0 },                       // pulso visual (0..1, < 3 Hz)
    uBass: { value: 0 },                       // nível atual dos graves (0..1)
    uFade: { value: 1 },                       // fade final para preto (0..1)
    uLevitate: { value: 0 },                   // levitação das pedras: segundos desde o início (0 = no chão)
    uLevitateCfg: { value: new THREE.Vector3(15, 30, 1) },    // altura média (m), tempo de subida (s), rotação (×)
    uLevitateTiming: { value: new THREE.Vector2(20, 40) },    // x: arranque (ramp s), y: espalhamento (spread s)
    uFloat: { value: 1 },                      // quanto flutuam as pedras levitadas (drift)
    uGrade: { value: new THREE.Vector4(0, 0, 0, 0) },         // x: preto e branco, y: contraste, z: vermelho (0..1)
    uTube: { value: new THREE.Vector4(0, 900, 0, 1e6) },      // x: negativo (0..1), y: raio (m), z: tempo da faixa
    uTube2: { value: new THREE.Vector4(0, 0, 0, 0) },         // x: túnel ligado, y: sistemas, z: cor falhada, w: sobreposição (1 = só túnel)
    u_point: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    u_respond: { value: Array.from({ length: 17 }, () => new THREE.Vector4()) },
    u_trail: { value: Array.from({ length: 13 }, () => new THREE.Vector4()) },
  };
}

// Rede 256×256 de valores ao acaso (semente fixa). Com filtro linear e a coordenada já suavizada, uma só
// leitura dá o mesmo ruído de valor do vnoise, que custa quatro hashes.
function noiseTexture() {
  const n = 256, data = new Uint8Array(n * n);
  let s = 20261112;
  for (let i = 0; i < data.length; ++i) { s = (s * 16807) % 2147483647; data[i] = s & 255; }
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

// Ruído por textura, só para fragmentos e só para cor e máscaras (a interpolação da placa tem 8 bits: chega
// para cor, não chega para relevo, que continua a usar o vnoise exato).
export const TNOISE = /* glsl */ `
uniform sampler2D uNoise;
float tnoise(vec2 p) { vec2 i = floor(p), f = fract(p); return texture2D(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0).r; }
float tfbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; ++i) { s += a * tnoise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return s; }
float tfbm3n(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; ++i) { s += a * tnoise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return s * 1.0714; }
float tfbm2n(vec2 p) { return (0.5 * tnoise(p) + 0.25 * tnoise(p * 2.03 + vec2(17.1, 9.3))) * 1.25; }
`;

export const NOISE = /* glsl */ `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; ++i) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return s; }
// Versões curtas (2 e 3 oitavas, com a mesma amplitude da fbm) para máscaras largas onde as oitavas finas não se veem.
float fbm2n(vec2 p) { return (0.5 * vnoise(p) + 0.25 * vnoise(p * 2.03 + vec2(17.1, 9.3))) * 1.25; }
float fbm3n(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; ++i) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return s * 1.0714; }
float fbm3(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; ++i) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return s; }
// Voronoi: distância à aresta mais próxima (para fendas e veios naturais).
float voronoiEdge(vec2 p) {
  vec2 n = floor(p), f = fract(p), mg = vec2(0.0), mr = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; ++j) for (int i = -1; i <= 1; ++i) {
    vec2 g = vec2(float(i), float(j)), o = hash22(n + g), r = g + o - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0;
  for (int j = -2; j <= 2; ++j) for (int i = -2; i <= 2; ++i) {
    vec2 g = mg + vec2(float(i), float(j)), o = hash22(n + g), r = g + o - f;
    if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  return md;
}
`;

// Altura das dunas (m) no ponto xz do mundo. O caminho do dolly (x ≈ 0) é um vale quase plano.
export const DUNES = /* glsl */ `
float duneHeight(vec2 xz) {
  vec2 w = xz * 0.0045;
  vec2 warp = vec2(fbm3(w + vec2(3.1, 1.7)), fbm3(w + vec2(8.3, 2.9)));
  vec2 u = xz * 0.018 + warp * 2.6;
  float crest = 1.0 - abs(sin(u.x * 0.8 + u.y * 0.55));
  crest = pow(crest, 1.7);
  float big = fbm3(xz * 0.0025 + vec2(5.0, 1.0));
  float h = 17.0 * crest * (0.35 + big) + 10.0 * big;
  float corridor = smoothstep(5.0, 32.0, abs(xz.x));
  float near = 0.3 * (vnoise(xz * 0.07) - 0.5) + 0.3 * (big - 0.5);
  return mix(near, h - 3.0, corridor);
}
`;

// Nevoeiro exponencial de altura (densidade cai com a altura), com um pouco da luz do astro dispersa.
export const FOG = /* glsl */ `
uniform vec3 uCameraPos; uniform vec3 uFogColor; uniform float uFogDensity; uniform float uFogFalloff;
uniform vec3 uLightDir; uniform vec3 uLightColor;
float fogAmount(vec3 worldPos) {
  vec3 ray = worldPos - uCameraPos; float dist = length(ray); vec3 dir = ray / max(dist, 1e-4);
  float k = uFogFalloff;
  float h0 = max(uCameraPos.y, -50.0);
  float integral = abs(dir.y) > 1e-3 ? (1.0 - exp(-k * dir.y * dist)) / (k * dir.y) : dist;
  return 1.0 - exp(-uFogDensity * exp(-k * h0) * integral);
}
vec3 applyFog(vec3 col, vec3 worldPos) {
  vec3 dir = normalize(worldPos - uCameraPos);
  float amount = fogAmount(worldPos);
  float sun = pow(max(dot(dir, uLightDir), 0.0), 8.0);
  vec3 fogCol = uFogColor + uLightColor * sun * 0.25;
  return mix(col, fogCol, clamp(amount, 0.0, 1.0));
}
`;

// O olhar: cone de ~10° a partir dos olhos (u_point), memória de 1,5 s (u_trail) e perfil (u_respond).
export const GAZE = /* glsl */ `
uniform vec4 u_point[2]; uniform vec4 u_respond[17]; uniform vec4 u_trail[13];
float respond(int family, int property) { int i = family * 8 + property; return u_respond[i / 4][i % 4]; }
float familyPresent(int family) { return respond(family, 7); }
// 0..1: quão dentro do cone do olhar está o ponto (suave na borda).
float coneWeight(vec3 origin, vec3 dir, float coneCos, vec3 p) {
  vec3 d = p - origin; float l = length(d);
  float c = dot(d / max(l, 1e-4), dir);
  return smoothstep(coneCos - 0.012, coneCos + 0.006, c);
}
float gazeAt(vec3 p) { return u_point[0].w * coneWeight(u_point[0].xyz, u_point[1].xyz, u_point[1].w, p); }
// Memória do olhar: as últimas seis amostras, a desvanecer. As origens estão no espaço do mundo, que não
// se mexe com o dolly, por isso não é preciso deslocá-las (b.w guarda os metros andados, só para o registo).
float gazeMemory(vec3 p) {
  float m = 0.0;
  for (int i = 0; i < 6; ++i) {
    vec4 a = u_trail[2 * i], b = u_trail[2 * i + 1];
    if (a.w <= 0.0) continue;
    m = max(m, a.w * coneWeight(a.xyz, b.xyz, u_trail[12].x, p));
  }
  return m;
}
float gazeTouch(vec3 p) { return max(gazeAt(p), 0.6 * gazeMemory(p)); }
`;

// Relevo por fragmento a partir de uma altura h (m), com derivadas de ecrã (perturbNormalArb do three.js):
// dá poros, grão e ondulações sem geometria nem texturas.
export const BUMP = /* glsl */ `
vec3 bumpNormal(vec3 pos, vec3 n, float h, float strength) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  vec3 b = abs(det) * n - strength * grad;
  float l2 = dot(b, b);
  return l2 > 1e-20 ? b * inversesqrt(l2) : n;
}
// Quanto detalhe cabe num pixel a esta escala (1 = nítido, 0 = mais fino do que o pixel): evita cintilação.
float detailFade(vec2 uv, float freq) { vec2 w = fwidth(uv) * freq; return 1.0 - smoothstep(0.12, 0.45, max(w.x, w.y)); }
`;

// Levitação escalonada: cada pedra arranca à sua hora por manchas irregulares do terreno e tamanho.
export const LEVITATE = /* glsl */ `
uniform float uLevitate; uniform vec3 uLevitateCfg; uniform vec2 uLevitateTiming; uniform float uFloat;
float levitateTime(vec2 xz, float size01, float seed) {
  float e = uLevitate;
  if (e <= 0.0) return 0.0;
  float wave = 0.6 * vnoise(xz * 0.03 + 3.7) + 0.4 * vnoise(xz * 0.11 + 11.3);
  float order = clamp((0.46 * size01 + 0.36 * wave + 0.18 * seed - 0.12) / 0.74, 0.0, 1.0);
  float d = e - uLevitateTiming.y * order;
  if (d <= 0.0) return 0.0;
  float r = max(uLevitateTiming.x * (0.6 + 0.7 * fract(seed * 5.3)), 0.01);
  return d < r ? d * d / (2.0 * r) : d - 0.5 * r;
}
`;

// O final: o deserto era uma simulação e falha até só ficar o túnel tecnológico.
// Parte segura para vertex shaders (sem gl_FragCoord).
export const TUBE_VERT_COMMON = /* glsl */ `
uniform vec4 uTube;
uniform vec4 uTube2;
const float kDeckW = 45.0;
const float kPitH = 3.2;
const vec3 kTunnelFog = vec3(0.0);
vec3 tunnelPos(vec3 p) {
  float R = uTube.y, th = p.x / R, h = sin(0.5 * th);
  return vec3((R - p.y) * sin(th), 2.0 * R * h * h + p.y * cos(th), p.z);
}
`;
export const TUBE_COMMON = /* glsl */ `
${TUBE_VERT_COMMON}
float simFail(vec3 worldPos) { return step(0.999, uTube2.w); }
vec3 glitchColour(vec3 col, vec3 worldPos) {
  float k = uTube2.z;
  if (k > 0.0) {
    float l = dot(col, vec3(0.3, 0.59, 0.11));
    vec3 grey = vec3(l) * vec3(0.82, 0.9, 1.05) * 1.15;
    col = mix(col, grey, k);
  }
  if (uTube.x > 0.0) col = mix(col, clamp(vec3(0.11) - (col - 0.02) * 4.0, vec3(0.0), vec3(0.2)), uTube.x);
  return col;
}
// Dupla exposição em WebGL2 (substitui gl_SampleMask do Vulkan): matriz de Bayer 4×4 em xadrez, complementar entre deserto e túnel.
float bayer4(vec2 px) {
  vec2 p = mod(floor(px), 4.0);
  vec2 lo = mod(p, 2.0), hi = floor(p * 0.5);
  float b2a = abs(lo.x - lo.y) * 2.0 + lo.y;
  float b2b = abs(hi.x - hi.y) * 2.0 + hi.y;
  return (b2a * 4.0 + b2b + 0.5) / 16.0;
}
bool ghostDiscard(bool desert) {
  float w = uTube2.w;
  if (desert) return w >= 0.999 || (w > 0.001 && bayer4(gl_FragCoord.xy) < w);
  return w <= 0.001 || (w < 0.999 && bayer4(gl_FragCoord.xy) >= w);
}
`;

export const TUBE_FOG = /* glsl */ `
vec3 tunnelFog(vec3 col, vec3 realPos) {
  float dist = length(realPos - uCameraPos);
  float f = 1.0 - exp(-0.0006 * dist);
  float far = smoothstep(2600.0, 6100.0, abs(realPos.z - uCameraPos.z));
  return mix(col, kTunnelFog, max(f, far * far * (3.0 - 2.0 * far)));
}
`;

// Tom da imagem toda (timeline.json «grade»): preto e branco na cúpula, vermelho nos Arcos.
export const GRADE = /* glsl */ `
uniform vec4 uGrade;
vec3 applyGrade(vec3 color) {
  if (uGrade.x + uGrade.y + uGrade.z > 0.001) {
    float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(color, vec3(lum), uGrade.x);
    vec3 p = sqrt(max(color, vec3(0.0)));
    const float pivot = 0.38;
    vec3 lo = pivot * pow(p / pivot, vec3(1.0 + 1.6 * uGrade.y));
    vec3 hi = 1.0 - (1.0 - pivot) * pow(max(1.0 - p, vec3(0.0)) / (1.0 - pivot), vec3(1.0 + 1.6 * uGrade.y));
    p = mix(lo, hi, step(pivot, p));
    color = p * p;
    float l2 = dot(color, vec3(0.2126, 0.7152, 0.0722));
    vec3 red = mix(vec3(0.42, 0.04, 0.03), vec3(1.0, 0.42, 0.22), clamp(sqrt(max(l2, 0.0)) * 1.25, 0.0, 1.0)) * l2 * 2.1;
    color = mix(color, red, uGrade.z);
  }
  return clamp(color, 0.0, 1.0);
}
`;
export const GRADE_END = /* glsl */ `
  #include <tonemapping_fragment>
  gl_FragColor.rgb = applyGrade(gl_FragColor.rgb);
  #include <colorspace_fragment>
`;

// Pedra erodida procedimental: cor com manchas e estratos, poros, fissuras, grão fino, arestas gastas e pó
// de areia acumulado nas faces viradas para cima e junto ao chão. Projeção pelo eixo dominante do normal.
export const ROCK = /* glsl */ `
uniform vec3 uDustTint;
struct RockSample { vec3 albedo; vec3 n; float cavity; };
RockSample rockSurface(vec3 p, vec3 n, vec3 base, float ground) {
  vec3 an = abs(n);
  vec2 uv = an.y > max(an.x, an.z) ? p.xz : (an.x > an.z ? p.zy : p.xy);
  float f1 = detailFade(uv, 12.0), f2 = detailFade(uv, 45.0), f3 = detailFade(uv, 140.0);
  float macro = fbm(uv * 0.18 + 3.0);
  float strata = sin(p.y * 2.3 + fbm(uv * 0.35) * 3.5) * 0.5 + 0.5;
  // Poros: células pequenas escavadas.
  vec2 pc = uv * 7.0; vec2 cell = floor(pc); vec2 off = hash22(cell);
  float pit = (1.0 - smoothstep(0.03, 0.06 + 0.14 * hash12(cell + 2.0), length(fract(pc) - off))) * step(0.8, hash12(cell + 9.0)) * smoothstep(0.3, 0.6, vnoise(uv * 0.8)) * f1;
  float crack = (1.0 - smoothstep(0.0, 0.03, voronoiEdge(uv * 0.9 + fbm(uv * 0.6) * 1.4))) * smoothstep(0.55, 0.8, fbm(uv * 0.25 + 7.0)) * (0.4 + 0.6 * vnoise(uv * 2.0));
  float grain = (vnoise(uv * 45.0) - 0.5) * f2 + (vnoise(uv * 140.0) - 0.5) * 0.6 * f3;
  float h = 0.035 * fbm(uv * 1.6) + 0.012 * (vnoise(uv * 12.0) - 0.5) * f1 + 0.003 * grain - 0.012 * pit - 0.02 * crack;
  vec3 nn = bumpNormal(p, n, h, 1.0);
  vec3 col = base * (0.62 + 0.55 * macro) * (0.88 + 0.16 * strata) * (1.0 + 0.35 * grain);
  col = mix(col, col * vec3(1.08, 0.98, 0.88), smoothstep(0.55, 0.8, fbm(uv * 0.5 + 11.0)));   // manchas de óxido
  float cavity = clamp(pit * 0.8 + crack * 0.9, 0.0, 1.0);
  col *= 1.0 - 0.6 * cavity;
  // Pó: nas faces para cima, nas cavidades e nos primeiros metros acima do chão.
  float dust = smoothstep(0.35, 0.9, nn.y) * 0.75 + (1.0 - smoothstep(0.0, 1.6, ground)) * 0.55 * (0.6 + 0.4 * fbm(uv * 2.0));
  dust = clamp(dust + cavity * 0.25 * step(0.0, n.y), 0.0, 1.0) * (0.7 + 0.3 * vnoise(uv * 6.0));
  col = mix(col, uDustTint * (0.75 + 0.4 * grain), dust * 0.8);
  RockSample r; r.albedo = col; r.n = nn; r.cavity = cavity;
  return r;
}
`;

// Família → índice (igual a gaze.js FAMILIES) e propriedade → índice (PROPERTIES).
export const FAMILY_DEFINES = /* glsl */ `
#define FAM_MONOLITOS 0
#define FAM_MURALHA 1
#define FAM_AREIA 2
#define FAM_BRUMA 3
#define FAM_ONDAS 4
#define FAM_BRASAS 5
#define FAM_PORTOES 6
#define FAM_ASTROS 7
#define PR_LIGHT 0
#define PR_LEVITATE 1
#define PR_GROW 2
#define PR_STRETCH 3
#define PR_ROTATE 4
#define PR_PART 5
#define PR_WIDEN 6
`;

export const LIGHTING = /* glsl */ `
uniform vec3 uAmbientSky; uniform vec3 uAmbientGround; uniform vec4 uLocalLight; uniform vec3 uLocalColor;
vec3 lightTerm(vec3 n, vec3 albedo, float wrap) {
  float ndl = max((dot(n, uLightDir) + wrap) / (1.0 + wrap), 0.0);
  vec3 amb = mix(uAmbientGround, uAmbientSky, n.y * 0.5 + 0.5);
  return albedo * (uLightColor * ndl + amb);
}
// Luz pontual da estrutura (o portal, mais tarde as fendas e o anel de brasas), com queda quadrática suave.
vec3 localLight(vec3 p, vec3 n, vec3 albedo) {
  if (uLocalLight.w <= 0.0) return vec3(0.0);
  vec3 d = uLocalLight.xyz - p; float l2 = dot(d, d);
  float ndl = max(dot(n, d * inversesqrt(l2)), 0.0);
  return albedo * uLocalColor * uLocalLight.w * ndl / (1.0 + l2 * 0.05);
}
vec3 lightAt(vec3 p, vec3 n, vec3 albedo, float wrap) { return lightTerm(n, albedo, wrap) + localLight(p, n, albedo); }
`;

// Copia os valores do Gaze (Float32Array) para os uniforms vec4 partilhados.
export function writeGazeUniforms(shared, gaze) {
  const p = gaze.u_point, r = gaze.u_respond, t = gaze.u_trail;
  shared.u_point.value[0].set(p[0], p[1], p[2], p[3]);
  shared.u_point.value[1].set(p[4], p[5], p[6], p[7]);
  for (let i = 0; i < 17; ++i) shared.u_respond.value[i].set(r[4 * i], r[4 * i + 1], r[4 * i + 2], r[4 * i + 3]);
  for (let i = 0; i < 12; ++i) shared.u_trail.value[i].set(t[4 * i], t[4 * i + 1], t[4 * i + 2], t[4 * i + 3]);
  shared.u_trail.value[12].set(t[48], 0, 0, 0);
}
