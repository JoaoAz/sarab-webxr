// Cronologia da Sarāb: lê public/data/timeline.json e responde, para qualquer tempo da faixa, em que fase
// se está, quanto falta para a seguinte e com que parâmetros visuais (já misturados nas transições).
// Lógica pura: não depende do three.js, para poder ser portada para outro motor.

export const smooth = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const lerp = (a, b, x) => a + (b - a) * x;

// sRGB hexadecimal → RGB linear (o que os shaders esperam).
export function hexLinear(h) {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
}
// Azimute/elevação em graus → vetor unitário (−z em frente, +x à direita, +y para cima).
export function direction(azimuthDeg, elevationDeg) {
  const a = azimuthDeg * Math.PI / 180, e = elevationDeg * Math.PI / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

const ASTRO_KINDS = ['moon', 'planet', 'sun'];

// Uma fase do JSON → dicionário plano de números e vetores, para se poder misturar campo a campo.
function flatten(p) {
  const a = p.astro || { kind: 'none' };
  const o = {
    skyZenith: hexLinear(p.sky.zenith), skyHorizon: hexLinear(p.sky.horizon), skyGlow: hexLinear(p.sky.glow),
    glowHeight: p.sky.glowHeight ?? 0.15, stars: p.sky.stars ?? 0,
    astroDir: direction(a.azimuth ?? 0, a.elevation ?? 20), astroSize: a.kind === 'none' ? 0 : (a.size ?? 2),
    astroColor: hexLinear(a.color || '#FFFFFF'), astroHalo: a.halo ?? 0.4, astroVeil: a.veil ?? 0,
    astroSecondDir: direction(a.second?.azimuth ?? 0, a.second?.elevation ?? 30), astroSecondSize: a.second?.size ?? 0,
    lightColor: hexLinear(p.light.color), lightIntensity: p.light.intensity, lightDir: direction(p.light.azimuth, p.light.elevation),
    ambientSky: hexLinear(p.ambient.sky), ambientGround: hexLinear(p.ambient.ground), ambientIntensity: p.ambient.intensity,
    fogColor: hexLinear(p.fog.color), fogDensity: p.fog.density, fogFalloff: p.fog.heightFalloff,
    sandColor: hexLinear(p.sand.color), sandRipple: p.sand.ripple, sandGlint: p.sand.glint,
    mistColor: hexLinear(p.mist.color), mistOpacity: p.mist.opacity,
    dustColor: hexLinear(p.dust.color), dustAmount: p.dust.amount,
    exposure: p.exposure ?? 1, astroFade: 1,
    sparks: p.sparks ?? 0, sparkFall: p.sparkFall ?? 0, sparkColor: hexLinear(p.sparkColor || '#FFB868'),
    reverbDecay: p.reverb?.decay ?? 2.5, reverbDamp: p.reverb?.damp ?? 0.5, reverbWet: p.reverb?.wet ?? 0.25, reverbMusic: p.reverb?.music ?? 0,
  };
  for (const k of ASTRO_KINDS) o['astro_' + k] = a.kind === k ? 1 : 0;
  return o;
}
// Os astros não deslizam nem mudam de tamanho a meio de uma transição (perdia-se a noção de escala): o da fase
// anterior apaga-se na primeira metade e o novo acende-se, já no seu lugar, na segunda. Se for o mesmo astro
// no mesmo sítio, fica como está.
const ASTRO_KEYS = ['astroDir', 'astroSize', 'astroColor', 'astroHalo', 'astroVeil', 'astroSecondDir', 'astroSecondSize', ...ASTRO_KINDS.map((k) => 'astro_' + k)];
function mix(a, b, x) {
  const o = {};
  for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((v, i) => lerp(v, b[k][i], x)) : lerp(a[k], b[k], x);
  const same = ASTRO_KEYS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
  if (!same) {
    const src = x < 0.5 ? a : b;
    for (const k of ASTRO_KEYS) o[k] = Array.isArray(src[k]) ? [...src[k]] : src[k];
    o.astroFade = x < 0.5 ? smooth(0.5, 0.0, x) : smooth(0.5, 1.0, x);
  }
  // As direções misturadas voltam a ser unitárias.
  for (const k of ['astroDir', 'astroSecondDir', 'lightDir']) { const v = o[k], l = Math.hypot(...v) || 1; o[k] = v.map((c) => c / l); }
  return o;
}

export class Timeline {
  constructor(doc) {
    this.doc = doc;
    this.duration = doc.duration;
    this.bpm = doc.bpm; this.beatsPerBar = doc.beatsPerBar ?? 4;
    this.eyeHeight = doc.camera.eyeHeight ?? 1.25;
    this.phases = doc.phases.map((p, i) => ({ ...p, index: i, params: flatten(p) }));
    // Distância percorrida pelo dolly, integrada a partir das chaves de velocidade (passos de 50 ms).
    this.step = 0.05;
    const keys = doc.camera.speedKeys;
    const speed = (t) => {
      if (t <= keys[0][0]) return keys[0][1];
      for (let i = 0; i + 1 < keys.length; ++i)
        if (t < keys[i + 1][0]) return lerp(keys[i][1], keys[i + 1][1], smooth(keys[i][0], keys[i + 1][0], t));
      return keys[keys.length - 1][1];
    };
    this.speed = speed;
    const n = Math.ceil(this.duration / this.step) + 2;
    this.distance = new Float64Array(n);
    for (let i = 1; i < n; ++i) this.distance[i] = this.distance[i - 1] + 0.5 * (speed((i - 1) * this.step) + speed(i * this.step)) * this.step;
  }
  static async load(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return new Timeline(await r.json());
  }
  // Metros percorridos ao tempo t (o dolly avança em −z).
  travelled(t) {
    const f = Math.min(Math.max(t, 0), this.duration) / this.step, i = Math.floor(f);
    return lerp(this.distance[i], this.distance[i + 1], f - i);
  }
  // Tempo em que o dolly passa por uma distância (inverso de travelled), para colocar objetos.
  timeAtDistance(d) {
    let lo = 0, hi = this.distance.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.distance[m] < d) lo = m; else hi = m; }
    const span = this.distance[hi] - this.distance[lo] || 1;
    return (lo + (d - this.distance[lo]) / span) * this.step;
  }
  phaseIndex(t) {
    let i = 0;
    while (i + 1 < this.phases.length && t >= this.phases[i + 1].start) ++i;
    return i;
  }
  phase(t) { return this.phases[this.phaseIndex(t)]; }
  byId(id) { return this.phases.find((p) => p.id === id); }
  // Parâmetros visuais ao tempo t. Uma transição «blend» mistura a fase anterior com a atual durante
  // transition.seconds a partir do início. Uma transição «portal» é contínua e centrada na travessia: começa
  // transition.before segundos antes (10 por omissão) e acaba transition.seconds depois (20), com um leve
  // espessar da bruma à volta do plano do portal. O mundo é um só: o que está do outro lado já existe e vê-se
  // pela abertura; só a luz, o céu e a atmosfera mudam, devagar.
  params(t) {
    const o = this.blended(t);
    // Astros grandes entram e saem muito devagar (astro.appear / astro.vanish, em segundos, no timeline.json),
    // por cima do apagar/acender curto das transições.
    const i = this.phaseIndex(t), p = this.phases[i];
    // Compara tamanho e tipo (a direção é renormalizada na mistura e não servia).
    const same = o.astroSize === p.params.astroSize && o.astro_moon === p.params.astro_moon && o.astro_planet === p.params.astro_planet && o.astro_sun === p.params.astro_sun;
    const shown = same ? p : this.phases[i - 1];
    const a = shown?.astro;
    if (!a) return o;
    let r = o;
    if (a.appear > 0 || a.vanish > 0) {
      let env = 1;
      if (a.appear > 0) env *= smooth(shown.start, shown.start + a.appear, t);
      if (a.vanish > 0) env *= 1 - smooth(shown.end - a.vanish, shown.end, t);
      r = { ...r, astroFade: (r.astroFade ?? 1) * env };
    }
    // Ocaso (astro.set): o astro desce devagar até abaixo do horizonte, como um pôr do sol, entre set.from e
    // set.to (s), até set.elevation (graus); o segundo astro desce o mesmo. Perto do horizonte a cor vai para
    // set.color, se houver.
    if (a.set) {
      const s = a.set, f0 = s.from ?? shown.start, f1 = s.to ?? shown.end;
      // Arranca devagar e depois desce a velocidade constante, como um astro a sério.
      const l = Math.min(1, Math.max(0, (t - f0) / (f1 - f0))), x = (l < 0.25 ? 2 * l * l : l - 0.125) / 0.875;
      const e0 = a.elevation ?? 20, e = lerp(e0, s.elevation ?? -10, x), de = e - e0;
      r = { ...r, astroDir: direction(a.azimuth ?? 0, e) };
      // A luz da lua desce com ela (sombras mais compridas), sem passar abaixo de 3°.
      if (shown === p && t > (s.from ?? p.start) && p.light && Math.abs((p.light.azimuth ?? 0) - (a.azimuth ?? 0)) < 1) r.lightDir = direction(p.light.azimuth, Math.max(3, p.light.elevation + de));
      if (a.second) r.astroSecondDir = direction(a.second.azimuth ?? 0, (a.second.elevation ?? 30) + de);
      if (s.color) {
        const w = 1 - smooth(-2, s.warmFrom ?? 12, e), c = hexLinear(s.color);
        r.astroColor = r.astroColor.map((v, k) => lerp(v, c[k], w));
      }
    }
    return r;
  }
  blended(t) {
    const i = this.phaseIndex(t), p = this.phases[i], n = this.phases[i + 1];
    const ntr = n?.transition;
    if (ntr?.type === 'portal' && t > n.start - (ntr.before ?? 10)) return this.portalBlend(n, t, ntr);
    const tr = p.transition || { type: 'blend', seconds: 0 };
    if (tr.type === 'portal') return i > 0 ? this.portalBlend(p, t, tr) : p.params;
    if (i === 0 || !(tr.seconds > 0)) return p.params;
    const x = smooth(p.start, p.start + tr.seconds, t);
    return x >= 1 ? p.params : mix(this.phases[i - 1].params, p.params, x);
  }
  portalBlend(p, t, tr) {
    const pre = tr.before ?? 10, post = tr.seconds ?? 20;
    const x = smooth(p.start - pre, p.start + post, t);
    if (x >= 1) return p.params;
    const prev = this.phases[p.index - 1].params;
    const o = x <= 0 ? { ...prev } : mix(prev, p.params, x);
    const k = Math.max(0, 1 - Math.abs(t - p.start) / 9);
    o.fogDensity += 0.03 * k * k;
    o.mistOpacity = Math.min(1, o.mistOpacity + 0.25 * k);
    return o;
  }
  // Fade final para preto (fadeOut na última fase).
  fade(t) {
    const last = this.phases[this.phases.length - 1];
    return last.fadeOut ? 1 - smooth(last.fadeOut.start, last.fadeOut.end, t) : 1;
  }
  // Que fases estão «presentes» (para o perfil de resposta ao olhar decidir que famílias existem).
  present(id, t) { const p = this.byId(id); return !!p && t >= p.start && t < p.end; }
  describe(t) {
    const p = this.phase(t), next = this.phases[p.index + 1];
    return `${p.name}${next ? ` → ${next.name} em ${(next.start - t).toFixed(1)} s` : ''}`;
  }
}

const smooth01 = (a, b, t) => {
  const x = Math.min(1, Math.max(0, (t - a) / Math.max(b - a, 1e-3)));
  return x * x * (3 - 2 * x);
};

// O final (timeline.json «tube»): o deserto era uma simulação e falha aos glitches até só restar o túnel.
export function tubeAt(timeline, t) {
  const s = { invert: 0, ghost: 0, detune: 1, radius: 900, colour: 0, frozen: -1, systems: 0, lift: 0, tunnel: false };
  const j = timeline?.doc?.tube;
  if (!j) return s;
  s.radius = j.radius ?? 900;
  const freeze = j.freezeFrom ?? 404, gone = j.shrinkTo ?? 458, shrink = j.shrinkFrom ?? 446;
  if (t >= freeze) s.frozen = freeze;
  s.colour = smooth01(j.colourFrom ?? 409, j.colourFull ?? 432, t);
  const fullAt = j.fullAt ?? 0.35;
  const a0 = j.attack ?? 0.25, a1 = j.attackPerSecond ?? 0.2;
  const b0 = j.release ?? 0.5, b1 = j.releasePerSecond ?? 0.4;
  const ghostLead = j.ghostLead ?? 1.2, ghostMax = j.ghost ?? 0.35;
  const invLen = j.invert ?? 0.35;
  let fail = 0;
  if (Array.isArray(j.dropouts)) {
    for (const [s0, len] of j.dropouts) {
      const il = invLen * (0.5 + 0.5 * Math.min(len, 1)), f0 = s0 + il;
      const depth = Math.min(1, len / fullAt), A = a0 + a1 * Math.min(len, 2), B = b0 + b1 * Math.min(len, 2);
      fail = Math.max(fail, depth * smooth01(f0, f0 + A, t) * (1 - smooth01(f0 + A + len, f0 + A + len + B, t)));
      s.ghost = Math.max(s.ghost, ghostMax * Math.sqrt(depth) * smooth01(s0 - ghostLead, s0, t) * (1 - smooth01(f0 + A + len, f0 + A + len + B + 0.4, t)));
      s.invert = Math.max(s.invert, Math.sqrt(depth) * smooth01(s0, s0 + 0.015, t) * (1 - smooth01(f0, f0 + A, t)));
      s.colour = Math.max(s.colour, 0.85 * depth * smooth01(f0, f0 + A, t) * (1 - smooth01(f0 + A + len, f0 + A + len + B + 1, t)));
    }
  }
  s.ghost = Math.max(Math.max(s.ghost, fail), smooth01(shrink, gone, t));
  if (t >= gone) { s.ghost = 1; s.invert = 0; }
  const dt0 = j.detuneFrom ?? 404, two = Math.PI * 2;
  const sag = 1 - 0.07 * smooth01(dt0, gone - 6, t) - 0.08 * smooth01(gone - 6, gone, t);
  s.detune = sag * (1 - (0.0207 * Math.cos(two * 0.55 * t) + 0.032 * Math.cos(two * 1.7 * t + 1)) * smooth01(dt0, gone, t));
  s.tunnel = s.ghost > 0.001;
  s.systems = smooth01(j.systemsFrom ?? 400, j.systemsFull ?? 402, t);
  s.lift = s.radius * (j.lift ?? 0) * smooth01(j.liftFrom ?? 495, j.liftTo ?? 550, t);
  return s;
}

// Tom da imagem (timeline.json «grade»): [preto e branco, contraste, vermelho].
export function gradeAt(timeline, t) {
  const keys = timeline?.doc?.grade?.keys;
  if (!Array.isArray(keys)) return [0, 0, 0];
  for (let i = 0; i + 1 < keys.length; ++i) {
    const t0 = keys[i][0], t1 = keys[i + 1][0];
    if (t < t0 || t > t1) continue;
    let k = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
    k = k * k * (3 - 2 * k);
    return [0, 1, 2].map((c) => keys[i][c + 1] + (keys[i + 1][c + 1] - keys[i][c + 1]) * k);
  }
  return [0, 0, 0];
}

// Nuvem aos pés (timeline.json «footCloud»): { opacity, radius, thickness }.
export function footCloudAt(timeline, t) {
  const f = timeline?.doc?.footCloud;
  if (!f) return { opacity: 0, radius: 2.6, thickness: 0.45 };
  let opacity = f.opacity ?? 0.85;
  const radius = f.radius ?? 2.6, thickness = f.thickness ?? 0.45;
  const k = f.keys;
  if (Array.isArray(k) && k.length) {
    let m = k[k.length - 1][1];
    if (t <= k[0][0]) m = k[0][1];
    else {
      for (let i = 0; i + 1 < k.length; ++i) {
        const t0 = k[i][0], t1 = k[i + 1][0];
        if (t >= t0 && t < t1) {
          const x = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
          m = k[i][1] + (k[i + 1][1] - k[i][1]) * x;
          break;
        }
      }
    }
    opacity *= m;
  }
  return { opacity, radius, thickness };
}
