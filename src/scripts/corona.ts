// 1:1 WebGL2 port of crates/scene/src/scene.wgsl + crates/scene/src/corona.rs
// Supports two spatial modes:
// 1. Hero Disc Stage (Home): centers the corona around the full obsidian lunar disc element
//    with interactive corona.rs Mode presets (downloading, choosing, recording, asking, seeding).
// 2. Ambient Limb (Subpages): calm lower-right horizon arc that never competes with prose.

export type CoronaTheme = 'eclipse' | 'blood';
export type CoronaHue = 'accent' | 'warn' | 'live' | 'deep';
export type PagePreset = 'home' | 'download' | 'guide' | 'plugins' | 'privacy';
export type DiscModeKey = 'downloading' | 'choosing' | 'recording' | 'asking' | 'seeding';

interface LinearPalette {
  light: [number, number, number];
  deep: [number, number, number];
  core: [number, number, number];
}

export interface DiscModeSpec {
  progress: number;
  reach: number;
  strength: number;
  bead: number;
  hue: CoronaHue;
  pace: number;
  spin: boolean;
}

export function calcReach(bytesPerSec: number): number {
  const hundreds = Math.max(0, bytesPerSec) / 1e5;
  return Math.min(1.6, 0.45 + 0.39 * Math.log10(1 + hundreds));
}

export const DISC_MODES: Record<DiscModeKey, DiscModeSpec> = {
  downloading: { progress: 0.56, reach: calcReach(22.3e6), strength: 1.0, bead: 1.0, hue: 'accent', pace: 1.0, spin: false },
  choosing: { progress: 1.0, reach: 0.72, strength: 0.84, bead: 0.0, hue: 'accent', pace: 0.5, spin: false },
  recording: { progress: 0.7, reach: calcReach(6.4e6), strength: 1.0, bead: 1.0, hue: 'live', pace: 1.0, spin: false },
  asking: { progress: 1.0, reach: 0.32, strength: 0.72, bead: 0.0, hue: 'warn', pace: 0.0, spin: false },
  seeding: { progress: 1.0, reach: calcReach(4.8e6), strength: 0.74, bead: 0.0, hue: 'deep', pace: 1.0, spin: false },
};

const PALETTES: Record<CoronaTheme, { ground: [number, number, number]; hues: Record<CoronaHue, LinearPalette> }> = {
  eclipse: {
    ground: [4 / 255, 6 / 255, 10 / 255],
    hues: {
      accent: { light: [0.25, 0.85, 1.0], deep: [0.10, 0.18, 1.0], core: [0.85, 0.97, 1.0] },
      warn: { light: [1.0, 0.42, 0.12], deep: [0.55, 0.12, 0.02], core: [1.0, 0.88, 0.70] },
      live: { light: [1.0, 0.13, 0.16], deep: [0.45, 0.02, 0.06], core: [1.0, 0.85, 0.85] },
      deep: { light: [0.05, 0.13, 1.0], deep: [0.03, 0.05, 0.55], core: [0.72, 0.80, 1.0] },
    },
  },
  blood: {
    ground: [9 / 255, 5 / 255, 4 / 255],
    hues: {
      accent: { light: [1.0, 0.26, 0.05], deep: [0.32, 0.01, 0.015], core: [1.0, 0.80, 0.50] },
      warn: { light: [1.0, 0.68, 0.16], deep: [0.50, 0.20, 0.02], core: [1.0, 0.94, 0.76] },
      live: { light: [1.0, 0.12, 0.33], deep: [0.40, 0.02, 0.10], core: [1.0, 0.85, 0.90] },
      deep: { light: [0.55, 0.016, 0.006], deep: [0.20, 0.005, 0.004], core: [1.0, 0.62, 0.42] },
    },
  },
};

const VS = `#version 300 es
void main() {
  float x = float((gl_VertexID << 1) & 2);
  float y = float(gl_VertexID & 2);
  gl_Position = vec4(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
uniform vec4 u_size;
uniform vec4 u_disc;
uniform vec4 u_arc;
uniform vec3 u_light;
uniform vec3 u_deep;
uniform vec3 u_core;
uniform vec3 u_ground;
out vec4 outColor;
const float TAU = 6.2831853;

float hash(vec3 q) {
  vec3 p = fract(q * 0.3183099 + vec3(0.11, 0.17, 0.13));
  p = p * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
float fbm(vec3 start) {
  vec3 p = start;
  float sum = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amplitude * noise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    amplitude *= 0.5;
  }
  return sum;
}
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3(0.0), vec3(1.0));
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  float phase = u_size.w;
  vec2 center = u_disc.xy;
  float radius = max(u_disc.z, 1.0);
  float strength = u_disc.w;
  float progress = u_arc.x;
  float start = u_arc.y;
  float reach = u_arc.z;
  float bead = u_arc.w;

  vec2 uv = p - center;
  float r = length(uv);
  float d = (r - radius) / radius;
  vec2 dir = uv / max(r, 1e-5);
  vec2 around = 0.7 * vec2(cos(TAU * phase), sin(TAU * phase));

  float warp = fbm(vec3(dir * 2.2 + around * 0.6, d * 1.2));
  float streak = fbm(vec3(dir * 9.0 + warp * 1.6, d * 0.9 - around.x * 0.5 + around.y * 0.3));
  streak = pow(clamp(streak * 1.25, 0.0, 1.0), 3.0) * 2.2;
  float fine = fbm(vec3(dir * 38.0 + warp, d * 3.0 + around.y));
  streak *= 0.65 + 0.7 * fine;
  float outside = max(d, 0.0);

  float along = fract(atan(uv.x, -uv.y) / TAU - start);
  float soft = 0.07 * outside;
  float closed = smoothstep(0.97, 1.0, progress);
  float ends = smoothstep(0.0, 0.012 + soft, along)
    * (1.0 - smoothstep(progress - 0.014 - soft, progress + 0.003, along));
  float lit = mix(ends, 1.0, closed);

  float corona = exp(-outside / ((0.035 + 0.32 * streak) * reach)) * (0.18 + 0.8 * streak);
  float halo = exp(-outside / 0.05);
  float glow = exp(-outside / (0.30 * reach));
  float ambient = exp(-outside / 1.8);

  float w = 0.008;
  vec3 rim = vec3(exp(-abs(d - 0.007) / w), exp(-abs(d) / w), exp(-abs(d + 0.006) / w));
  vec3 base = mix(u_light, u_deep, clamp(d / 0.9, 0.0, 1.0));
  vec3 hdr = (rim * u_core * 3.2 + halo * base * 1.2 + corona * base * 1.15 + glow * u_deep * 0.12) * lit
    + rim * vec3(0.16) * (1.0 - lit)
    + ambient * mix(u_deep, u_light, 0.35) * (0.05 + 0.10 * streak * lit) * min(reach, 1.0);

  if (bead > 0.0) {
    float a = TAU * (start + progress);
    vec2 head = center + radius * vec2(sin(a), -cos(a));
    float q = length(p - head) / radius;
    hdr += u_core * (exp(-q / 0.012) * 6.0 + exp(-q / 0.07) * 0.9) * bead * (1.0 - closed);
  }
  hdr *= smoothstep(-0.01, 0.0, d) * strength;

  vec3 color = pow(aces(hdr), vec3(1.0 / 2.2));
  color += (hash(vec3(p, floor(phase * 720.0))) - 0.5) * 0.035;
  outColor = vec4(max(color, u_ground), 1.0);
}`;

function approach(v: number, target: number, share: number): number {
  const next = v + (target - v) * share;
  return Math.abs(target - next) < 1e-3 ? target : next;
}

interface GlBundle {
  ctx: WebGL2RenderingContext;
  loc: {
    size: WebGLUniformLocation | null;
    disc: WebGLUniformLocation | null;
    arc: WebGLUniformLocation | null;
    light: WebGLUniformLocation | null;
    deep: WebGLUniformLocation | null;
    core: WebGLUniformLocation | null;
    ground: WebGLUniformLocation | null;
  };
}

function setupGl(canvas: HTMLCanvasElement): GlBundle | null {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!gl) {
    document.documentElement.classList.add('no-webgl');
    return null;
  }
  const ctx: WebGL2RenderingContext = gl;

  const compile = (type: number, src: string): WebGLShader | null => {
    const s = ctx.createShader(type);
    if (!s) return null;
    ctx.shaderSource(s, src);
    ctx.compileShader(s);
    if (!ctx.getShaderParameter(s, ctx.COMPILE_STATUS)) {
      console.error('Solen corona shader error:', ctx.getShaderInfoLog(s));
      return null;
    }
    return s;
  };

  const vs = compile(ctx.VERTEX_SHADER, VS);
  const fs = compile(ctx.FRAGMENT_SHADER, FS);
  if (!vs || !fs) {
    document.documentElement.classList.add('no-webgl');
    return null;
  }

  const prog = ctx.createProgram();
  if (!prog) {
    document.documentElement.classList.add('no-webgl');
    return null;
  }
  ctx.attachShader(prog, vs);
  ctx.attachShader(prog, fs);
  ctx.linkProgram(prog);
  if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
    console.error('Solen corona program error:', ctx.getProgramInfoLog(prog));
    document.documentElement.classList.add('no-webgl');
    return null;
  }

  const vao = ctx.createVertexArray();
  ctx.bindVertexArray(vao);
  ctx.useProgram(prog);

  const u = (name: string) => ctx.getUniformLocation(prog, name);
  return {
    ctx,
    loc: {
      size: u('u_size'),
      disc: u('u_disc'),
      arc: u('u_arc'),
      light: u('u_light'),
      deep: u('u_deep'),
      core: u('u_core'),
      ground: u('u_ground'),
    },
  };
}

const getTheme = (): CoronaTheme =>
  document.documentElement.getAttribute('data-theme') === 'blood' ? 'blood' : 'eclipse';

/** Home Hero Stage: centers WebGL2 corona precisely around the interactive full obsidian lunar disc */
export function initHeroDiscCorona(
  canvas: HTMLCanvasElement,
  stageEl: HTMLElement,
  discEl: HTMLElement
): (mode: DiscModeKey) => void {
  const bundle = setupGl(canvas);
  let activeMode: DiscModeKey = 'downloading';
  if (!bundle) {
    return (m: DiscModeKey) => {
      activeMode = m;
    };
  }
  const { ctx, loc } = bundle;

  const reducedMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMedia.matches;
  let rafId = 0;

  let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const rect = stageEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      ctx.viewport(0, 0, w, h);
    }
    if (reducedMotion) renderFrame(performance.now(), true);
  };
  resize();
  new ResizeObserver(resize).observe(stageEl);

  const initPal = PALETTES[getTheme()];
  const m0 = DISC_MODES[activeMode];
  const cur = {
    phase: 0.16,
    turn: 0.0,
    progress: m0.progress,
    reach: m0.reach,
    strength: reducedMotion ? m0.strength : 0.0,
    bead: m0.bead,
    light: [...initPal.hues[m0.hue].light] as [number, number, number],
    deep: [...initPal.hues[m0.hue].deep] as [number, number, number],
    core: [...initPal.hues[m0.hue].core] as [number, number, number],
    ground: [...initPal.ground] as [number, number, number],
  };

  let last = performance.now();

  function renderFrame(now: number, snap = false) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const target = DISC_MODES[activeMode];
    const share = snap || reducedMotion ? 1.0 : 1.0 - Math.exp(-dt / 0.1);

    if (!reducedMotion) {
      cur.phase = (cur.phase + (dt * target.pace) / 24.0) % 1.0;
    }
    if (reducedMotion) {
      cur.turn = 0;
    } else if (target.spin) {
      cur.turn = (cur.turn + dt / 2.4) % 1.0;
    } else if (cur.turn > 0) {
      const nt = approach(cur.turn, 1.0, share);
      cur.turn = nt >= 1.0 ? 0.0 : nt;
    }

    cur.progress = approach(cur.progress, target.progress, share);
    cur.reach = approach(cur.reach, target.reach, share);
    cur.strength = approach(cur.strength, target.strength, share);
    cur.bead = approach(cur.bead, target.bead, share);

    const tp = PALETTES[getTheme()];
    const pal = tp.hues[target.hue];
    for (let i = 0; i < 3; i++) {
      cur.light[i] = approach(cur.light[i], pal.light[i], share);
      cur.deep[i] = approach(cur.deep[i], pal.deep[i], share);
      cur.core[i] = approach(cur.core[i], pal.core[i], share);
      cur.ground[i] = approach(cur.ground[i], tp.ground[i], share);
    }

    const sRect = stageEl.getBoundingClientRect();
    const dRect = discEl.getBoundingClientRect();
    const cx = (dRect.left - sRect.left + dRect.width * 0.5) * dpr;
    const cy = (dRect.top - sRect.top + dRect.height * 0.5) * dpr;
    const rad = dRect.width * 0.5 * dpr;

    ctx.uniform4f(loc.size, canvas.width, canvas.height, 0, cur.phase);
    ctx.uniform4f(loc.disc, cx, cy, rad, cur.strength);
    ctx.uniform4f(loc.arc, cur.progress, cur.turn, cur.reach, cur.bead);
    ctx.uniform3fv(loc.light, cur.light);
    ctx.uniform3fv(loc.deep, cur.deep);
    ctx.uniform3fv(loc.core, cur.core);
    ctx.uniform3fv(loc.ground, cur.ground);
    ctx.drawArrays(ctx.TRIANGLES, 0, 3);
  }

  function loop(now: number) {
    renderFrame(now, false);
    if (!reducedMotion) rafId = requestAnimationFrame(loop);
  }

  reducedMedia.addEventListener('change', (e) => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      cancelAnimationFrame(rafId);
      renderFrame(performance.now(), true);
    } else {
      last = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  });

  window.addEventListener('solen:theme', () => {
    if (reducedMotion) renderFrame(performance.now(), true);
  });

  if (reducedMotion) renderFrame(performance.now(), true);
  else rafId = requestAnimationFrame(loop);

  return (nextMode: DiscModeKey) => {
    activeMode = nextMode;
    if (reducedMotion) renderFrame(performance.now(), true);
  };
}

/** Subpages: subtle lower-right horizon limb matching the desktop settings overlay */
export function initCorona(canvas: HTMLCanvasElement, _preset: PagePreset): void {
  const bundle = setupGl(canvas);
  if (!bundle) return;
  const { ctx, loc } = bundle;

  const reducedMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMedia.matches;
  let rafId = 0;

  let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      ctx.viewport(0, 0, w, h);
    }
    if (reducedMotion) renderFrame(performance.now(), true);
  };
  resize();
  window.addEventListener('resize', resize);

  const initPal = PALETTES[getTheme()];
  const cur = {
    phase: 0.22,
    light: [...initPal.hues.accent.light] as [number, number, number],
    deep: [...initPal.hues.accent.deep] as [number, number, number],
    core: [...initPal.hues.accent.core] as [number, number, number],
    ground: [...initPal.ground] as [number, number, number],
    strength: reducedMotion ? 0.36 : 0.0,
  };

  let last = performance.now();

  function renderFrame(now: number, snap = false) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const share = snap || reducedMotion ? 1.0 : 1.0 - Math.exp(-dt / 0.14);
    const narrow = window.innerWidth < 900;

    if (!reducedMotion) {
      cur.phase = (cur.phase + (dt * 0.4) / 24.0) % 1.0;
    }
    cur.strength = approach(cur.strength, narrow ? 0.24 : 0.38, share);

    const tp = PALETTES[getTheme()];
    for (let i = 0; i < 3; i++) {
      cur.light[i] = approach(cur.light[i], tp.hues.accent.light[i], share);
      cur.deep[i] = approach(cur.deep[i], tp.hues.accent.deep[i], share);
      cur.core[i] = approach(cur.core[i], tp.hues.accent.core[i], share);
      cur.ground[i] = approach(cur.ground[i], tp.ground[i], share);
    }

    // Disc sits just outside bottom-right corner casting a quiet horizon arc
    const cx = window.innerWidth * (narrow ? 1.2 : 1.06) * dpr;
    const cy = window.innerHeight * (narrow ? 0.96 : 0.92) * dpr;
    const rad = Math.min(340, Math.max(180, window.innerWidth * 0.23)) * dpr;

    ctx.uniform4f(loc.size, canvas.width, canvas.height, 0, cur.phase);
    ctx.uniform4f(loc.disc, cx, cy, rad, cur.strength);
    ctx.uniform4f(loc.arc, 1.0, 0.0, 0.5, 0.0);
    ctx.uniform3fv(loc.light, cur.light);
    ctx.uniform3fv(loc.deep, cur.deep);
    ctx.uniform3fv(loc.core, cur.core);
    ctx.uniform3fv(loc.ground, cur.ground);
    ctx.drawArrays(ctx.TRIANGLES, 0, 3);
  }

  function loop(now: number) {
    renderFrame(now, false);
    if (!reducedMotion) rafId = requestAnimationFrame(loop);
  }

  reducedMedia.addEventListener('change', (e) => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      cancelAnimationFrame(rafId);
      renderFrame(performance.now(), true);
    } else {
      last = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  });

  window.addEventListener('solen:theme', () => {
    if (reducedMotion) renderFrame(performance.now(), true);
  });

  if (reducedMotion) renderFrame(performance.now(), true);
  else rafId = requestAnimationFrame(loop);
}
