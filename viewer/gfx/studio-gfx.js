/* studio-gfx v0.2: a small, dependency-free WebGL2 terrain, water, light and post-processing layer
 * for the studio's single-file HTML games (Veilfall viewer, Timetable, future web games).
 *
 * Design:
 *  - Terrain is static, so the expensive work is BAKED into textures once (height, albedo) and
 *    re-lit only when the sun moves (shadows, ambient occlusion, normals). Each frame is then one
 *    cheap full-screen pass (lighting, animated water, cloud shadows) plus optional bloom/tonemap.
 *  - No network, no build step, no dependencies. Returns null when WebGL2 is missing, so callers
 *    keep their Canvas2D path as the fallback.
 *  - Draws under the game's own 2D canvas: the game keeps drawing units, borders and UI as before.
 *
 * API:
 *   const gfx = StudioGFX.createTerrain(canvas, { cols, rows, tile(x, y) -> {h, forest, dry, rock, snow, glow}, quality })
 *   gfx.render({ ox, oy, scale, dpr, time, sunAz, sunEl, night })   // ox/oy/scale: CSS px of tile (0,0) and px per tile
 *   gfx.setQuality(0|1|2); gfx.info; gfx.usable; gfx.dispose() (idempotent, frees every GL object);
 *   StudioGFX.probe() -> Promise<{ webgl2, webgpu, renderer }>
 * License: owned by the studio like the repo that holds it; copying between studio repos is fine, outside licensing is the owner's call.
 *   Options: allowSoftware, autoQuality (default on), reducedMotion (default: prefers-reduced-motion), onContextLost, onContextRestored,
 *   texelsPerTile (4..64), relief, seed, measure. Limits: grid <= 512, bake <= 2048 px a side, drawing buffer <= 4K pixels.
 */
(function (root) {
  'use strict';

  const NOISE = `
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a*noise(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
float ridge(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ float n = 1.0 - abs(noise(p)*2.0 - 1.0); s += a*n*n; p = p*2.1 + 3.7; a *= 0.5; } return s; }
`;

  const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  // Pass 1: height + materials + albedo, once per map.
  const FS_BAKE = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTiles;   // r: height (0.5 = sea level), g: forest, b: dry, a: rock
uniform sampler2D uTiles2;  // r: coast distance (water), g: glow, b: snow
uniform vec2 uGrid;
uniform float uSeed;
layout(location = 0) out vec4 oH;    // rg: packed height, b: forest, a: glow
layout(location = 1) out vec4 oAlb;  // rgb: albedo (sRGB), a: water flag
${NOISE}
vec3 lin(vec3 c){ return c; }
void main(){
  vec2 w = vUv*uGrid;                       // tile units
  vec2 sp = w + uSeed;
  // organic edges, but the middle of every tile keeps its own terrain type (units sit there)
  vec2 fc = abs(fract(w) - 0.5);
  float edgeness = smoothstep(0.12, 0.42, max(fc.x, fc.y));
  vec2 warp = (vec2(fbm(sp*0.9), fbm(sp*0.9 + 31.7)) - 0.5)*0.9*edgeness;
  vec2 tuv = (w + warp)/uGrid;
  vec4 m = texture(uTiles, tuv);
  vec4 m2 = texture(uTiles2, tuv);
  float h = m.r*2.0 - 1.0;
  float land = smoothstep(-0.02, 0.06, h);
  h += (fbm(sp*1.7) - 0.5)*0.10*land;
  h += m.a*pow(ridge(sp*1.15), 1.6)*0.85;
  h += m.g*(noise(sp*7.0) - 0.4)*0.05;
  h -= m2.r*0.35*(1.0 - land);
  float h01 = clamp(h*0.4 + 0.5, 0.0, 1.0);
  float hi = floor(h01*255.0);
  oH = vec4(hi/255.0, fract(h01*255.0), m.g, m2.g);
  // albedo by material, with detail noise
  float d1 = noise(sp*4.0), d2 = noise(sp*9.0), d3 = fbm(sp*1.6);
  vec3 grass = mix(vec3(0.44,0.62,0.24), vec3(0.60,0.70,0.28), d3);
  grass *= 0.94 + 0.12*d2;
  vec3 forest = mix(vec3(0.16,0.33,0.16), vec3(0.24,0.42,0.18), d1)*(0.75 + 0.5*smoothstep(0.35,0.75,noise(sp*11.0)));
  vec3 dry = mix(vec3(0.82,0.64,0.36), vec3(0.90,0.74,0.46), d3)*(0.92 + 0.12*d2);
  vec3 rock = mix(vec3(0.46,0.44,0.42), vec3(0.62,0.59,0.55), noise(vec2(sp.x*2.0, h*14.0)));
  vec3 sand = vec3(0.86,0.80,0.60);
  vec3 c = grass;
  c = mix(c, dry, smoothstep(0.2, 0.7, m.b));
  c = mix(c, forest, smoothstep(0.25, 0.65, m.g + (d1 - 0.5)*0.3));
  c = mix(c, rock, smoothstep(0.25, 0.75, m.a)*smoothstep(0.2, 0.55, h));
  float snow = smoothstep(0.95, 1.15, h + (d2 - 0.5)*0.12) + smoothstep(0.35, 0.7, h)*m2.b*1.4;
  c = mix(c, vec3(0.93,0.95,0.98), clamp(snow, 0.0, 1.0));
  c = mix(sand, c, smoothstep(0.0, 0.07, h + (d1 - 0.5)*0.03));
  c = mix(c, vec3(0.92,0.80,0.52), m2.g*0.35);
  float water = 1.0 - step(0.0, h);
  oAlb = vec4(c, water);
}`;

  // Pass 2: light bake (normals, ambient occlusion, sun shadows). Re-run when the sun moves.
  const FS_LIGHT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uH;
uniform vec2 uTexel;
uniform vec2 uGrid;
uniform vec3 uSun;          // direction towards the sun (x, y in map plane, z up)
uniform float uRelief;      // vertical exaggeration in tile units
uniform int uSteps;
out vec4 o;                 // r: shadow, g: ao, ba: normal.xy
float H(vec2 uv){ vec4 t = texture(uH, uv); return ((t.r + t.g/255.0) - 0.5)*2.5*uRelief; }
float HL(vec2 uv){ return max(H(uv), 0.0); }   // water surface is flat
void main(){
  float h = HL(vUv);
  vec2 e = uTexel;
  float hx = HL(vUv + vec2(e.x,0.0)) - HL(vUv - vec2(e.x,0.0));
  float hy = HL(vUv + vec2(0.0,e.y)) - HL(vUv - vec2(0.0,e.y));
  vec2 tileStep = 2.0*e*uGrid;
  vec3 n = normalize(vec3(-hx/tileStep.x, -hy/tileStep.y, 1.0));
  // ambient occlusion: how much higher the ring around us is
  float ao = 0.0;
  for (int r = 1; r <= 3; r++){
    float rad = float(r*r)*2.0;
    for (int k = 0; k < 8; k++){
      float a = float(k)*0.785398 + float(r);
      vec2 off = vec2(cos(a), sin(a))*rad*e;
      ao += clamp((HL(vUv + off) - h)/(rad*length(e*uGrid))*0.9, 0.0, 1.0);
    }
  }
  ao = clamp(1.0 - ao/24.0*1.6, 0.0, 1.0);
  // soft sun shadow: march over the height map towards the sun
  float sh = 1.0;
  vec2 dir = normalize(uSun.xy + 1e-5)/uGrid;    // uv per tile
  float slope = uSun.z/max(length(uSun.xy), 1e-3);
  float stepT = 0.18;                             // tiles per step
  for (int i = 1; i <= 48; i++){
    if (i > uSteps) break;
    float t = float(i)*stepT;
    vec2 q = vUv + dir*t;
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) break;
    float dh = HL(q) - (h + t*slope);
    sh = min(sh, clamp(1.0 - dh*6.0/(0.4 + t), 0.0, 1.0));
  }
  o = vec4(sh, ao, n.xy*0.5 + 0.5);
}`;

  // Per frame: lighting, water, clouds -> HDR.
  const FS_SHADE = `#version 300 es
precision highp float;
uniform sampler2D uH, uAlb, uL;
uniform vec2 uRes;          // device px
uniform vec4 uView;         // ox, oy, scale (device px), unused
uniform vec2 uGrid;
uniform float uTime, uNight, uClouds;
uniform vec3 uSun, uSunCol, uSky, uAmb;
out vec4 o;
${NOISE}
vec3 toLin(vec3 c){ return pow(c, vec3(2.2)); }
void main(){
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 w = (px - uView.xy)/uView.z;
  vec2 uv = w/uGrid;
  bool inside = uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0;
  vec4 th = inside ? texture(uH, uv) : vec4(0.25, 0.0, 0.0, 0.0);
  float h = ((th.r + th.g/255.0) - 0.5)*2.5;
  vec4 al = inside ? texture(uAlb, uv) : vec4(0.0, 0.0, 0.0, 1.0);
  vec4 L = inside ? texture(uL, uv) : vec4(1.0, 1.0, 0.5, 0.5);
  vec3 n = vec3(L.ba*2.0 - 1.0, 0.0); n.z = sqrt(max(0.0, 1.0 - dot(n.xy, n.xy)));
  float cloud = 1.0 - uClouds*smoothstep(0.45, 0.8, fbm(w*0.22 + vec2(uTime*0.025, uTime*0.011)));
  vec3 sunL = uSunCol*cloud;
  vec3 col;
  if (h >= 0.0){
    vec3 alb = toLin(al.rgb);
    float diff = max(dot(n, uSun), 0.0)*L.r;
    float hemi = 0.55 + 0.45*n.z;
    col = alb*(sunL*diff + uAmb*hemi*L.g);
    col += toLin(vec3(1.0,0.78,0.42))*th.a*(0.25 + 1.6*uNight)*(0.75 + 0.25*sin(uTime*2.0 + w.x));
  } else {
    float depth = clamp(-h*1.4, 0.0, 1.0);
    vec2 q = w*0.7;
    float wa = noise(q + vec2(uTime*0.35, uTime*0.21)), wb = noise(q*2.3 - vec2(uTime*0.27, -uTime*0.4));
    float wc = noise(q + vec2(0.05, 0.0) + vec2(uTime*0.35, uTime*0.21)), wd = noise(q*2.3 + vec2(0.0, 0.05) - vec2(uTime*0.27, -uTime*0.4));
    vec3 wn = normalize(vec3((wa - wc)*1.2 + (wb - wd)*0.6, (wa - wd)*0.9, 1.0));
    vec3 shallow = toLin(vec3(0.20,0.62,0.68)), deep = toLin(vec3(0.03,0.16,0.32));
    vec3 wcol = mix(shallow, deep, smoothstep(0.0, 0.8, depth));
    vec3 v = vec3(0.0, 0.35, 1.0);
    float fres = 0.04 + 0.96*pow(1.0 - max(dot(wn, normalize(v)), 0.0), 5.0);
    vec3 hv = normalize(uSun + normalize(v));
    float spec = pow(max(dot(wn, hv), 0.0), 60.0)*1.2*L.r;
    col = wcol*(uAmb*0.9 + sunL*max(uSun.z, 0.0)*0.55) + uSky*fres*0.35 + sunL*spec*cloud;
    // shore foam: animated bands where the water is shallow
    float shore = 1.0 - smoothstep(0.0, 0.16, depth);
    float bands = smoothstep(0.55, 0.95, sin(depth*60.0 - uTime*1.6 + noise(w*3.0)*4.0)*0.5 + 0.5);
    col += vec3(0.85, 0.92, 0.95)*shore*(0.35 + 0.65*bands)*shore*(uAmb.g + sunL.g*0.6);
    // caustics on the shallow seabed
    col += shallow*sunL*0.12*(1.0 - smoothstep(0.05, 0.35, depth))*pow(noise(w*5.0 + uTime*0.4)*noise(w*5.3 - uTime*0.3)*2.0, 2.0);
  }
  if (!inside){
    float d = length(max(abs(uv - 0.5) - 0.5, 0.0))*uGrid.x;
    col *= exp(-d*0.08);
  }
  o = vec4(col, 1.0);
}`;

  const FS_DOWN = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uBright; out vec4 o;
void main(){
  vec3 c = texture(uSrc, vUv + uTexel*vec2(-1,-1)).rgb + texture(uSrc, vUv + uTexel*vec2(1,-1)).rgb
         + texture(uSrc, vUv + uTexel*vec2(-1,1)).rgb + texture(uSrc, vUv + uTexel*vec2(1,1)).rgb;
  c *= 0.25;
  if (uBright > 0.0){ float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uBright, uBright*2.0, l); }
  o = vec4(c, 1.0);
}`;

  const FS_FINAL = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uSrc, uB1, uB2, uB3; uniform float uBloom, uExposure, uSat, uVig; uniform int uPost; out vec4 o;
vec3 agxCurve(vec3 x){ vec3 x2 = x*x, x4 = x2*x2; return 15.5*x4*x2 - 40.14*x4*x + 31.96*x4 - 6.868*x2*x + 0.4298*x2 + 0.1191*x - 0.00232; }
vec3 agx(vec3 v){
  const mat3 m = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  v = clamp(log2(max(m*v, 1e-10)), -12.47393, 4.026069);
  return agxCurve((v + 12.47393)/16.49999);
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
void main(){
  vec3 c = texture(uSrc, vUv).rgb;
  if (uPost > 0){
    c += (texture(uB1, vUv).rgb*0.5 + texture(uB2, vUv).rgb*0.3 + texture(uB3, vUv).rgb*0.2)*uBloom;
    c = agx(c*uExposure);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, uSat);
    vec2 d = vUv - 0.5; c *= 1.0 - uVig*dot(d, d)*1.6;
    c += (hash(gl_FragCoord.xy) - 0.5)/255.0;
  } else {
    c = pow(c*uExposure/(1.0 + c*uExposure), vec3(1.0/2.2));
  }
  o = vec4(c, 1.0);
}`;

  function compile(gl, vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('studio-gfx shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('studio-gfx link: ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  function tex(gl, w, h, internal, format, type, data, filter) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data || null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter || gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  function target(gl, w, h, hdr) {
    const t = hdr ? tex(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT) : tex(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }
  const LIMITS = { maxGrid: 512, maxBakeSide: 2048, maxPixels: 3840 * 2160 };

  function createTerrain(canvas, opt) {
    opt = opt || {};
    const cols = opt.cols, rows = opt.rows;
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || cols > LIMITS.maxGrid || rows > LIMITS.maxGrid || typeof opt.tile !== 'function') {
      console.warn('studio-gfx: cols/rows must be integers 1..' + LIMITS.maxGrid + ' and tile a function');
      return null;
    }
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'default' });
    if (!gl) return null;
    // Software rasterisers (SwiftShader, llvmpipe) are slower than Canvas2D: let the caller fall back.
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(rendererName);
    const loseExt = gl.getExtension('WEBGL_lose_context');
    if (software && !opt.allowSoftware) { if (loseExt) loseExt.loseContext(); return null; }

    const clampQ = (q) => (Number.isFinite(+q) ? Math.max(0, Math.min(2, Math.round(+q))) : 2);
    let quality = clampQ(opt.quality == null ? 2 : opt.quality);
    const hdr = !!gl.getExtension('EXT_color_buffer_float');
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const owned = { tex: [], fb: [], prog: [], buf: [] };
    const info = { backend: 'webgl2', renderer: rendererName, software, hdr, bakeMs: 0, lightMs: 0, relights: 0, bakeSize: [0, 0],
      frames: 0, gpuMs: null, autoDrops: 0, memBytes: 0, lost: false, renderScale: 1, skipped: 0 };
    let disposed = false, lost = false;

    function mk(fn, list) { const o = fn(); owned[list].push(o); return o; }
    function mkTex(w, h, internal, format, type, data) { const t = tex(gl, w, h, internal, format, type, data); owned.tex.push(t); return t; }
    function mkTarget(w, h, wantHdr) {
      let useHdr = wantHdr;
      for (;;) {
        const t = useHdr ? tex(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT) : tex(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
        const f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
          owned.tex.push(t); owned.fb.push(f);
          return { t, f, w, h, bytes: w * h * (useHdr ? 8 : 4) };
        }
        gl.deleteTexture(t); gl.deleteFramebuffer(f);
        if (!useHdr) throw new Error('studio-gfx: framebuffer incomplete');
        useHdr = false; // fall back to 8-bit
      }
    }
    function freeTarget(r) {
      if (!r) return;
      gl.deleteTexture(r.t); gl.deleteFramebuffer(r.f);
      owned.tex = owned.tex.filter((x) => x !== r.t); owned.fb = owned.fb.filter((x) => x !== r.f);
    }

    let prog, vb, tA, tB, tH, tAlb, fBake, light, bw, bh;
    try {
      const t0 = performance.now();
      prog = { bake: compile(gl, VS, FS_BAKE), light: compile(gl, VS, FS_LIGHT), shade: compile(gl, VS, FS_SHADE), down: compile(gl, VS, FS_DOWN), fin: compile(gl, VS, FS_FINAL) };
      for (const k in prog) owned.prog.push(prog[k].p);
      vb = mk(() => gl.createBuffer(), 'buf');
      gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      // tile data -> two small textures (one texel per tile, linear-filtered so materials blend)
      const A = new Uint8Array(cols * rows * 4), B = new Uint8Array(cols * rows * 4);
      const water = new Uint8Array(cols * rows);
      const tiles = [];
      const num = (v) => (Number.isFinite(+v) ? +v : 0);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const t = opt.tile(x, y) || {}; tiles.push(t); water[y * cols + x] = num(t.h) < 0 ? 1 : 0; }
      // distance from coast for water tiles (BFS), drives depth colour and shore foam
      const dist = new Float32Array(cols * rows).fill(1e9), q = [];
      for (let i = 0; i < cols * rows; i++) if (!water[i]) { dist[i] = 0; q.push(i); }
      for (let qi = 0; qi < q.length; qi++) {
        const i = q[qi], x = i % cols, y = (i / cols) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const j = ny * cols + nx; if (dist[j] > dist[i] + 1) { dist[j] = dist[i] + 1; q.push(j); }
        }
      }
      const c = (v) => Math.max(0, Math.min(255, Math.round(num(v) * 255)));
      tiles.forEach((t, i) => {
        A.set([c((Math.max(-1, Math.min(1, num(t.h))) + 1) / 2), c(t.forest), c(t.dry), c(t.rock)], i * 4);
        B.set([c(water[i] ? Math.min(1, (dist[i] - 1) / 5) : 0), c(t.glow), c(t.snow), 255], i * 4);
      });
      tA = mkTex(cols, rows, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, A);
      tB = mkTex(cols, rows, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, B);

      // bake height + albedo (MRT), capped so big maps or small GPUs stay inside memory
      const maxSide = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), LIMITS.maxBakeSide);
      const per = Math.max(4, Math.min(64, Math.floor(num(opt.texelsPerTile) || 32)));
      const fit = Math.min(1, maxSide / (cols * per), maxSide / (rows * per));
      bw = Math.max(1, Math.floor(cols * per * fit)); bh = Math.max(1, Math.floor(rows * per * fit));
      tH = mkTex(bw, bh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE); tAlb = mkTex(bw, bh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
      fBake = mk(() => gl.createFramebuffer(), 'fb');
      gl.bindFramebuffer(gl.FRAMEBUFFER, fBake);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tH, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, tAlb, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('studio-gfx: bake framebuffer incomplete');
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(prog.bake.p);
      bind(prog.bake, 'uTiles', tA, 0); bind(prog.bake, 'uTiles2', tB, 1);
      gl.uniform2f(prog.bake.u.uGrid, cols, rows);
      gl.uniform1f(prog.bake.u.uSeed, ((num(opt.seed) || 1) % 997) * 0.731);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      light = mkTarget(bw, bh, false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fBake); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // wait for the bake
      info.bakeMs = performance.now() - t0;
      info.bakeSize = [bw, bh];
    } catch (e) {
      console.warn(e);
      releaseAll();
      if (loseExt) loseExt.loseContext();
      return null;
    }

    function bind(pr, name, t, unit) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(pr.u[name], unit); }

    let lastSun = null, measureNextRelight = true, lastKey = '';
    function relight(sun) {
      const t1 = performance.now();
      gl.bindFramebuffer(gl.FRAMEBUFFER, light.f);
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(prog.light.p);
      bind(prog.light, 'uH', tH, 0);
      gl.uniform2f(prog.light.u.uTexel, 1 / bw, 1 / bh);
      gl.uniform2f(prog.light.u.uGrid, cols, rows);
      gl.uniform3f(prog.light.u.uSun, sun[0], sun[1], sun[2]);
      gl.uniform1f(prog.light.u.uRelief, Number.isFinite(+opt.relief) ? +opt.relief : 1.0);
      gl.uniform1i(prog.light.u.uSteps, quality >= 2 ? 48 : quality === 1 ? 24 : 10);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (measureNextRelight || opt.measure) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); info.lightMs = performance.now() - t1; measureNextRelight = false; }
      lastSun = sun.slice();
      info.relights++;
    }

    let scene = null, b1 = null, b2 = null, b3 = null, W = 0, Hh = 0;
    // Transactional: build the new targets first; on failure free them and keep the old ones.
    function resize(w, h) {
      if (w === W && h === Hh) return;
      const made = [];
      try {
        made.push(mkTarget(w, h, hdr));
        for (const sh of [1, 2, 3]) made.push(mkTarget(Math.max(1, w >> sh), Math.max(1, h >> sh), hdr));
      } catch (e) { made.forEach(freeTarget); throw e; }
      for (const r of [scene, b1, b2, b3]) freeTarget(r);
      [scene, b1, b2, b3] = made;
      W = w; Hh = h;
      updateMem();
    }
    function updateMem() {
      let m = cols * rows * 8 + bw * bh * 8 + light.bytes;
      for (const r of [scene, b1, b2, b3]) if (r) m += r.bytes;
      m += (canvas.width * canvas.height * 4) * 2; // default framebuffer, double-buffered
      info.memBytes = m;
    }

    // Auto quality: if frames keep arriving slower than ~35 fps, step quality down (never up).
    let lastCall = 0, slow = 0;
    function autoTune() {
      const now = performance.now(), dt = now - lastCall; lastCall = now;
      if (opt.autoQuality === false || dt > 250 || quality === 0) return;
      slow = dt > 28 ? slow + 1 : Math.max(0, slow - 2);
      if (slow > 90) { quality--; slow = 0; lastSun = null; lastKey = ''; info.autoDrops++; }
    }

    // GPU timing: at most one query in flight; results read at the start of a later frame.
    let pendingQuery = null;
    function readQuery() {
      if (!pendingQuery) return;
      if (!gl.getQueryParameter(pendingQuery, gl.QUERY_RESULT_AVAILABLE)) return;
      const disjoint = gl.getParameter(timer.GPU_DISJOINT_EXT);
      if (!disjoint) info.gpuMs = gl.getQueryParameter(pendingQuery, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(pendingQuery); pendingQuery = null;
    }

    // Reduced motion: water, clouds and glow pulses hold still (independent of quality).
    const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    const still = () => (opt.reducedMotion != null ? !!opt.reducedMotion : !!(mq && mq.matches));

    function onLost(e) {
      e.preventDefault(); // allow a restore
      lost = true; info.lost = true; pendingQuery = null;
      if (typeof opt.onContextLost === 'function') opt.onContextLost();
    }
    function onRestored() {
      if (disposed) return;
      if (typeof opt.onContextRestored === 'function') opt.onContextRestored(); // caller rebuilds with createTerrain
    }
    canvas.addEventListener('webglcontextlost', onLost, false);
    canvas.addEventListener('webglcontextrestored', onRestored, false);

    function render(s) {
      if (disposed || lost || gl.isContextLost()) return false;
      s = s || {};
      autoTune();
      const fin = (v, d) => (Number.isFinite(+v) ? +v : d);
      const dpr = Math.max(0.5, Math.min(4, fin(s.dpr, 1)));
      const ox = fin(s.ox, 0), oy = fin(s.oy, 0), sc = Math.max(1e-3, fin(s.scale, 16));
      let cw = Math.max(1, Math.round(canvas.clientWidth * dpr)), ch = Math.max(1, Math.round(canvas.clientHeight * dpr));
      // cap the drawing buffer (very high DPR / huge windows) to a 4K pixel budget
      const over = Math.sqrt((cw * ch) / LIMITS.maxPixels);
      if (over > 1) { cw = Math.max(1, Math.floor(cw / over)); ch = Math.max(1, Math.floor(ch / over)); }
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      const px = cw / Math.max(1, canvas.clientWidth);   // device px per CSS px actually used
      const scale = quality === 0 ? 0.5 : 1;             // low quality shades at half resolution
      info.renderScale = scale;
      try { resize(Math.max(1, Math.round(cw * scale)), Math.max(1, Math.round(ch * scale))); } catch (e) { console.warn(e); return false; }
      const time = still() ? 0 : fin(s.time, 0);
      const sunEl = fin(s.sunEl, 40);
      // nothing changed since the last frame (paused replay, reduced motion): keep the image on screen
      const key = [cw, ch, px, ox, oy, sc, quality, time, fin(s.sunAz, 135), sunEl, fin(s.night, 0), fin(s.exposure, 1)].join(',');
      // Safe with preserveDrawingBuffer:false: a canvas is only re-presented after it is drawn to, so
      // the last presented frame stays on screen (WebGL spec 2.2); size is part of the key.
      if (key === lastKey && !s.force) { info.skipped++; return true; }
      lastKey = '';
      // sun direction from azimuth/elevation (degrees); map y points down the screen
      const az = fin(s.sunAz, 135) * Math.PI / 180, el = Math.max(4, sunEl) * Math.PI / 180;
      const sun = [Math.cos(az) * Math.cos(el), -Math.sin(az) * Math.cos(el), Math.sin(el)];
      if (!lastSun || Math.hypot(sun[0] - lastSun[0], sun[1] - lastSun[1], sun[2] - lastSun[2]) > 0.035) relight(sun);
      if (timer) readQuery();
      let started = false;
      if (timer && !pendingQuery) { pendingQuery = gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, pendingQuery); started = true; }
      const night = Math.max(0, Math.min(1, fin(s.night, 0)));
      const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
      const warm = Math.max(0, 1 - Math.abs(sunEl - 8) / 22);
      const sunCol = mix(mix([3.1, 2.95, 2.7], [3.0, 1.9, 1.05], warm), [0.25, 0.32, 0.55], night);
      const amb = mix([0.34, 0.40, 0.50], [0.05, 0.07, 0.14], night);
      const sky = mix([0.55, 0.75, 1.0], [0.04, 0.06, 0.14], night);

      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.f);
      gl.viewport(0, 0, scene.w, scene.h);
      const P = prog.shade; gl.useProgram(P.p);
      bind(P, 'uH', tH, 0); bind(P, 'uAlb', tAlb, 1); bind(P, 'uL', light.t, 2);
      gl.uniform2f(P.u.uRes, scene.w, scene.h);
      gl.uniform4f(P.u.uView, ox * px * scale, oy * px * scale, sc * px * scale, 0);
      gl.uniform2f(P.u.uGrid, cols, rows);
      gl.uniform1f(P.u.uTime, time);
      gl.uniform1f(P.u.uNight, night);
      gl.uniform1f(P.u.uClouds, quality >= 2 ? 0.35 : quality === 1 ? 0.2 : 0.0);
      gl.uniform3f(P.u.uSun, sun[0], sun[1], sun[2]);
      gl.uniform3fv(P.u.uSunCol, sunCol); gl.uniform3fv(P.u.uAmb, amb); gl.uniform3fv(P.u.uSky, sky);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const post = quality >= 1 ? 1 : 0;
      if (post) {
        const D = prog.down; gl.useProgram(D.p);
        let src = scene;
        [b1, b2, b3].forEach((dst, i) => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h);
          bind(D, 'uSrc', src.t, 0);
          gl.uniform2f(D.u.uTexel, 0.5 / src.w, 0.5 / src.h);
          gl.uniform1f(D.u.uBright, i === 0 ? 1.0 : 0.0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          src = dst;
        });
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);
      const F = prog.fin; gl.useProgram(F.p);
      bind(F, 'uSrc', scene.t, 0); bind(F, 'uB1', b1.t, 1); bind(F, 'uB2', b2.t, 2); bind(F, 'uB3', b3.t, 3);
      gl.uniform1i(F.u.uPost, post);
      gl.uniform1f(F.u.uBloom, hdr ? 0.9 : 0.4);
      gl.uniform1f(F.u.uExposure, fin(s.exposure, 1.0));
      gl.uniform1f(F.u.uSat, 1.12);
      gl.uniform1f(F.u.uVig, 0.35);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (started) gl.endQuery(timer.TIME_ELAPSED_EXT);
      info.frames++;
      lastKey = key;
      return true;
    }

    function releaseAll() {
      if (gl.isContextLost()) return;
      if (pendingQuery) { try { gl.deleteQuery(pendingQuery); } catch (e) { /* ignore */ } pendingQuery = null; }
      owned.tex.forEach((t) => gl.deleteTexture(t));
      owned.fb.forEach((f) => gl.deleteFramebuffer(f));
      owned.prog.forEach((p) => gl.deleteProgram(p));
      owned.buf.forEach((b) => gl.deleteBuffer(b));
      owned.tex = []; owned.fb = []; owned.prog = []; owned.buf = [];
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onLost, false);
      canvas.removeEventListener('webglcontextrestored', onRestored, false);
      releaseAll();
    }

    updateMem();
    return {
      render,
      setQuality(q) { quality = clampQ(q); lastSun = null; lastKey = ''; },
      get quality() { return quality; },
      get usable() { return !disposed && !lost && !gl.isContextLost(); },
      info,
      dispose,
      gl,
    };
  }

  async function probe() {
    const out = { webgl2: false, webgpu: false, renderer: '' };
    try {
      const c = document.createElement('canvas').getContext('webgl2');
      out.webgl2 = !!c;
      if (c) {
        const d = c.getExtension('WEBGL_debug_renderer_info');
        out.renderer = d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER);
        const l = c.getExtension('WEBGL_lose_context'); if (l) l.loseContext();
      }
    } catch (e) { /* no WebGL2 */ }
    try { out.webgpu = !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch (e) { /* no WebGPU */ }
    return out;
  }

  root.StudioGFX = { createTerrain, probe, version: '0.2.2', limits: LIMITS };
})(typeof window !== 'undefined' ? window : globalThis);
