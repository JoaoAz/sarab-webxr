// Centelhas: brasas minúsculas levadas pelo vento nas fases escuras (sparks no timeline.json, 0 a 1).
// Cada uma nasce perto do chão, sobe e é arrastada pelo vento com remoinhos, tremeluz e apaga-se; reacendem
// um pouco com os graves. Caixa que acompanha a câmara, aditivas, sem pós-processamento.
import * as THREE from 'three';
import { NOISE, DUNES, FOG, TUBE_COMMON, GRADE, GRADE_END } from './shaderlib.js';

const COUNT = 900;
const VERT = /* glsl */ `
${NOISE}
${DUNES}
attribute vec4 aSeed;   // xyz: posição base (0..1), w: fase de vida
uniform vec3 uCameraPos; uniform float uRealTime; uniform float uPixelScale; uniform float uAmount; uniform float uBass; uniform vec3 uWind; uniform vec4 uFlow; uniform float uFall;
varying float vAlpha; varying float vHeat; varying vec3 vWorld;
const vec3 BOX = vec3(60.0, 9.0, 60.0);
void main() {
  float life = 5.0 + 6.0 * aSeed.w;                       // segundos
  float age = fract(uRealTime / life + aSeed.w * 7.13);    // 0..1
  float cycle = floor(uRealTime / life + aSeed.w * 7.13);
  vec3 base = fract(aSeed.xyz + vec3(0.37, 0.0, 0.61) * cycle);
  // Vento dominante (+x, ligeiramente para trás) com rajadas e remoinhos.
  // O vento vem acumulado de fora (uWind): direção e velocidade mudam com a música; cada centelha apanha-o
  // com um peso próprio, para não andarem todas em bloco.
  vec3 wind = uWind * (0.6 + 0.8 * aSeed.z);
  vec3 swirl = vec3(sin(age * 9.0 + aSeed.x * 20.0), 0.0, cos(age * 7.0 + aSeed.z * 20.0)) * (0.4 + 0.8 * aSeed.y) * (1.0 + 1.5 * uFlow.y);
  vec3 local = mod(base * BOX + wind + swirl - uCameraPos, BOX) - BOX * 0.5;
  vec3 p = uCameraPos + local;
  float rise = 0.1 + base.y * 1.5 + age * (1.0 + 4.0 * aSeed.y);
  // uFall (sparkFall da fase): em vez de subirem do chão, caem devagar de cima, como restos de meteorito.
  float fall = 0.2 + (1.0 - age) * (2.5 + 7.0 * aSeed.y) + base.y;
  p.y = duneHeight(p.xz) + mix(rise, fall, uFall) + 0.3 * sin(age * 11.0 + aSeed.x * 30.0);
  // Só uma fração existe conforme a quantidade da fase; acendem depressa, apagam devagar, tremeluzem.
  float exists = step(aSeed.x, uAmount * uFlow.x);
  float env = smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.45, 1.0, age));
  float flick = 0.55 + 0.45 * sin(uRealTime * (9.0 + 14.0 * aSeed.z) + aSeed.y * 40.0);
  vHeat = env * (0.8 + 0.6 * uBass);
  vAlpha = exists * env * flick;
  vWorld = p;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((0.016 + 0.018 * aSeed.z) * uPixelScale / max(-mv.z, 0.1), 1.5, 8.0);
  vAlpha *= smoothstep(0.3, 1.2, -mv.z) * (1.0 - smoothstep(18.0, 28.0, -mv.z));
}`;
const FRAG = /* glsl */ `
${FOG}
${TUBE_COMMON}
${GRADE}
uniform vec3 uSparkColor;
varying float vAlpha; varying float vHeat; varying vec3 vWorld;
void main() {
  if (ghostDiscard(true)) discard;
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = dot(c, c);
  if (r > 1.0 || vAlpha <= 0.003) discard;
  float core = exp(-r * 5.0);
  // Mais branca no início da vida, mais vermelha a apagar.
  vec3 col = mix(uSparkColor * vec3(1.0, 0.45, 0.2), uSparkColor * vec3(1.2, 1.0, 0.8), vHeat) * 3.0;
  float fogKeep = clamp(1.0 - length(applyFog(vec3(1.0), vWorld) - vec3(1.0)), 0.2, 1.0);
  gl_FragColor = vec4(col * core * vAlpha * fogKeep, 1.0);
  ${GRADE_END}
}`;

export class Sparks {
  constructor(shared) {
    const seeds = new Float32Array(COUNT * 4);
    for (let i = 0; i < seeds.length; ++i) seeds[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...shared, uPixelScale: { value: 800 }, uAmount: { value: 0 }, uFall: { value: 0 }, uSparkColor: { value: new THREE.Color('#FFB868') } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Points(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  update(params, pixelScale) {
    const u = this.material.uniforms;
    u.uAmount.value = params.sparks ?? 0; u.uFall.value = params.sparkFall ?? 0;
    u.uPixelScale.value = pixelScale;
    if (params.sparkColor) u.uSparkColor.value.setRGB(...params.sparkColor);
    this.mesh.visible = u.uAmount.value > 0.001;
  }
}
