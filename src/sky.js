// Céu em shader: gradiente por fase, brilho no horizonte, estrelas, lua, planeta ou sol, e bruma no horizonte.
// Infinitamente longe (cúpula que segue a câmara), por isso não tem costuras nem escala errada em estéreo.
// O mesmo material serve o interior do portal com os parâmetros da fase seguinte (ver scenes/portal.js).
import * as THREE from 'three';
import { NOISE, GAZE, FAMILY_DEFINES, TUBE_COMMON, GRADE, GRADE_END } from './shaderlib.js';

export const SKY_FUNCTION = /* glsl */ `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow; uniform float uGlowHeight; uniform float uStars;
uniform vec3 uAstroDir; uniform float uAstroSize; uniform vec3 uAstroColor; uniform float uAstroHalo; uniform vec3 uAstroKind;
uniform vec3 uSecondDir; uniform float uSecondSize; uniform vec3 uSkyFog; uniform float uHaze; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSkyTime;
uniform float uAstroGaze; uniform float uAstroFade; uniform float uAstroVeil;

vec3 discCoords(vec3 dir, vec3 centre, float radiusDeg) {
  vec3 up = abs(centre.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 t = normalize(cross(up, centre)), b = cross(centre, t);
  float c = dot(dir, centre);
  vec2 q = vec2(dot(dir, t), dot(dir, b)) / max(c, 1e-3);
  return vec3(q / tan(radians(radiusDeg) * 0.5), c);
}
// Detalhe fino do disco: cristas (ruído dobrado, com as oitavas rodadas para não se ver a grelha) e crateras.
float ridged(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; ++i) { s += a * (1.0 - abs(2.0 * vnoise(p) - 1.0)); p = mat2(1.6, -1.2, 1.2, 1.6) * p + vec2(7.3, 2.9); a *= 0.5; }
  return s;
}
// x: fundo da cratera (0..1), y: aro iluminado (0..1).
vec2 craters(vec2 p) {
  vec2 n = floor(p), f = fract(p), o = vec2(0.0);
  for (int j = -1; j <= 1; ++j) for (int i = -1; i <= 1; ++i) {
    vec2 g = vec2(float(i), float(j)), c = n + g;
    float h = hash12(c + 13.7);
    if (h < 0.45) continue;
    float r = 0.12 + 0.3 * hash12(c + 3.1), d = length(g + hash22(c) - f) / r;
    o = max(o, vec2(1.0 - smoothstep(0.55, 0.9, d), smoothstep(0.7, 0.95, d) * (1.0 - smoothstep(0.98, 1.2, d))));
  }
  return o;
}
// Um corpo celeste: disco iluminado com textura de ruído, limbo escurecido e halo.
vec3 body(vec3 dir, vec3 centre, float size, float kindMoon, float kindPlanet, float kindSun, vec3 colour, float halo, float gaze, out float cover) {
  cover = 0.0;
  if (size <= 0.0) return vec3(0.0);
  vec3 dc = discCoords(dir, centre, size);
  float r = length(dc.xy);
  // Tamanho de um pixel no disco: evita cintilação nos astros pequenos (sol, lua pequena).
  float aa = clamp(fwidth(r), 1e-4, 0.25);
  float detail = 1.0 - smoothstep(0.004, 0.03, aa);
  float ang = acos(clamp(dot(dir, centre), -1.0, 1.0));
  float haloR = radians(size) * 0.5;
  // Halo largo (e maior quando se olha para o astro: família astros, propriedade grow).
  float grow = 1.0 + 1.5 * gaze;
  float veil = uAstroVeil;
  vec3 col = colour * halo * (0.6 * exp(-ang / (haloR * (2.5 + 2.0 * veil) * grow)) + (0.25 + 0.35 * veil) * exp(-ang / (haloR * (9.0 + 6.0 * veil) * grow)));
  if (dc.z > 0.0 && r < 1.0 + 2.0 * aa) {
    vec3 n = vec3(dc.xy, sqrt(max(0.0, 1.0 - r * r)));
    vec2 uv = dc.xy * 3.0;
    float maria = fbm(uv + 4.0) * 0.6 + mix(0.125, fbm(uv * 3.1), detail) * 0.25;
    float moonAlb = 0.62 + 0.38 * smoothstep(0.35, 0.65, maria) - 0.18 * smoothstep(0.55, 0.75, fbm(uv * 1.7 + 9.0));
    // Num disco grande o ruído largo sozinho parece desfocado: junta-se relevo fino e nítido (só se o disco
    // tiver tamanho para se ver).
    float big = smoothstep(4.0, 9.0, size);
    if (big > 0.0) {
      vec2 c1 = craters(uv * 1.6 + 2.0), c2 = craters(uv * 4.3 + 11.0), c3 = craters(uv * 10.0 + 5.0);
      float pit = max(c1.x, max(c2.x * 0.8, c3.x * 0.6)), ring = max(c1.y, max(c2.y * 0.8, c3.y * 0.6));
      float fine = ridged(uv * 2.2 + 1.0);
      moonAlb = mix(moonAlb, (moonAlb * (0.78 + 0.4 * fine) - 0.14 * pit + 0.12 * ring), big);
    }
    // Planeta: faixas horizontais suaves e um lado em sombra.
    float bands = 0.82 + 0.18 * sin(dc.y * 7.0 + fbm(uv * 0.7) * 3.0);
    // Planeta: turbulência fina ao longo das faixas, para o disco não parecer ampliado.
    if (kindPlanet > 0.5) bands *= 0.86 + 0.26 * ridged(vec2(uv.x * 1.3 + fbm(uv * 1.1) * 1.5, uv.y * 5.0));
    float lit = kindPlanet > 0.5 ? smoothstep(-0.55, 0.65, dot(n, normalize(vec3(-0.45, 0.35, 0.8)))) : 1.0;
    float limb = mix(1.0, pow(n.z, 0.45), 0.85);
    float alb = kindMoon * moonAlb + kindPlanet * bands + kindSun * 6.0;
    vec3 surface = colour * alb * lit * limb * (1.0 + 0.5 * gaze);
    // Atrás da tempestade o planeta fica velado pela poeira.
    surface = mix(surface, uSkyFog * 1.2, uHaze * 0.5 * kindPlanet);
    // Véu de bruma: o disco perde contraste e contorno e fica atrás de fiapos de névoa que passam devagar.
    vec3 glowCol = colour * halo * 0.7 + uSkyFog * 0.6;
    surface = mix(surface, glowCol, veil * 0.4);
    float wisp = smoothstep(0.35, 0.8, fbm(dc.xy * 1.3 + vec2(uSkyTime * 0.015, uSkyTime * 0.004)));
    surface = mix(surface, glowCol * 0.8, veil * 0.55 * wisp);
    float edge = smoothstep(1.0 + aa, min(0.985 - 0.09 * veil, 1.0 - 1.5 * aa), r);
    col = mix(col, surface, edge * (1.0 - 0.25 * veil));
    cover = edge * (1.0 - 0.3 * veil);
  }
  // Faixas de névoa à frente do astro e do halo (no céu, não no disco), mais densas perto do horizonte.
  if (veil > 0.0 && ang < haloR * 14.0) {
    vec2 q = vec2(atan(dir.x, -dir.z) * 5.0 + uSkyTime * 0.01, dir.y * 22.0);
    float band = smoothstep(0.4, 0.85, fbm(q + vec2(0.0, fbm(q * 0.5) * 2.0)));
    col *= 1.0 - veil * 0.45 * band * exp(-ang / (haloR * 5.0));
  }
  return col;
}
vec3 stars(vec3 dir) {
  vec3 p = dir * 260.0;
  vec3 cell = floor(p), f = fract(p);
  float h = hash13(cell);
  if (h < 0.965) return vec3(0.0);
  vec3 c = vec3(hash13(cell + 1.7), hash13(cell + 5.3), hash13(cell + 9.1)) * 0.6 + 0.2;
  float d = length(f - c);
  float twinkle = 0.75 + 0.25 * sin(uSkyTime * (1.5 + 3.0 * h) + h * 40.0);
  float b = smoothstep(0.16, 0.0, d) * pow((h - 0.965) / 0.035, 2.0) * twinkle;
  vec3 tint = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.9, 0.78), hash13(cell + 3.3));
  return tint * b * 2.2;
}
vec3 skyColour(vec3 dir) {
  float y = dir.y;
  float up = clamp(y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.55));
  // Brilho quente junto ao horizonte, mais forte na direção do astro.
  float towards = 0.5 + 0.5 * dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-5), normalize(vec3(uAstroDir.x, 0.0, uAstroDir.z) + 1e-5));
  col += uGlow * exp(-max(y, 0.0) / max(uGlowHeight, 0.01)) * (0.35 + 0.65 * towards) * 0.6;
  float starMask = smoothstep(0.02, 0.25, y) * uStars;
  if (starMask > 0.0) col += stars(dir) * starMask;
  float cover1, cover2;
  vec3 a = body(dir, uAstroDir, uAstroSize, uAstroKind.x, uAstroKind.y, uAstroKind.z, uAstroColor, uAstroHalo, uAstroGaze, cover1);
  vec3 b = body(dir, uSecondDir, uSecondSize, 1.0, 0.0, 0.0, uAstroColor * 0.9, uAstroHalo * 0.6, 0.0, cover2);
  cover1 *= uAstroFade; cover2 *= uAstroFade; a *= uAstroFade; b *= uAstroFade;
  col = col * (1.0 - max(cover1, cover2) * 0.95) + a + b;
  // Bruma no horizonte: as dunas ao longe fundem-se com o céu.
  // Atmosfera densa: a faixa de nevoeiro no horizonte alarga com a densidade, para o longe se fundir no céu.
  float haze = exp(-max(y, 0.0) * mix(9.0, 2.6, uHaze));
  // O mesmo clarão do astro que o nevoeiro do chão leva (applyFog), para as dunas ao longe não ficarem
  // recortadas, mais claras do que o céu.
  vec3 hazeCol = uSkyFog + uSunCol * pow(max(dot(dir, uSunDir), 0.0), 8.0) * 0.25;
  col = mix(col, hazeCol, clamp(haze * (0.55 + 0.45 * uHaze), 0.0, 1.0) * (y < 0.0 ? 1.0 : 0.95));
  return col;
}
`;

export function skyUniforms() {
  return {
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uGlowHeight: { value: 0.15 }, uStars: { value: 1 },
    uAstroDir: { value: new THREE.Vector3(0, 0.5, -1).normalize() }, uAstroSize: { value: 3 }, uAstroColor: { value: new THREE.Color(1, 1, 1) },
    uAstroHalo: { value: 0.4 }, uAstroKind: { value: new THREE.Vector3(1, 0, 0) },
    uSecondDir: { value: new THREE.Vector3(0.4, 0.6, -1).normalize() }, uSecondSize: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
    uSkyFog: { value: new THREE.Color() }, uHaze: { value: 0 }, uSkyTime: { value: 0 }, uAstroGaze: { value: 0 }, uAstroFade: { value: 1 }, uAstroVeil: { value: 0 },
  };
}
// Copia os parâmetros de uma fase (Timeline.params) para os uniforms do céu.
export function setSkyParams(u, p) {
  u.uZenith.value.setRGB(...p.skyZenith); u.uHorizon.value.setRGB(...p.skyHorizon); u.uGlow.value.setRGB(...p.skyGlow);
  u.uGlowHeight.value = p.glowHeight; u.uStars.value = p.stars;
  u.uAstroDir.value.set(...p.astroDir); u.uAstroSize.value = p.astroSize; u.uAstroColor.value.setRGB(...p.astroColor);
  u.uAstroHalo.value = p.astroHalo; u.uAstroKind.value.set(p.astro_moon, p.astro_planet, p.astro_sun);
  u.uSecondDir.value.set(...p.astroSecondDir); u.uSecondSize.value = p.astroSecondSize; u.uAstroFade.value = p.astroFade ?? 1; u.uAstroVeil.value = p.astroVeil ?? 0;
  u.uSunDir.value.set(...p.lightDir).normalize(); u.uSunCol.value.setRGB(...p.lightColor).multiplyScalar(p.lightIntensity);
  u.uSkyFog.value.setRGB(...p.fogColor); u.uHaze.value = Math.min(1, p.fogDensity * 50);
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * viewMatrix * vec4((modelMatrix * vec4(position, 1.0)).xyz, 1.0);
  // Sempre no plano mais longe, com teste de profundidade: o céu nunca tapa a geometria, seja qual for a
  // ordem de desenho (em WebXR o three.js pode desenhá-lo depois do chão).
  gl_Position = vec4(p.xy, p.w * 0.999999, p.w);
}`;
const FRAG = /* glsl */ `
${NOISE}
${FAMILY_DEFINES}
${GAZE}
${TUBE_COMMON}
${GRADE}
${SKY_FUNCTION}
uniform vec3 uCameraPos;
varying vec3 vDir;
void main() {
  if (ghostDiscard(true)) discard;
  vec3 dir = normalize(vDir);
  vec3 col = skyColour(dir);
  vec3 far = uCameraPos + dir * 5000.0;
  col = simFail(far) > 0.5 ? kTunnelFog : glitchColour(col, far);
  gl_FragColor = vec4(col, 1.0);
  ${GRADE_END}
}`;

export class Sky {
  constructor(shared) {
    this.uniforms = { ...skyUniforms(), uCameraPos: shared.uCameraPos, uTube: shared.uTube, uTube2: shared.uTube2, uGrade: shared.uGrade, u_point: shared.u_point, u_respond: shared.u_respond, u_trail: shared.u_trail };
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, depthWrite: false, depthTest: true, side: THREE.BackSide });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 100;   // depois do chão e das pedras opacas: só se pintam os pixels de céu que se veem
    // A cúpula segue a câmara (fica sempre no infinito).
    this.mesh.onBeforeRender = (_r, _s, camera) => { camera.getWorldPosition(this.mesh.position); this.mesh.updateMatrixWorld(); };
  }
  set(params, realTime, astroGaze) { setSkyParams(this.uniforms, params); this.uniforms.uSkyTime.value = realTime; this.uniforms.uAstroGaze.value = astroGaze; }
}
