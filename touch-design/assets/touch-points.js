// touch-points.js: a TouchDesigner-style operator network in dependency-free WebGL1.
//
//   moviefilein (img / canvas) -> lumadepth (z = luma) -> noise -> instance (points) -> feedback (trails) -> out
//
// Plain media is the default: root gets `liveClass` only once WebGL compiles and the source pixels are sampled.
// If WebGL is missing, a shader fails, or CORS blocks pixel reads, the plain image stays untouched.
//
// Options for createPointField (defaults in brackets):
//   root        container that holds the source and canvas; gets liveClass while live
//   source      <img> or <canvas> to sample pixels from (same-origin, or CORS with crossorigin="anonymous")
//   canvas      overlay <canvas> covering root, aria-hidden
//   cols        grid columns sampled on desktop (reduced automatically on low-power devices)   [148]
//   depth       extrusion strength along Z when the depth operator is on                       [0.42]
//   noise       ambient + cursor noise strength                                                [1]
//   decay       feedback trail persistence, 0 to 0.92                                          [0.78]
//   pointSize   base point diameter in CSS px at 460 px canvas width                           [2.4]
//   idle        true for slow continuous sway while on screen; false sleeps when still         [false]
//   assemble    'instant' | 'scroll' (rise from a flat plane as the section enters)            ['instant']
//   ops         initial operator toggles: { source: false, depth: true, noise: true, feedback: true, scanline: false }
//   bg, fg, accent, accentLight   hex colours or functions read on setTheme()
//   dprCap      highest pixel ratio for the canvas                                             [1.5]
//   liveClass   ['points-live']
//   onReady     called with { points } once the point cloud is uploaded
//
// Returns { setOps(patch), setTheme(), wake(), stats(), destroy() }.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const val = (x) => (typeof x === 'function' ? x() : x);
const reducedMedia = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null);
const isLowPower = () => typeof window !== 'undefined' &&
  ((typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ||
    window.innerWidth < 768 || (navigator.hardwareConcurrency ?? 8) <= 4);

/** Parses #rgb, #rrggbb or rgb(r, g, b) into normalized [r, g, b]. */
function parseRgb(str, fallback) {
  const s = (str || '').trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (m) return [clamp(+m[1] / 255, 0, 1), clamp(+m[2] / 255, 0, 1), clamp(+m[3] / 255, 0, 1)];
  return fallback;
}
const rgbLuma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/* Simplex 3D noise — Ashima Arts / Stefan Gustavson (MIT). */
const SNOISE = `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));
  vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);
  vec3 l=1.0-g;
  vec3 i1=min(g.xyz,l.zxy);
  vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;
  vec3 x2=x0-i2+C.yyy;
  vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;
  vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);
  vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;
  vec4 y=y_*ns.x+ns.yyyy;
  vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);
  vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;
  vec4 s1=floor(b1)*2.0+1.0;
  vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
  vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);
  vec3 p1=vec3(a0.zw,h.y);
  vec3 p2=vec3(a1.xy,h.z);
  vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
  m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const POINTS_VS = `
precision highp float;
attribute vec4 aData; // u, v, luma, seed
uniform float uTime, uAspect, uSrcAspect, uAssemble, uDepth, uNoise, uYaw, uPitch, uSize, uHover, uVel;
uniform vec2 uMouse;
uniform vec3 uFg, uAccent, uAccentLight;
varying vec4 vCol;
${SNOISE}
vec3 orbit(vec3 p, float yaw, float pitch) {
  float cy = cos(yaw), sy = sin(yaw);
  p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  float cx = cos(pitch), sx = sin(pitch);
  return vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
}
vec2 toNdc(vec3 p, float aspect) {
  return vec2(p.x / aspect, p.y) * 2.55 / (2.2 - p.z);
}
void main() {
  float u = aData.x, v = aData.y, l = aData.z, s = aData.w;
  float spanX = min(1.0, uSrcAspect);
  float spanY = spanX / max(uSrcAspect, 0.01);
  vec3 face = vec3((u - 0.5) * spanX * 1.15, (0.5 - v) * spanY * 1.15, (l - 0.45) * uDepth);
  vec3 plane = vec3((u - 0.5) * 2.2, -0.78 + snoise(vec3(u * 3.0, v * 3.0, uTime * 0.1)) * 0.03 * uNoise, (v - 0.5) * 1.5);
  float a = clamp(uAssemble * 1.8 - s * 0.7, 0.0, 1.0);
  a = a * a * (3.0 - 2.0 * a);

  // Measure cursor disturbance before noise so interaction stays locked to the hand.
  vec2 d = toNdc(orbit(mix(plane, face, a), uYaw, uPitch), uAspect) - uMouse;
  d.x *= uAspect;
  float fall = exp(-dot(d, d) / 0.035) * uHover;

  if (uNoise > 0.001) {
    vec3 q = vec3(face.xy * 3.0, uTime * 0.14);
    float amp = (0.002 + 0.004 * (1.0 - l)) + fall * (0.045 + uVel * 0.075);
    face += vec3(snoise(q), snoise(q + 17.1), snoise(q + 31.7)) * amp * uNoise;
  }

  vec3 p = orbit(mix(plane, face, a), uYaw, uPitch);
  vec2 ndc = toNdc(p, uAspect) + (d / max(length(d), 1e-4)) * fall * 0.012 * vec2(1.0 / uAspect, 1.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  float lum = mix(0.5, l, a);
  float node = step(0.994, s) * a;
  gl_PointSize = uSize * (2.2 / (2.2 - p.z)) * (0.22 + lum * 0.92) * (1.0 + node * 0.55);

  vec3 col = mix(uFg, uAccent, clamp(fall * (0.35 + uVel * 2.4), 0.0, 1.0));
  col = mix(col, uAccentLight, node * 0.85);
  vCol = vec4(col, (0.12 + lum * 0.88) * mix(0.3, 1.0, a));
}`;

const POINTS_FS = `
precision mediump float;
varying vec4 vCol;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.25, 0.05, dot(c, c));
  gl_FragColor = vec4(vCol.rgb * vCol.a * a, 1.0);
}`;

const QUAD_VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// feedback TOP: keep the brighter of this frame and the decaying, gently drifting past.
// Subtracting 2/255 prevents 8-bit quantization from leaving permanent faint grey ghost trails.
const FEEDBACK_FS = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uCur, uPrev;
uniform float uDecay;
void main() {
  vec3 cur = texture2D(uCur, vUv).rgb;
  vec2 uv = (vUv - 0.5) * 0.996 + 0.5 - vec2(0.0, 0.0014);
  vec3 prev = max(texture2D(uPrev, uv).rgb * uDecay - 2.0 / 255.0, 0.0);
  gl_FragColor = vec4(max(cur, prev), 1.0);
}`;

// out TOP: tone-map onto the ground. Dark themes add light; light themes absorb into paper ink.
const OUT_FS = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec3 uBg;
uniform vec2 uRes;
uniform float uLightMode, uScan;
void main() {
  vec3 c = texture2D(uTex, vUv).rgb;
  c = 1.0 - exp(-c * 1.65);
  float scan = mix(1.0, 0.94 + 0.06 * sin(vUv.y * uRes.y * 1.5708), uScan);
  vec3 outCol = uLightMode > 0.5 ? max(uBg - c * scan, 0.0) : min(uBg + c * scan, 1.0);
  gl_FragColor = vec4(outCol, 1.0);
}`;

function compileProgram(gl, vsSrc, fsSrc) {
  const make = (type, src) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { gl.deleteShader(sh); return null; }
    return sh;
  };
  const v = make(gl.VERTEX_SHADER, vsSrc), f = make(gl.FRAGMENT_SHADER, fsSrc);
  if (!v || !f) { if (v) gl.deleteShader(v); if (f) gl.deleteShader(f); return null; }
  const prog = gl.createProgram();
  if (!prog) { gl.deleteShader(v); gl.deleteShader(f); return null; }
  gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog);
  gl.deleteShader(v); gl.deleteShader(f);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.deleteProgram(prog); return null; }
  return prog;
}

export function createPointField(o) {
  const root = o.root, src = o.source, canvas = o.canvas, live = o.liveClass || 'points-live';
  const restore = () => root && root.classList.remove(live);
  const noop = { setOps() {}, setTheme() {}, wake() {}, stats: () => ({ points: 0, yaw: 0, pitch: 0, ready: false }), destroy: restore };
  if (!root || !src || !canvas) return noop;
  restore();

  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
  if (!gl) return noop;
  const pointsProg = compileProgram(gl, POINTS_VS, POINTS_FS);
  const feedbackProg = compileProgram(gl, QUAD_VS, FEEDBACK_FS);
  const outProg = compileProgram(gl, QUAD_VS, OUT_FS);
  if (!pointsProg || !feedbackProg || !outProg) return noop;

  const uloc = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
  const up = uloc(pointsProg, ['uTime', 'uAspect', 'uSrcAspect', 'uAssemble', 'uDepth', 'uNoise', 'uYaw', 'uPitch', 'uSize', 'uHover', 'uVel', 'uMouse', 'uFg', 'uAccent', 'uAccentLight']);
  const uf = uloc(feedbackProg, ['uCur', 'uPrev', 'uDecay']);
  const uo = uloc(outProg, ['uTex', 'uBg', 'uRes', 'uLightMode', 'uScan']);

  const opt = {
    cols: o.cols ?? 148,
    depth: o.depth ?? 0.42,
    noise: o.noise ?? 1,
    decay: clamp(o.decay ?? 0.78, 0, 0.92),
    pointSize: o.pointSize ?? 2.4,
    idle: Boolean(o.idle),
    assemble: o.assemble ?? 'instant',
    dprCap: o.dprCap ?? 1.5,
  };
  const ops = {
    source: false, depth: true, noise: true, feedback: true, scanline: false,
    ...(o.ops || {}),
  };

  const isImage = typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement;
  const mq = reducedMedia();
  const low = isLowPower();
  let reduced = Boolean(mq && mq.matches);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const dataBuf = gl.createBuffer();
  let count = 0, srcAspect = 1, dpr = 1, targets = [], destroyed = false, ready = false, failed = false;
  let raf = 0, last = 0, near = false, running = false, trailCooldown = 0;

  const s = {
    time: reduced ? 12 : 0,
    assemble: reduced || opt.assemble === 'instant' ? 1 : 0,
    depth: ops.depth ? opt.depth : 0,
    noise: ops.noise ? opt.noise : 0,
    decay: reduced || !ops.feedback ? 0 : opt.decay,
    yaw: 0, pitch: 0, hover: 0, vel: 0, mx: 0, my: 0, tmx: 0, tmy: 0, inside: false,
  };

  const readTheme = () => {
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(root) : null;
    const tok = (n) => (cs ? cs.getPropertyValue(n).trim() : '');
    const bg = parseRgb(val(o.bg) || tok('--paper') || tok('--bg'), [0.047, 0.047, 0.043]);
    const fg = parseRgb(val(o.fg) || tok('--ink') || tok('--fg'), [0.925, 0.906, 0.875]);
    const accent = parseRgb(val(o.accent) || tok('--accent'), [0.231, 0.51, 0.965]);
    const accentLight = parseRgb(val(o.accentLight) || tok('--accent-light'), [0.376, 0.647, 0.98]);
    const lightMode = rgbLuma(bg) >= 0.5;
    // In light mode, draw ink absorption (bg - target) so additive points + max() feedback darken cleanly on paper.
    const drawFg = lightMode ? bg.map((v, i) => Math.max(0, v - fg[i])) : fg;
    const drawAccent = lightMode ? bg.map((v, i) => Math.max(0, v - accent[i])) : accent;
    const drawLight = lightMode ? bg.map((v, i) => Math.max(0, v - accentLight[i])) : accentLight;

    gl.useProgram(pointsProg);
    gl.uniform3fv(up.uFg, drawFg);
    gl.uniform3fv(up.uAccent, drawAccent);
    gl.uniform3fv(up.uAccentLight, drawLight);
    gl.useProgram(outProg);
    gl.uniform3fv(uo.uBg, bg);
    gl.uniform1f(uo.uLightMode, lightMode ? 1 : 0);
    gl.uniform1f(uo.uScan, ops.scanline ? 1 : 0);
    gl.uniform1i(uo.uTex, 0);
    gl.useProgram(feedbackProg);
    gl.uniform1i(uf.uCur, 0);
    gl.uniform1i(uf.uPrev, 1);
  };

  const makeTarget = (w, h) => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb };
  };

  const size = () => {
    if (destroyed) return;
    dpr = Math.min(window.devicePixelRatio || 1, opt.dprCap);
    const w = Math.max(1, Math.round((canvas.clientWidth || root.clientWidth || 300) * dpr));
    const h = Math.max(1, Math.round((canvas.clientHeight || root.clientHeight || 300) * dpr));
    if (canvas.width === w && canvas.height === h && targets.length === 3) return;
    canvas.width = w; canvas.height = h;
    for (const t of targets) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    targets = [makeTarget(w, h), makeTarget(w, h), makeTarget(w, h)];
    gl.useProgram(outProg);
    gl.uniform2f(uo.uRes, w, h);
  };

  const sampleSource = () => {
    if (destroyed || failed) return false;
    const nw = isImage ? src.naturalWidth : src.width;
    const nh = isImage ? src.naturalHeight : src.height;
    if (!nw || !nh || (isImage && !src.complete)) return false;
    srcAspect = nw / nh;
    const cols = Math.max(24, Math.round(low ? opt.cols * 0.68 : opt.cols));
    const rows = Math.max(24, Math.round(cols / srcAspect));
    const off = document.createElement('canvas');
    off.width = cols; off.height = rows;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    let px;
    try { ctx.drawImage(src, 0, 0, cols, rows); px = ctx.getImageData(0, 0, cols, rows).data; } catch {
      // Cross-origin image without CORS: fall back to the plain image.
      failed = true; destroy(); return false;
    }

    const raw = (i) => (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
    const lumas = [];
    for (let i = 0; i < cols * rows; i++) if (px[i * 4 + 3] > 60) lumas.push(raw(i));
    if (!lumas.length) return false;
    lumas.sort((a, b) => a - b);
    const lo = lumas[Math.floor(lumas.length * 0.02)] ?? 0;
    const hi = Math.max(lo + 0.05, lumas[Math.floor(lumas.length * 0.98)] ?? 1);
    const norm = (i) => clamp((raw(i) - lo) / (hi - lo), 0, 1);

    // Deterministic hash avoids flickering differences between reloads.
    let seed = 1337;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    const data = new Float32Array(lumas.length * 4);
    let idx = 0;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (px[i * 4 + 3] <= 60) continue;
        const jx = (rnd() - 0.5) * 0.35, jy = (rnd() - 0.5) * 0.35;
        const fade = (1 - smooth(0.84, 1, y / rows)) * smooth(0, 0.06, x / cols) * (1 - smooth(0.94, 1, x / cols));
        const luma = Math.pow(norm(i), 0.9) * (px[i * 4 + 3] / 255) * (0.25 + 0.75 * fade);
        data.set([(x + 0.5 + jx) / cols, (y + 0.5 + jy) / rows, luma, rnd()], idx * 4);
        idx++;
      }
    }
    count = idx;
    gl.bindBuffer(gl.ARRAY_BUFFER, dataBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    ready = true;
    if (!ops.source) root.classList.add(live);
    if (o.onReady) o.onReady({ points: count });
    return true;
  };

  const drawQuad = (prog) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(aPos);
  };

  const draw = () => {
    if (!count || targets.length < 3 || destroyed) return;
    const [cur, prevT, dst] = targets;
    gl.viewport(0, 0, canvas.width, canvas.height);

    // instance1: points into cur
    gl.bindFramebuffer(gl.FRAMEBUFFER, cur.fb);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(pointsProg);
    const aData = gl.getAttribLocation(pointsProg, 'aData');
    gl.bindBuffer(gl.ARRAY_BUFFER, dataBuf);
    gl.enableVertexAttribArray(aData);
    gl.vertexAttribPointer(aData, 4, gl.FLOAT, false, 0, 0);
    gl.uniform1f(up.uTime, s.time);
    gl.uniform1f(up.uAspect, canvas.width / canvas.height);
    gl.uniform1f(up.uSrcAspect, srcAspect);
    gl.uniform1f(up.uAssemble, s.assemble);
    gl.uniform1f(up.uDepth, s.depth);
    gl.uniform1f(up.uNoise, s.noise);
    gl.uniform1f(up.uYaw, s.yaw);
    gl.uniform1f(up.uPitch, s.pitch);
    gl.uniform1f(up.uSize, opt.pointSize * dpr * Math.max(0.6, (canvas.clientWidth || 460) / 460));
    gl.uniform1f(up.uHover, s.hover);
    gl.uniform1f(up.uVel, s.vel);
    gl.uniform2f(up.uMouse, s.mx, s.my);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(aData);

    // feedback1: ping-pong trail buffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.useProgram(feedbackProg);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, prevT.tex);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cur.tex);
    gl.uniform1f(uf.uDecay, s.decay);
    drawQuad(feedbackProg);

    // out1: tone map onto the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(outProg);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    drawQuad(outProg);

    targets = [cur, dst, prevT];
  };

  const renderStill = () => {
    if (!ready && !sampleSource()) return;
    size();
    s.assemble = 1;
    s.depth = ops.depth ? opt.depth : 0;
    s.noise = 0;
    s.decay = 0;
    s.yaw = 0; s.pitch = 0; s.hover = 0; s.vel = 0;
    draw();
  };

  const step = (now) => {
    raf = 0;
    if (destroyed || !running || ops.source || !ready) return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
    last = now;

    if (reduced) { renderStill(); return; }

    const ease = (k) => 1 - Math.exp(-dt * k);
    let targetAssemble = 1;
    if (opt.assemble === 'scroll') {
      const r = root.getBoundingClientRect(), vh = window.innerHeight || 800;
      targetAssemble = smooth(0.1, 0.78, (vh - r.top) / (vh * 0.95));
    }
    const targetDepth = ops.depth ? opt.depth : 0;
    const targetNoise = ops.noise ? opt.noise : 0;
    const targetDecay = ops.feedback ? opt.decay : 0;

    if (opt.idle || s.inside || s.vel > 0.01) s.time += dt;
    const idleYaw = opt.idle ? Math.sin(s.time * 0.27) * 0.22 : 0;
    const idlePitch = opt.idle ? Math.sin(s.time * 0.21) * 0.06 : 0;
    const goalYaw = s.inside ? s.tmx * 0.5 : idleYaw;
    const goalPitch = s.inside ? s.tmy * 0.24 : idlePitch;
    const goalHover = s.inside ? 1 : 0;

    s.assemble += (targetAssemble - s.assemble) * ease(4);
    if (Math.abs(targetAssemble - s.assemble) < 0.003) s.assemble = targetAssemble;
    s.depth += (targetDepth - s.depth) * ease(5);
    if (Math.abs(targetDepth - s.depth) < 0.002) s.depth = targetDepth;
    s.noise += (targetNoise - s.noise) * ease(5);
    if (Math.abs(targetNoise - s.noise) < 0.002) s.noise = targetNoise;
    s.decay += (targetDecay - s.decay) * ease(6);
    if (Math.abs(targetDecay - s.decay) < 0.002) s.decay = targetDecay;
    s.yaw += (goalYaw - s.yaw) * ease(4);
    if (Math.abs(goalYaw - s.yaw) < 0.001) s.yaw = goalYaw;
    s.pitch += (goalPitch - s.pitch) * ease(4);
    if (Math.abs(goalPitch - s.pitch) < 0.001) s.pitch = goalPitch;
    s.mx += (s.tmx - s.mx) * ease(12);
    s.my += (s.tmy - s.my) * ease(12);
    s.hover += (goalHover - s.hover) * ease(6);
    if (Math.abs(goalHover - s.hover) < 0.003) s.hover = goalHover;
    s.vel *= Math.exp(-dt * 3);
    if (s.vel < 0.004) s.vel = 0;

    draw();

    const changing = s.assemble !== targetAssemble || s.depth !== targetDepth || s.noise !== targetNoise ||
      s.decay !== targetDecay || s.yaw !== goalYaw || s.pitch !== goalPitch || s.hover !== goalHover || s.vel > 0 || s.inside;
    if (changing) trailCooldown = ops.feedback ? 0.55 : 0;
    else if (trailCooldown > 0) trailCooldown = Math.max(0, trailCooldown - dt);

    if (opt.idle || changing || trailCooldown > 0) raf = requestAnimationFrame(step);
    else last = 0;
  };

  const wake = () => {
    if (destroyed || ops.source || !ready || !running || raf) return;
    if (reduced) { renderStill(); return; }
    last = performance.now();
    raf = requestAnimationFrame(step);
  };

  const sync = () => {
    const go = near && !document.hidden && !ops.source;
    if (go === running) return;
    running = go;
    if (go) {
      if (!ready) sampleSource();
      if (ready) { size(); if (reduced) renderStill(); else wake(); }
    } else if (raf) {
      cancelAnimationFrame(raf); raf = 0; last = 0;
    }
  };

  const onMove = (e) => {
    if (destroyed || ops.source || reduced) return;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    if (s.inside) s.vel = Math.min(1, s.vel + Math.hypot(x - s.tmx, y - s.tmy) * 1.6);
    else { s.mx = x; s.my = y; }
    s.tmx = x; s.tmy = y; s.inside = true;
    wake();
  };
  const onLeave = (e) => {
    if (e.type === 'pointerleave' || e.pointerType !== 'mouse') {
      s.inside = false;
      wake();
    }
  };
  const onScroll = () => { if (opt.assemble === 'scroll') wake(); };
  const onMediaLoad = () => {
    if (destroyed) return;
    if (sampleSource()) { size(); if (reduced) renderStill(); else wake(); }
  };
  const onMediaError = () => { failed = true; restore(); };
  const onResize = () => { if (destroyed || !ready) return; size(); if (reduced) renderStill(); else { draw(); wake(); } };
  const onReducedChange = () => {
    reduced = Boolean(mq && mq.matches);
    if (reduced) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
      s.inside = false;
      if (ready && !ops.source) renderStill();
    } else {
      wake();
    }
  };

  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((en) => { near = en[en.length - 1].isIntersecting; sync(); }, { rootMargin: '200px 0px' })
    : null;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;

  readTheme();
  size();
  if (isImage) {
    src.addEventListener('load', onMediaLoad);
    src.addEventListener('error', onMediaError);
  }
  if (io) io.observe(root); else { near = true; sync(); }
  if (ro) ro.observe(canvas);
  if (mq && mq.addEventListener) mq.addEventListener('change', onReducedChange);
  root.addEventListener('pointermove', onMove, { passive: true });
  root.addEventListener('pointerdown', onMove, { passive: true });
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('pointerup', onLeave);
  root.addEventListener('pointercancel', onLeave);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', sync);

  // If the source is already loaded (or is a canvas), sample right away.
  if (sampleSource()) { size(); if (reduced) renderStill(); else if (running) { draw(); wake(); } }

  function destroy() {
    destroyed = true; running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (io) io.disconnect();
    if (ro) ro.disconnect();
    if (mq && mq.removeEventListener) mq.removeEventListener('change', onReducedChange);
    if (isImage) { src.removeEventListener('load', onMediaLoad); src.removeEventListener('error', onMediaError); }
    root.removeEventListener('pointermove', onMove); root.removeEventListener('pointerdown', onMove);
    root.removeEventListener('pointerleave', onLeave); root.removeEventListener('pointerup', onLeave);
    root.removeEventListener('pointercancel', onLeave);
    window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', sync);
    for (const t of targets) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    targets = [];
    gl.deleteBuffer(quad); gl.deleteBuffer(dataBuf);
    gl.deleteProgram(pointsProg); gl.deleteProgram(feedbackProg); gl.deleteProgram(outProg);
    restore();
  }

  return {
    setOps(patch = {}) {
      Object.assign(ops, patch);
      if (ops.source) {
        root.classList.remove(live);
        if (raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
        running = false;
      } else {
        if (ready) root.classList.add(live);
        gl.useProgram(outProg);
        gl.uniform1f(uo.uScan, ops.scanline ? 1 : 0);
        sync();
        if (ready) { if (reduced) renderStill(); else { trailCooldown = 0.4; wake(); } }
      }
    },
    setTheme() {
      readTheme();
      if (ready && !ops.source) { if (reduced) renderStill(); else { draw(); wake(); } }
    },
    wake,
    stats: () => ({ points: count, yaw: s.yaw, pitch: s.pitch, ready }),
    destroy,
  };
}
