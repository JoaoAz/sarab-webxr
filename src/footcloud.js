// Nuvem condensada aos pés (port de shaders/footcloud.*): 4 camadas horizontais presas ao dolly,
// a rodar em sentidos opostos com turbulência em duas escalas e densidade a respirar.
import * as THREE from 'three';
import { NOISE, FOG, LIGHTING, TUBE_COMMON, GRADE, GRADE_END } from './shaderlib.js';

const VERT = /* glsl */ `
attribute float aLayer;
uniform vec4 uFeetRadius;   // xyz: posição dos pés (dolly), w: raio (m)
uniform vec4 uCloudParams;  // x: opacidade, y: espessura (m), z: tempo real
varying vec2 vLocal;
varying vec3 vWorld;
varying float vLayer;
void main() {
  float layer = aLayer;
  float r = uFeetRadius.w * (1.15 - 0.45 * layer);
  vLocal = position.xz * r;
  vLayer = layer;
  vWorld = uFeetRadius.xyz + vec3(vLocal.x, -0.12 + uCloudParams.y * layer, vLocal.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const FRAG = /* glsl */ `
${NOISE}
${FOG}
${LIGHTING}
${TUBE_COMMON}
${GRADE}
uniform vec4 uFeetRadius;
uniform vec4 uCloudParams;
uniform float uFade;
varying vec2 vLocal;
varying vec3 vWorld;
varying float vLayer;
void main() {
  if (ghostDiscard(true)) discard;
  float R = uFeetRadius.w * (1.15 - 0.45 * vLayer), t = uCloudParams.z;
  float d = length(vLocal) / R;
  if (d > 1.0) discard;
  // Turbulência: cada camada roda devagar em sentidos alternados; fumo em duas escalas.
  float spin = (0.05 + 0.03 * vLayer) * (mod(floor(vLayer * 3.0 + 0.5), 2.0) < 0.5 ? 1.0 : -1.0) * t;
  float cs = cos(spin), sn = sin(spin);
  vec2 p = mat2(cs, -sn, sn, cs) * vLocal * 0.9;
  vec2 w = vec2(fbm(p * 0.8 + vec2(t * 0.11, vLayer * 7.0)), fbm(p * 0.8 + vec2(3.1, -t * 0.09 + vLayer * 3.0)));
  vec2 w2 = vec2(fbm(p * 2.2 + w * 1.5 + vec2(-t * 0.28, t * 0.17)), fbm(p * 2.2 + w * 1.5 + vec2(t * 0.23, 5.0 - t * 0.21)));
  float n = fbm(p * 1.3 + w * 1.8 + (w2 - 0.5) * 0.6 + vec2(-t * 0.06, t * 0.04) + vLayer * 11.0);
  float fine = fbm(p * 4.0 + w2 * 2.4 + vec2(t * 0.15, -t * 0.12) + vLayer * 5.0);
  n *= 0.9 + 0.1 * sin(t * 0.7 + fbm(p * 0.5) * 6.0);
  float dd = clamp(d + 0.12 * (n - 0.5), 0.0, 1.0);
  float body = pow(1.0 - dd, 2.6) * (1.0 - smoothstep(0.85, 1.0, d));
  float dens = body * mix(0.35, 1.0, smoothstep(0.2, 0.75, n * 0.75 + fine * 0.35)) * (1.0 - 0.45 * vLayer);
  float a = clamp(dens * 1.4, 0.0, 0.9) * uCloudParams.x * uFade;
  if (a < 0.003) discard;
  float lit = 0.55 + 0.45 * vLayer + 0.25 * fine;
  vec3 col = (uFogColor * 1.6 + uAmbientSky * 0.6 + uLightColor * 0.18 * max(uLightDir.y, 0.0) + uLocalColor * uLocalLight.w * 0.02) * lit;
  gl_FragColor = vec4(col, a);
  ${GRADE_END}
}`;

export class FootCloud {
  constructor(shared) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    g.setAttribute('aLayer', new THREE.InstancedBufferAttribute(new Float32Array([0, 1 / 3, 2 / 3, 1]), 1));
    g.instanceCount = 4;
    this.uniforms = {
      ...shared,
      uFeetRadius: { value: new THREE.Vector4(0, 0, 0, 6.0) },
      uCloudParams: { value: new THREE.Vector4(0.9, 0.5, 0, 0) },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
  }
  update(feet, cfg, realTime) {
    this.mesh.visible = cfg.opacity > 0.003;
    if (!this.mesh.visible) return;
    this.uniforms.uFeetRadius.value.set(feet.x, feet.y, feet.z, cfg.radius);
    this.uniforms.uCloudParams.value.set(cfg.opacity, cfg.thickness, realTime, 0);
  }
}
