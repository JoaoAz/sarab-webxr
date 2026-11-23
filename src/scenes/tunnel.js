// O final: o túnel tecnológico gigante (raio 900 m, 6,4 km a perder-se na névoa) que sempre esteve por trás
// da simulação do deserto (port de sarab-native/shaders/tube.vert, tube.frag e src/world.cpp).
// Partes: parede (3), costelas (0), condutas (1), blocos 3D perto e longe (7), fosso (5), vigas/condutas do
// fosso (6) e convés de chapas e grelhas junto ao caminho (4).
import * as THREE from 'three';
import { NOISE, TNOISE, FOG, LIGHTING, BUMP, TUBE_VERT_COMMON, TUBE_COMMON, TUBE_FOG, GRADE, GRADE_END } from '../shaderlib.js';

const TUBE_VERT = /* glsl */ `
${NOISE}
${TUBE_VERT_COMMON}
uniform vec3 uCameraPos;
uniform vec4 uA;   // x: modo, y: espaçamento/longe, z: opacidade, w: n.º de instâncias
uniform vec4 uB;   // x: largura (m), y: espessura (m), z: csz.x (blocos), w: csz.y (blocos)
uniform vec2 uGrid; // blocos: x = perSide, y = nz
attribute vec4 aSpec;   // dados do vértice da geometria
attribute vec4 aInst;   // dados da instância (índice / células)
varying vec3 vFlat;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vLocal;
varying vec2 vKind;
varying float vFace;
varying vec3 vReal;

const float PI = 3.14159265;

void longBox(vec4 spec, vec3 c, vec3 h, bool alongX, out vec3 p, out vec3 n, out vec3 loc, out float face) {
  float a = spec.x;   // -1..1 ao longo
  float b = spec.y;   // -1..1 através
  float f = spec.z;   // 0..3 face
  float hl = alongX ? h.x : h.z, hw = alongX ? h.z : h.x;
  vec3 o, nn;
  if (f < 0.5) { o = vec3(b * hw, h.y, a * hl); nn = vec3(0.0, 1.0, 0.0); }
  else if (f < 1.5) { o = vec3(-b * hw, -h.y, a * hl); nn = vec3(0.0, -1.0, 0.0); }
  else if (f < 2.5) { o = vec3(-hw, b * h.y, a * hl); nn = vec3(-1.0, 0.0, 0.0); }
  else { o = vec3(hw, -b * h.y, a * hl); nn = vec3(1.0, 0.0, 0.0); }
  p = alongX ? c + vec3(o.z, o.y, o.x) : c + o;
  n = alongX ? vec3(nn.z, nn.y, nn.x) : nn;
  loc = vec3(b * 0.5, a * hl + (alongX ? c.x : c.z), f < 1.5 ? 2.0 * hw : 2.0 * h.y);
  face = f;
}

void main() {
  int mode = int(uA.x + 0.5);
  float Rk = uTube.y, camZ = uCameraPos.z;
  vec3 p = vec3(0.0), n = vec3(0.0, 1.0, 0.0);
  vLocal = vec3(0.0); vKind = vec2(0.0); vFace = 0.0; vUv = vec2(0.0);

  if (mode == 3) {
    // Parede cilíndrica completa (±6,4 km).
    float th = aSpec.x;
    float z = (floor(camZ / 80.0) + aSpec.y) * 80.0;
    p = vec3(th * Rk, 0.0, z);
    n = vec3(0.0, 1.0, 0.0);
    vKind = vec2(3.0, 0.0);
  } else if (mode == 4 || mode == 5) {
    // Convés (y=0) e fosso (y=-kPitH + paredes em ±kDeckW).
    float z = (floor(camZ / 40.0) + aSpec.z) * 40.0;
    if (aSpec.w < 0.5) {
      p = vec3(aSpec.x, mode == 4 ? 0.0 : -kPitH, z);
      n = vec3(0.0, 1.0, 0.0);
      vFace = 0.0;
    } else {
      float sx = aSpec.x;
      p = vec3(sx * kDeckW, -kPitH + aSpec.y * kPitH, z);
      n = vec3(-sx, 0.0, 0.0);
      vFace = 1.0;
    }
    vKind = vec2(float(mode), 0.0);
  } else if (mode == 7) {
    // Blocos de máquina 3D a toda a volta da parede.
    bool far = uA.y > 0.5;
    vec2 csz = uB.zw;
    float side = aInst.x;   // -1 ou +1
    float jx = aInst.y;
    float iz = aInst.z;
    float halfZ = uGrid.y * 0.5;
    float zc0;
    if (!far) zc0 = (floor(camZ / csz.y) + iz - halfZ) * csz.y;
    else {
      float halfN = uGrid.y * 0.5;
      float gap = floor(1200.0 / csz.y);
      float k = iz < halfN ? (iz - halfN - gap) : (iz - halfN + gap);
      zc0 = (floor(camZ / csz.y) + k) * csz.y;
    }
    float x0 = kDeckW + 1.0 + jx * csz.x;
    vec2 wid = vec2(side * floor(x0 / csz.x), floor(zc0 / csz.y)) + (far ? 500.0 : 0.0);
    float hA = hash12(wid + 0.71), hB = hash12(wid * 1.37 + 4.2), hC = hash12(wid * 0.61 + 9.9);
    float strip = hash12(vec2(side * floor(x0 / (csz.x * 4.0)), 3.3));
    float height = (0.6 + 9.0 * hA * hA + 10.0 * strip * step(0.6, hB)) * mix(0.25, 1.0, smoothstep(kDeckW, 220.0, x0));
    if (hB < 0.12 || mod(floor(zc0 / csz.y), 9.0) < 0.5) height = 0.0;
    // 1 em cada 12 blocos sobe e desce devagar (períodos de 25 a 60 s).
    float hD = hash12(wid * 2.11 + 1.7);
    if (hD > 0.92 && height > 0.0) height = max(0.4, height + (1.5 + 4.0 * fract(hD * 37.0)) * sin(uTube.z * 6.2832 / (25.0 + 35.0 * fract(hD * 91.0)) + hD * 80.0));
    float gx = 0.3 + 1.2 * hC, gz = 0.3 + 1.6 * fract(hC * 7.3);
    vec2 lo = vec2(x0 + gx, zc0 + gz), hi = vec2(x0 + csz.x - gx, zc0 + csz.y - gz);
    vec2 ext = hi - lo;
    float f = aSpec.z;
    vec2 q2 = aSpec.xy;
    vec3 bp, bn;
    if (f < 0.5) {
      bp = vec3(lo.x + q2.x * ext.x, height, lo.y + q2.y * ext.y); bn = vec3(0.0, 1.0, 0.0); vLocal = vec3(q2.x * ext.x, q2.y * ext.y, height);
    } else {
      float hgt = q2.y * height;
      if (f < 1.5) { bp = vec3(lo.x + q2.x * ext.x, hgt, lo.y); bn = vec3(0.0, 0.0, -1.0); vLocal = vec3(q2.x * ext.x, hgt, height); }
      else if (f < 2.5) { bp = vec3(lo.x + q2.x * ext.x, hgt, hi.y); bn = vec3(0.0, 0.0, 1.0); vLocal = vec3(q2.x * ext.x, hgt, height); }
      else if (f < 3.5) { bp = vec3(lo.x, hgt, lo.y + q2.x * ext.y); bn = vec3(-1.0, 0.0, 0.0); vLocal = vec3(q2.x * ext.y, hgt, height); }
      else { bp = vec3(hi.x, hgt, lo.y + q2.x * ext.y); bn = vec3(1.0, 0.0, 0.0); vLocal = vec3(q2.x * ext.y, hgt, height); }
    }
    if (height <= 0.0 || x0 + csz.x > PI * Rk) bp = vec3(0.0, -1e4, 0.0);
    bp.x *= side; bn.x *= side;
    p = bp; n = bn;
    vFace = f;
    vUv = ext;
    vKind = vec2(7.0, hA);
  } else if (mode == 6) {
    // Vigas transversais (0..79), longarinas (80..95) e condutas do fosso (96..109).
    float idx = aInst.x;
    vec3 c, h; bool ax; float type;
    if (idx < 79.5) {
      c = vec3(0.0, -0.22, (floor(camZ / 6.0) + idx - 40.0) * 6.0); h = vec3(kDeckW, 0.17, 0.08); ax = true; type = 0.0;
    } else if (idx < 95.5) {
      c = vec3(-kDeckW + (idx - 80.0) * 6.0, -0.75, camZ); h = vec3(0.12, 0.42, 3200.0); ax = false; type = 1.0;
    } else {
      float k = idx - 96.0;
      float hx = hash12(vec2(k, 5.3)), hy = hash12(vec2(k, 8.1));
      vec2 hs = vec2(0.25 + 0.9 * hx, 0.2 + 0.7 * hy);
      c = vec3(-40.0 + (k + 0.5) * (80.0 / 14.0) + (hash12(vec2(k, 2.2)) - 0.5) * 2.0, -kPitH + hs.y, camZ);
      h = vec3(hs.x, hs.y, 3200.0); ax = false; type = 2.0;
    }
    float fc;
    longBox(aSpec, c, h, ax, p, n, vLocal, fc);
    vFace = fc;
    vKind = vec2(6.0, type);
  } else if (mode == 0) {
    // Costelas circulares coladas à parede.
    float W = uB.x, T = uB.y;
    float ri = floor(camZ / uA.y) + aInst.x - floor(uA.w * 0.5);
    float zc = ri * uA.y;
    bool master = mod(abs(ri), 3.0) < 0.5;
    W *= master ? 1.6 : 0.8; T *= master ? 1.5 : 0.75;
    float th = aSpec.x;
    float qy = aSpec.y;
    float f = aSpec.z;
    float flush = 1.0 - smoothstep(0.2, 0.6, abs(th));
    float base = mix(-T * 0.35, -T + 0.15, flush);
    float x = th * Rk;
    if (f < 0.5) { p = vec3(x, base + T, zc + (qy - 0.5) * W); n = vec3(0.0, 1.0, 0.0); vLocal = vec3(qy - 0.5, x, W); }
    else if (f < 1.5) { p = vec3(x, base, zc + (qy - 0.5) * W); n = vec3(0.0, -1.0, 0.0); vLocal = vec3(qy - 0.5, x, W); }
    else { float sz = f < 2.5 ? -0.5 : 0.5; p = vec3(x, base + qy * T, zc + sz * W); n = vec3(0.0, 0.0, sign(sz)); vLocal = vec3(qy - 0.5, x, T); }
    vKind = vec2(0.0, master ? 1.0 : 0.0);
    vFace = f;
  } else {
    // Condutas ao longo do túnel (8 longarinas + 20 tubos em feixes).
    float W = uB.x;
    float j = aInst.x;
    float side = mod(j, 2.0) < 0.5 ? -1.0 : 1.0;
    float th, r, y0;
    if (j < 7.5) {
      float pair = floor(j * 0.5);
      th = (pair < 0.5 ? 1.25 : pair < 1.5 ? 1.8 : pair < 2.5 ? 2.35 : 2.85) * side;
      r = W * 0.5; y0 = r * 0.7;
    } else {
      float g = floor((j - 8.0) * 0.5);
      float hj = hash12(vec2(g, 3.7));
      th = side * (1.12 + g * 0.15 + 0.03 * hj);
      r = 1.2 + 3.2 * hash12(vec2(g, 9.1));
      y0 = r + 0.2;
    }
    float z = camZ + aSpec.x;
    float phi = aSpec.y;
    vec2 ring = vec2(cos(phi), sin(phi));
    p = vec3(th * Rk + ring.x * r, y0 + ring.y * r, z);
    n = vec3(ring, 0.0);
    vLocal = vec3(phi / (2.0 * PI), z, r);
    vKind = vec2(1.0, j < 7.5 ? 1.0 : 0.0);
    vFace = 0.0;
  }

  float th = p.x / Rk;
  vec3 tx = vec3(cos(th), sin(th), 0.0), up = vec3(-sin(th), cos(th), 0.0);
  vec3 real = tunnelPos(p);
  vFlat = p;
  vNormal = n.x * tx + n.y * up + vec3(0.0, 0.0, n.z);
  vReal = real;
  gl_Position = projectionMatrix * viewMatrix * vec4(real, 1.0);
}`;

const TUBE_FRAG = /* glsl */ `
${NOISE}
${TNOISE}
${FOG}
${LIGHTING}
${BUMP}
${TUBE_COMMON}
${TUBE_FOG}
${GRADE}
uniform vec4 uA;
varying vec3 vFlat;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vLocal;
varying vec2 vKind;
varying float vFace;
varying vec3 vReal;

float lineAA(float d, float w) {
  float fw = max(fwidth(d), 1e-5), wf = max(w, fw);
  return (1.0 - smoothstep(wf - fw * 0.5, wf + fw * 0.5, abs(d))) * (w / wf);
}
float glowLine(float d, float w) {
  float fw = max(fwidth(d), 1e-5), wf = max(w, fw);
  return (1.0 - smoothstep(wf - fw * 0.5, wf + fw * 0.5, abs(d))) * sqrt(w / wf);
}
vec3 steelSheen(vec3 n, vec3 v, float gloss) {
  float nv = max(dot(n, v), 0.0);
  float fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  vec3 h = normalize(uLightDir + v);
  float spec = pow(max(dot(n, h), 0.0), mix(12.0, 90.0, gloss)) * (0.5 + gloss);
  return vec3(0.42, 0.54, 0.72) * fres * gloss * 0.05 * (0.3 + uTube2.y) + uLightColor * spec * 0.04;
}

void main() {
  if (ghostDiscard(false)) discard;
  int mode = int(uA.x + 0.5);
  vec3 V = normalize(uCameraPos - vReal);
  float dist = length(vReal - uCameraPos);
  vec3 cold = vec3(0.62, 0.8, 1.0), white = vec3(0.9, 0.94, 1.0);
  float systems = uTube2.y;

  if (mode == 3) {
    if (abs(vFlat.x) < kDeckW) discard;
    vec3 n0 = normalize(vNormal);
    vec3 albedo = vec3(0.022, 0.025, 0.03);
    float lane = floor((abs(vFlat.x) - kDeckW - 1.0) / 12.0);
    float chan = glowLine(mod(abs(vFlat.x) - kDeckW - 1.0 + 0.5, 12.0) - 0.5, 0.05);
    float run = step(0.82, hash12(vec2(lane, floor(vFlat.z / 60.0)))) * step(0.3, fract(vFlat.z / 7.0));
    vec3 col = lightAt(vReal, n0, albedo, 0.2) * 0.3 + albedo * vec3(0.5, 0.62, 0.85) * 0.4;
    col += cold * chan * run * systems * 0.9;
    gl_FragColor = vec4(tunnelFog(col, vReal), 1.0);
    ${GRADE_END}
    return;
  }
  if (mode == 4) {
    vec2 uv = vFlat.xz;
    vec2 cid = floor(vec2(uv.x + kDeckW, uv.y) / 6.0);
    vec2 loc = vec2(uv.x + kDeckW, uv.y) - cid * 6.0;
    float h = hash12(cid + vec2(3.1, 7.7));
    bool walk = abs(cid.x - 7.0) < 0.5;
    float type = walk ? 0.0 : (h < 0.07 && abs(cid.x - 7.0) > 1.5) ? 2.0 : (h < 0.52 ? 1.0 : 0.0);
    if (type > 1.5) discard;
    vec2 ed = min(loc, 6.0 - loc);
    float e = min(ed.x, ed.y);
    float eh = min(e, abs(loc.x - 3.0));
    float th = vFlat.x / uTube.y;
    vec3 up = vec3(-sin(th), cos(th), 0.0);
    vec3 n = up;
    float fine = detailFade(uv, 6.0);
    vec3 albedo = vec3(0.05, 0.055, 0.062) * (0.75 + 0.5 * h);
    float gloss = 0.35;
    float alpha = 1.0;
    vec3 glow = vec3(0.0);
    if (type < 0.5) {
      vec2 r = mat2(0.7071, -0.7071, 0.7071, 0.7071) * uv / 0.11;
      vec2 f = fract(r) - 0.5;
      bool alt = mod(floor(r.x) + floor(r.y), 2.0) < 0.5;
      float minor = alt ? f.x : f.y, major = alt ? f.y : f.x;
      float tread = (1.0 - smoothstep(0.08, 0.16, abs(minor))) * (1.0 - smoothstep(0.25, 0.4, abs(major)));
      n = bumpNormal(vReal, up, tread * 0.004 * fine, 1.0);
      float wear = walk ? 1.0 - smoothstep(0.6, 2.4, abs(loc.x - 3.0)) : 0.0;
      albedo *= 1.0 + 0.5 * tread * fine + 0.35 * wear;
      gloss = 0.35 + 0.4 * wear;
      float bolt = lineAA(length(vec2(mod(walk ? uv.y : uv.y + loc.x, 0.75) - 0.375, e - 0.09)), 0.025) * detailFade(uv, 2.0);
      albedo *= 1.0 - 0.5 * bolt;
      if (walk) {
        float tick = glowLine(length(vec2(abs(loc.x - 3.0) - 2.75, mod(uv.y, 1.5) - 0.75)), 0.018);
        glow += white * tick * 0.5;
      }
    } else {
      float bars = lineAA(mod(loc.y, 0.3) - 0.15, 0.035);
      float crossB = lineAA(mod(loc.x, 1.0) - 0.5, 0.02);
      float frame = 1.0 - smoothstep(0.1, 0.13, eh);
      float cov = max(max(bars, crossB), frame);
      float graze = pow(1.0 - abs(dot(V, up)), 3.0);
      alpha = clamp(mix(cov, 1.0, graze), 0.0, 1.0);
      albedo *= 0.8;
      gloss = 0.5;
    }
    float seam = lineAA(e, 0.012) + lineAA(abs(loc.x - 3.0), 0.008) * (type < 0.5 ? 1.0 : 0.0);
    albedo *= 1.0 - 0.7 * clamp(seam, 0.0, 1.0);
    vec3 col = lightAt(vReal, n, albedo, 0.2) * 0.6 + steelSheen(n, V, gloss) * 0.6;
    col += glow * systems * mix(0.35, 1.0, smoothstep(4.0, 60.0, dist));
    gl_FragColor = vec4(tunnelFog(col, vReal), alpha);
    ${GRADE_END}
    return;
  }
  if (mode == 5) {
    vec3 n = normalize(vNormal);
    vec3 albedo = vec3(0.03, 0.034, 0.04);
    vec3 glow = vec3(0.0);
    if (vFace < 0.5) {
      vec2 uv = vFlat.xz;
      float lane = floor(uv.x / 1.5);
      float on = step(0.45, hash12(vec2(lane, 4.4)));
      float run = step(0.25, hash12(vec2(lane, floor(uv.y / 14.0))));
      float flow = 0.35 + 0.65 * smoothstep(0.75, 1.0, fract(uv.y * 0.02 - uTube.z * (0.3 + 0.4 * hash12(vec2(lane, 1.1))) + lane * 0.37));
      glow += cold * glowLine(mod(uv.x, 1.5) - 0.75, 0.022) * on * run * flow * 2.2;
      vec2 cell = vec2(mod(uv.x + 3.0, 6.0) - 3.0, mod(uv.y, 6.0) - 3.0);
      float node = glowLine(length(vec2(cell.x, mod(cell.y, 0.4) - 0.2)), 0.05) * step(abs(cell.y), 0.5) * step(0.6, hash12(floor(vec2(uv.x + 3.0, uv.y) / 6.0)));
      glow += white * node * 2.5;
      float seam = lineAA(min(abs(cell.x), abs(cell.y)), 0.03);
      albedo *= 1.0 - 0.5 * seam;
    } else {
      vec2 uv = vec2(vFlat.z, vFlat.y);
      float seam = lineAA(mod(uv.x, 3.0) - 1.5, 0.02) + lineAA(mod(uv.y + kPitH, 0.8) - 0.4, 0.015);
      albedo *= 1.0 - 0.5 * clamp(seam, 0.0, 1.0);
      float lamp = glowLine(length(vec2(mod(uv.x, 3.0) - 1.5, uv.y + 0.85)), 0.035);
      float blink = 0.5 + 0.5 * step(0.4, fract(uTube.z * 0.2 + floor(uv.x / 3.0) * 0.173));
      glow += white * lamp * blink + cold * glowLine(uv.y + 2.6, 0.012) * step(0.3, fract(uv.x / 9.0)) * 0.8;
    }
    vec3 col = lightAt(vReal, n, albedo, 0.2) * 0.5 + steelSheen(n, V, 0.3);
    col += albedo * cold * 1.2 * systems;
    col += glow * systems;
    gl_FragColor = vec4(tunnelFog(col, vReal), 1.0);
    ${GRADE_END}
    return;
  }
  if (mode == 7) {
    vec3 n = normalize(vNormal);
    float id = vKind.y;
    vec3 albedo = vec3(0.04, 0.045, 0.052) * (0.6 + 0.8 * fract(id * 13.1));
    float fk = detailFade(vLocal.xy, 1.0);
    vec3 glow = vec3(0.0);
    float r1 = fract(id * 31.7), r2 = fract(id * 57.3), r3 = fract(id * 11.9);
    if (vFace > 0.5) {
      float course = lineAA(mod(vLocal.y, 1.6) - 0.8, 0.03) * fk;
      float joint = lineAA(mod(vLocal.x, 4.0) - 2.0, 0.025) * fk;
      albedo *= (1.0 - 0.5 * course) * (1.0 - 0.4 * joint);
      albedo *= mix(0.35, 1.0, smoothstep(0.0, 3.0, vLocal.y));
      float top = 1.0 - smoothstep(0.0, 0.25, vLocal.z - vLocal.y);
      albedo *= 1.0 + 1.2 * top;
      float wire = glowLine(vLocal.z - vLocal.y - 0.2, 0.02) * step(0.8, r1);
      float row = glowLine(length(vec2(mod(vLocal.x, 2.5) - 1.25, vLocal.y - vLocal.z * 0.6)), 0.04) * step(0.84, r2) * step(1.5, vLocal.z);
      float slit = glowLine(mod(vLocal.x, 1.4) - 0.7, 0.018) * step(0.94, r3) * step(0.25 * vLocal.z, vLocal.y) * step(vLocal.y, 0.75 * vLocal.z);
      glow += cold * (wire * 2.2 + slit * 1.5) + white * row * 1.5;
    } else {
      vec2 ext = vUv;
      float edge = min(min(vLocal.x, ext.x - vLocal.x), min(vLocal.y, ext.y - vLocal.y));
      albedo *= 1.0 + 0.8 * (1.0 - smoothstep(0.0, 0.3, edge));
      albedo *= 1.0 - 0.4 * lineAA(mod(vLocal.x, 3.0) - 1.5, 0.03) * fk;
      float inset = glowLine(edge - 0.6, 0.025) * step(0.85, r2);
      vec2 cq = min(vec2(vLocal.x, vLocal.y), ext - vec2(vLocal.x, vLocal.y));
      float corner = glowLine(length(cq - 0.4), 0.06) * step(0.84, r3);
      glow += cold * inset * 2.0 + white * corner * 1.5;
    }
    float th = vFlat.x / uTube.y;
    vec3 toAxis = vec3(-sin(th), cos(th), 0.0);
    vec3 col = lightAt(vReal, n, albedo, 0.2) * 0.3 + steelSheen(n, V, 0.4) * 0.5;
    col += albedo * vec3(0.5, 0.62, 0.85) * (1.3 * max(dot(n, toAxis), 0.0) + 0.2) * (0.3 + systems);
    if (vFace > 0.5) glow += vec3(0.5, 0.62, 0.85) * glowLine(vLocal.z - vLocal.y - 0.05, 0.03) * 0.25;
    col += glow * systems * 0.8;
    gl_FragColor = vec4(tunnelFog(col, vReal), 1.0);
    ${GRADE_END}
    return;
  }
  if (mode == 6) {
    vec3 n = normalize(vNormal);
    float th = vFlat.x / uTube.y;
    vec3 up = vec3(-sin(th), cos(th), 0.0);
    float along = vLocal.y, across = vLocal.x * vLocal.z;
    float fineK = detailFade(vec2(along, across), 4.0);
    vec3 albedo = vec3(0.045, 0.05, 0.057);
    vec3 glow = vec3(0.0);
    if (vKind.y < 1.5) {
      float flange = lineAA(abs(vLocal.x) * vLocal.z - (vLocal.z * 0.5 - 0.05), 0.015);
      albedo *= 1.0 - 0.5 * flange;
      float rivet = lineAA(length(vec2(mod(along, 0.5) - 0.25, abs(across) - (vLocal.z * 0.5 - 0.1))), 0.02) * fineK;
      albedo *= 1.0 + 0.6 * rivet;
      if (vKind.y > 0.5 && vFace > 1.5) {
        float tag = glowLine(length(vec2(mod(along, 12.0) - 6.0, across)), 0.025) * step(0.5, hash12(vec2(floor(along / 12.0), vFlat.x)));
        glow += cold * tag;
      }
    } else {
      float clampD = mod(along, 3.0) - 1.5;
      float band = 1.0 - smoothstep(0.08, 0.12, abs(clampD));
      albedo *= 1.0 + 0.5 * band;
      float ind = glowLine(length(vec2(mod(along, 9.0) - 4.5, across)), 0.03) * step(0.55, hash12(vec2(floor(along / 9.0), vFlat.x))) * step(vFace, 0.5);
      glow += mix(cold, white, 0.5) * ind;
      float seam = lineAA(across, 0.01) * fineK;
      albedo *= 1.0 - 0.4 * seam;
      float lit = step(0.35, hash12(vec2(vFlat.x * 0.37, 2.0))) * step(vFace, 0.5);
      float flowD = 0.3 + 0.7 * smoothstep(0.7, 1.0, fract(along * 0.05 - uTube.z * 0.8 + vFlat.x));
      glow += cold * glowLine(abs(across) - vLocal.z * 0.3, 0.012) * lit * flowD * 1.4;
    }
    vec3 col = lightAt(vReal, n, albedo, 0.2) + steelSheen(n, V, 0.45);
    float below = clamp(-dot(n, up), 0.0, 1.0) + 0.06 * (1.0 - abs(dot(n, up)));
    col += albedo * cold * 4.0 * below * systems * (0.5 + hash12(floor(vFlat.xz / 6.0)));
    col += glow * systems;
    gl_FragColor = vec4(tunnelFog(col, vReal), 1.0);
    ${GRADE_END}
    return;
  }

  // Costelas (0) e condutas (1).
  vec3 n = normalize(vNormal);
  float along = vLocal.y, across = vLocal.x * vLocal.z;
  float fineK = detailFade(vec2(along, across), 0.5);
  float rust = tfbm(vec2(along, across) * 0.03 + vKind.y * 7.0);
  vec3 albedo = vec3(0.045, 0.05, 0.057) * (1.0 - 0.4 * smoothstep(0.4, 0.8, rust));
  vec3 glow = vec3(0.0);
  vec3 warm = cold;
  if (vKind.x < 0.5) {
    float plate = mod(along, 16.0) - 8.0;
    float seam = lineAA(abs(plate) - 8.0, 0.25);
    float edgeD = vLocal.z * 0.5 - abs(across);
    if (vFace < 0.5) {
      float flange = smoothstep(0.0, 1.0, edgeD - vLocal.z * 0.18);
      albedo *= 0.75 + 0.35 * flange;
      n = normalize(n + vec3(0.0, 0.0, sign(across)) * 0.6 * (1.0 - smoothstep(0.0, 1.5, abs(edgeD - vLocal.z * 0.18))));
      float runs = step(0.3, hash12(vec2(floor(along / 40.0), vKind.y)));
      float trace = glowLine(across, 0.06) * runs;
      float pulse = 0.5 + 0.5 * smoothstep(0.85, 1.0, fract(along * 0.0012 - uTube.z * 0.06));
      glow += warm * trace * pulse * 1.1;
      float rivets = lineAA(length(vec2(mod(along, 2.0) - 1.0, edgeD - 0.9)), 0.18) * fineK;
      albedo *= 1.0 - 0.5 * rivets;
    } else {
      float band = lineAA(mod(across + vLocal.z * 0.5, vLocal.z / 4.0) - vLocal.z / 8.0, 0.2);
      albedo *= 1.0 - 0.4 * band;
      vec2 cell = vec2(mod(along, 12.0) - 6.0, mod(across + 50.0, vLocal.z / 3.0) - vLocal.z / 6.0);
      float lamp = glowLine(length(cell), 0.08);
      float blink = 0.4 + 0.6 * step(0.5, fract(uTube.z * 0.25 + floor(along / 48.0) * 0.37));
      glow += mix(warm, vec3(0.8, 0.86, 0.95), step(0.7, hash12(vec2(floor(along / 48.0), 1.3)))) * lamp * blink * 1.4;
    }
    albedo *= 1.0 - 0.6 * seam;
  } else {
    float clampD = mod(along, 20.0) - 10.0;
    float clampB = 1.0 - smoothstep(0.6, 1.2, abs(abs(clampD) - 10.0));
    albedo *= 1.0 - 0.45 * clampB;
    n = normalize(n + vec3(0.0, 0.0, sign(clampD)) * 0.5 * clampB);
    float weld = lineAA((fract(vLocal.x + 0.25) - 0.5) * 6.2832 * vLocal.z, 0.12) * fineK;
    albedo *= 1.0 - 0.4 * weld;
    float ringId = floor(along / 120.0);
    float ring = glowLine(mod(along, 120.0) - 60.0, 0.07) * step(0.55, hash12(vec2(ringId, vLocal.z)));
    float flow = 0.4 + 0.6 * smoothstep(0.8, 1.0, fract(along * 0.003 - uTube.z * 0.12 * (vKind.y > 0.5 ? 0.4 : 1.0) + vLocal.z));
    glow += warm * ring * flow * 1.2;
  }
  vec3 col = lightAt(vReal, n, albedo, 0.2) * 0.3;
  col += glow * systems * 0.6;
  gl_FragColor = vec4(tunnelFog(col, vReal), uA.z);
  ${GRADE_END}
}`;

function quadSpecGeo(buildQuads) {
  const specs = [], idx = [];
  const pushQuad = (a, b, c, d) => {
    const base = specs.length / 4;
    specs.push(...a, ...b, ...c, ...d);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  buildQuads(pushQuad);
  const g = new THREE.InstancedBufferGeometry();
  // position dummy exigido pelo three.js / WebGL2
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((specs.length / 4) * 3), 3));
  g.setAttribute('aSpec', new THREE.Float32BufferAttribute(specs, 4));
  g.setIndex(idx);
  return g;
}

function setInstances(geo, data) {
  geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
  geo.instanceCount = data.length / 4;
  return geo;
}

function makeWallGeo() {
  const around = 128, nz = 160;
  return setInstances(quadSpecGeo((q) => {
    for (let zi = 0; zi < nz; ++zi) for (let ai = 0; ai < around; ++ai) {
      const th0 = -Math.PI + ai * (2 * Math.PI / around);
      const th1 = -Math.PI + (ai + 1) * (2 * Math.PI / around);
      const z0 = zi - 80, z1 = z0 + 1;
      q([th0, z0, 0, 0], [th1, z0, 0, 0], [th1, z1, 0, 0], [th0, z1, 0, 0]);
    }
  }), [0, 0, 0, 0]);
}

function makeDeckPitGeo(withWalls) {
  const nz = 160;
  return setInstances(quadSpecGeo((q) => {
    for (let zi = 0; zi < nz; ++zi) {
      const z0 = zi - 80, z1 = z0 + 1;
      for (let ai = 0; ai < 15; ++ai) {
        const x0 = -45 + ai * 6, x1 = x0 + 6;
        q([x0, 0, z0, 0], [x1, 0, z0, 0], [x1, 0, z1, 0], [x0, 0, z1, 0]);
      }
      if (withWalls) {
        for (const sx of [-1, 1]) {
          q([sx, 0, z0, 1], [sx, 1, z0, 1], [sx, 1, z1, 1], [sx, 0, z1, 1]);
        }
      }
    }
  }), [0, 0, 0, 0]);
}

function makeRibGeo(count) {
  const segs = 128;
  const g = quadSpecGeo((q) => {
    for (let s = 0; s < segs; ++s) {
      const th0 = -Math.PI + s * (2 * Math.PI / segs);
      const th1 = -Math.PI + (s + 1) * (2 * Math.PI / segs);
      for (let f = 0; f < 4; ++f) {
        q([th0, 0, f, 0], [th1, 0, f, 0], [th1, 1, f, 0], [th0, 1, f, 0]);
      }
    }
  });
  const inst = [];
  for (let i = 0; i < count; ++i) inst.push(i, 0, 0, 0);
  return setInstances(g, inst);
}

function makePipeGeo(count) {
  const segs = 128, sides = 8;
  const g = quadSpecGeo((q) => {
    for (let s = 0; s < segs; ++s) {
      const z0 = (s - segs * 0.5) * 100;
      const z1 = z0 + 100;
      for (let sd = 0; sd < sides; ++sd) {
        const p0 = sd * (2 * Math.PI / sides);
        const p1 = (sd + 1) * (2 * Math.PI / sides);
        q([z0, p0, 0, 0], [z1, p0, 0, 0], [z1, p1, 0, 0], [z0, p1, 0, 0]);
      }
    }
  });
  const inst = [];
  for (let i = 0; i < count; ++i) inst.push(i, 0, 0, 0);
  return setInstances(g, inst);
}

function makeLongBoxGeo(count) {
  const segs = 12;
  const g = quadSpecGeo((q) => {
    for (let s = 0; s < segs; ++s) {
      const a0 = -1 + 2 * s / segs, a1 = -1 + 2 * (s + 1) / segs;
      for (let f = 0; f < 4; ++f) {
        q([a0, -1, f, 0], [a1, -1, f, 0], [a1, 1, f, 0], [a0, 1, f, 0]);
      }
    }
  });
  const inst = [];
  for (let i = 0; i < count; ++i) inst.push(i, 0, 0, 0);
  return setInstances(g, inst);
}

function makeBlocksGeo(perSide, nz) {
  const g = quadSpecGeo((q) => {
    for (let f = 0; f < 5; ++f) {
      q([0, 0, f, 0], [1, 0, f, 0], [1, 1, f, 0], [0, 1, f, 0]);
    }
  });
  const inst = [];
  for (let iz = 0; iz < nz; ++iz) {
    for (let s = 0; s < 2; ++s) {
      const side = s === 0 ? -1 : 1;
      for (let jx = 0; jx < perSide; ++jx) inst.push(side, jx, iz, 0);
    }
  }
  return setInstances(g, inst);
}

export class TunnelScene {
  constructor(shared) {
    this.group = new THREE.Group();
    this.group.visible = false;
    const makeMesh = (geo, uA, uB, { transparent = false, order = 5, grid = [1, 1] } = {}) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          ...shared,
          uA: { value: new THREE.Vector4(...uA) },
          uB: { value: new THREE.Vector4(...uB) },
          uGrid: { value: new THREE.Vector2(...grid) },
        },
        vertexShader: TUBE_VERT, fragmentShader: TUBE_FRAG,
        side: THREE.DoubleSide, transparent, depthWrite: !transparent,
      });
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.renderOrder = order;
      this.group.add(m);
      return m;
    };

    // Parede (3), costelas (0), condutas (1), blocos perto/longe (7), fosso (5), vigas/condutas (6), convés (4).
    makeMesh(makeWallGeo(), [3, 0, 1, 0], [0, 0, 0, 0], { order: 2 });
    makeMesh(makeRibGeo(49), [0, 260, 1, 49], [30, 26, 0, 0], { order: 3 });
    makeMesh(makePipeGeo(28), [1, 0, 1, 28], [16, 26, 0, 0], { order: 4 });
    // Blocos 3D a toda a volta da parede: perto (±1,2 km) e longe (±1,2..3,4 km).
    makeMesh(makeBlocksGeo(140, 76), [7, 0, 1, 0], [0, 0, 20, 32], { order: 5, grid: [140, 76] });
    makeMesh(makeBlocksGeo(78, 56), [7, 1, 1, 0], [0, 0, 36, 80], { order: 6, grid: [78, 56] });
    makeMesh(makeDeckPitGeo(true), [5, 0, 1, 0], [0, 0, 0, 0], { order: 7 });
    makeMesh(makeLongBoxGeo(110), [6, 0, 1, 0], [0, 0, 0, 0], { order: 8 });
    makeMesh(makeDeckPitGeo(false), [4, 0, 1, 0], [0, 0, 0, 0], { transparent: true, order: 9 });
  }
  update(tube) {
    this.group.visible = tube.tunnel;
  }
}
