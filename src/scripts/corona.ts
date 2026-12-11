// The accent palettes and fragment shader match the desktop eclipse and blood moon scenes.
const palettes = {
  eclipse: { ground: [4 / 255, 6 / 255, 10 / 255], light: [0.25, 0.85, 1], deep: [0.10, 0.18, 1], core: [0.85, 0.97, 1] },
  blood: { ground: [9 / 255, 5 / 255, 4 / 255], light: [1, 0.26, 0.05], deep: [0.32, 0.01, 0.015], core: [1, 0.80, 0.50] },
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
    powerPreference: 'low-power',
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

export function initCorona(canvas: HTMLCanvasElement) {
  const bundle = setupGl(canvas);
  if (!bundle) return;
  const { ctx, loc } = bundle;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false;
  let frame = 0;
  let lastDraw = 0;

  function draw(now: number) {
    const dpr = Math.min(devicePixelRatio, 1.25);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      ctx.viewport(0, 0, w, h);
    }
    const color = palettes[document.documentElement.dataset.theme === 'blood' ? 'blood' : 'eclipse'];
    ctx.uniform4f(loc.size, w, h, 0, motion.matches ? 0.22 : (now / 60000) % 1);
    ctx.uniform4f(loc.disc, w * 1.04, h * 1.12, Math.min(w * 0.28, h * 0.58), 0.37);
    ctx.uniform4f(loc.arc, 1, 0, 0.6, 0);
    ctx.uniform3fv(loc.light, color.light);
    ctx.uniform3fv(loc.deep, color.deep);
    ctx.uniform3fv(loc.core, color.core);
    ctx.uniform3fv(loc.ground, color.ground);
    ctx.drawArrays(ctx.TRIANGLES, 0, 3);
  }
  function tick(now: number) {
    if (now - lastDraw >= 1000 / 24) {
      draw(now);
      lastDraw = now;
    }
    frame = requestAnimationFrame(tick);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    if (!visible || document.hidden) return;
    draw(performance.now());
    if (!motion.matches) frame = requestAnimationFrame(tick);
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  }).observe(canvas);
  new ResizeObserver(refresh).observe(canvas);
  motion.addEventListener('change', refresh);
  window.addEventListener('solen:theme', refresh);
  document.addEventListener('visibilitychange', refresh);
}
