// Brilho falso: sprites aditivos virados para a câmara, e planos com campo de distância (SDF) para auréolas de
// forma. Em vez de bloom, que em WebXR é caro (um passe extra por olho) e frágil (render targets por olho).
import * as THREE from 'three';
import { FOG } from './shaderlib.js';

const HALO_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vUv; varying vec3 vWorld;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 centre = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vWorld = centre.xyz;
  vec4 mv = viewMatrix * centre;
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}`;
const HALO_FRAG = /* glsl */ `
${FOG}
uniform vec3 uColor; uniform float uIntensity; uniform float uFalloff;
varying vec2 vUv; varying vec3 vWorld;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = exp(-r * uFalloff) * (1.0 - smoothstep(0.7, 1.0, r));
  // A bruma come parte do brilho ao longe.
  vec3 fogged = applyFog(vec3(1.0), vWorld);
  float keep = clamp(1.0 - 0.7 * length(fogged - vec3(1.0)), 0.25, 1.0);
  keep *= smoothstep(0.8, 6.0, length(uCameraPos - vWorld));
  gl_FragColor = vec4(uColor * uIntensity * a * keep, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeHalo(shared, { color = '#FFE9C8', intensity = 1, size = 2, falloff = 4 } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...shared, uColor: { value: new THREE.Color(color) }, uIntensity: { value: intensity }, uSize: { value: size }, uFalloff: { value: falloff } },
    vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  mesh.frustumCulled = false; mesh.renderOrder = 30;
  return mesh;
}
