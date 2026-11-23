// Atmosfera: bruma rasteira em duas camadas que seguem o relevo, e poeira em partículas (ShaderMaterial,
// nunca PointsMaterial, pela lição ANGLE do cubo-webxr). A poeira também faz as rajadas de areia que se
// levantam onde se olha (famílias areia e monólitos, propriedade levitate) e a areia que cai na Quebra.
import * as THREE from 'three';
import { NOISE, TNOISE, DUNES, FOG, GAZE, LIGHTING, FAMILY_DEFINES, TUBE_COMMON, GRADE, GRADE_END } from './shaderlib.js';

const MIST_VERT = /* glsl */ `
${NOISE}
${DUNES}
uniform float uLayer;
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  w.y = duneHeight(w.xz) + uLayer;
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const MIST_FRAG = /* glsl */ `
${NOISE}
${TNOISE}
${FAMILY_DEFINES}
${FOG}
${GAZE}
${LIGHTING}
${TUBE_COMMON}
${GRADE}
uniform vec3 uMistColor; uniform float uOpacity; uniform float uRealTime; uniform float uLayerSeed; uniform float uLayer;
varying vec3 vWorld;
void main() {
  if (ghostDiscard(true)) discard;
  float dist = length(vWorld - uCameraPos);
  float fade = smoothstep(1.5, 9.0, dist) * (1.0 - smoothstep(90.0, 160.0, dist));
  // A bruma assenta nas zonas baixas: nas encostas e cristas desaparece (sem duna fantasma).
  fade *= 1.0 - smoothstep(1.2, 5.0, vWorld.y - uLayer);
  // Onde a bruma não se vê (muito perto, muito longe, ou já tudo nevoeiro) não se calcula.
  if (uOpacity * fade < 0.004 || fogAmount(vWorld) > 0.99) discard;
  vec2 wind = vec2(0.9, 0.25) * uRealTime;
  float d = tfbm(vWorld.xz * 0.045 + wind * 0.05 + uLayerSeed) * 1.2 + 0.4 * tfbm3n(vWorld.xz * 0.13 - wind * 0.09);
  d = smoothstep(0.45, 1.05, d);
  if (d < 0.004) discard;
  // A bruma abre-se na direção do olhar (part) e acende ligeiramente (light, widen).
  float touch = gazeTouch(vWorld) * familyPresent(FAM_BRUMA);
  float part = respond(FAM_BRUMA, PR_PART) * touch;
  float glow = (respond(FAM_BRUMA, PR_LIGHT) + respond(FAM_BRUMA, PR_WIDEN)) * touch;
  float a = uOpacity * d * fade * (1.0 - 0.85 * part);
  vec3 col = uMistColor * (uAmbientSky * 1.4 + uLightColor * 0.45) * (1.0 + 0.6 * glow);
  col = glitchColour(applyFog(col, vWorld), vWorld);
  gl_FragColor = vec4(col, a);
  ${GRADE_END}
}`;

const DUST_VERT = /* glsl */ `
${NOISE}
${DUNES}
${FAMILY_DEFINES}
${GAZE}
attribute vec4 aSeed;     // xyz: posição base na caixa (0..1), w: 0 poeira / 1 rajada
uniform vec3 uCameraPos; uniform float uRealTime; uniform float uPixelScale; uniform float uAmount; uniform float uFall; uniform vec3 uWind; uniform vec4 uFlow;
uniform vec4 uGust;       // xyz: ponto do chão para onde se olha, w: força da rajada
varying float vAlpha; varying vec3 vWorld;
const vec3 BOX = vec3(70.0, 14.0, 70.0);
void main() {
  vec3 p;
  float alpha;
  if (aSeed.w < 0.5) {
    // Vento acumulado (direção e velocidade ao ritmo da música), com um peso por grão.
    vec3 drift = uWind * (0.35 + 0.5 * aSeed.z) + vec3(0.0, -uFall * uRealTime, 0.0);
    vec3 local = mod(aSeed.xyz * BOX + drift - uCameraPos, BOX) - BOX * 0.5;
    p = uCameraPos + local;
    float ground = duneHeight(p.xz);
    p.y = ground + mod(local.y + BOX.y * 0.5, BOX.y) * mix(0.35, 1.0, uFall);
    alpha = uAmount * step(aSeed.x, (uAmount * 0.8 + 0.2) * uFlow.x);
  } else {
    // Rajada: grãos que sobem em espiral a partir do ponto do chão para onde se olha.
    float cycle = fract(uRealTime * 0.5 + aSeed.y);
    float ang = aSeed.x * 6.2831853 + cycle * 3.0;
    float r = 0.3 + 1.6 * aSeed.z * (0.3 + cycle);
    p = uGust.xyz + vec3(cos(ang) * r, cycle * 2.2 * (0.5 + aSeed.z), sin(ang) * r) + vec3(1.2, 0.0, 0.3) * cycle;
    alpha = uGust.w * sin(cycle * 3.14159) * 0.9;
  }
  vWorld = p; vAlpha = alpha;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = aSeed.w < 0.5 ? 0.02 + 0.028 * aSeed.y : 0.014 + 0.014 * aSeed.y;
  gl_PointSize = clamp(size * uPixelScale / max(-mv.z, 0.1), 1.0, 14.0);
  vAlpha *= smoothstep(0.4, 2.0, -mv.z);
}`;
const DUST_FRAG = /* glsl */ `
${FOG}
${LIGHTING}
${TUBE_COMMON}
${GRADE}
uniform vec3 uDustColor;
varying float vAlpha; varying vec3 vWorld;
void main() {
  if (ghostDiscard(true)) discard;
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = dot(c, c);
  if (r > 1.0 || vAlpha <= 0.002) discard;
  float a = vAlpha * (1.0 - r) * 0.55;
  vec3 col = applyFog(uDustColor * (uLightColor * 0.8 + uAmbientSky * 0.8), vWorld);
  gl_FragColor = vec4(col, a);
  ${GRADE_END}
}`;

export class Atmosphere {
  constructor(shared) {
    this.group = new THREE.Group();
    this.mist = [0.25, 0.85].map((layer, i) => {
      const m = new THREE.ShaderMaterial({
        uniforms: { ...shared, uLayer: { value: layer }, uLayerSeed: { value: i * 13.7 }, uMistColor: { value: new THREE.Color() }, uOpacity: { value: 0.3 } },
        vertexShader: MIST_VERT, fragmentShader: MIST_FRAG, transparent: true, depthWrite: false,
      });
      // Malha de 4 m, alinhada com a do chão (e com o passo de 4 m com que segue a câmara): assim a bruma
      // rasteira não entra e sai do chão aos quadrados.
      const g = new THREE.PlaneGeometry(320, 320, 80, 80); g.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 10 + i;
      this.group.add(mesh);
      return mesh;
    });
    const DUST = 1800, GUST = 360;
    const seeds = new Float32Array((DUST + GUST) * 4);
    let s = 12345;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < DUST + GUST; ++i) seeds.set([rnd(), rnd(), rnd(), i < DUST ? 0 : 1], 4 * i);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((DUST + GUST) * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    this.dustMaterial = new THREE.ShaderMaterial({
      uniforms: { ...shared, uPixelScale: { value: 800 }, uAmount: { value: 0.3 }, uFall: { value: 0 }, uGust: { value: new THREE.Vector4() }, uDustColor: { value: new THREE.Color() } },
      vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false,
    });
    this.dust = new THREE.Points(g, this.dustMaterial);
    this.dust.frustumCulled = false; this.dust.renderOrder = 20;
    this.group.add(this.dust);
    this.gust = 0;
  }
  // gustPoint: ponto do chão para onde se olha (ou null); gustStrength: 0..1 já com o perfil de resposta.
  update(camera, params, phaseId, pixelScale, gustPoint, gustStrength, dt) {
    for (const m of this.mist) {
      m.position.set(Math.round(camera.x / 4) * 4, 0, Math.round(camera.z / 4) * 4);
      m.material.uniforms.uMistColor.value.setRGB(...params.mistColor);
      m.material.uniforms.uOpacity.value = params.mistOpacity * (m === this.mist[1] ? 0.55 : 1);
    }
    const u = this.dustMaterial.uniforms;
    u.uPixelScale.value = pixelScale; u.uAmount.value = params.dustAmount; u.uDustColor.value.setRGB(...params.dustColor);
    // Na Quebra a areia cai devagar do céu.
    const fall = phaseId === 'quebra' ? 1 : 0;
    u.uFall.value += (fall * 0.6 - u.uFall.value) * Math.min(1, dt / 2);
    this.gust += ((gustPoint ? gustStrength : 0) - this.gust) * Math.min(1, dt / (gustPoint ? 0.15 : 0.6));
    if (gustPoint) u.uGust.value.set(gustPoint[0], gustPoint[1], gustPoint[2], this.gust);
    else u.uGust.value.w = this.gust;
  }
}
