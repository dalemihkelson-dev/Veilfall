// GPU terrain (studio-gfx): optional layer with a guaranteed Canvas2D fallback. No browser needed.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const ROOT = new URL('../', import.meta.url);
const html = readFileSync(new URL('viewer/index.html', ROOT), 'utf8');
const kit = readFileSync(new URL('viewer/gfx/studio-gfx.js', ROOT), 'utf8');

function loadKit(getContext) {
  const ctx = { performance, console, navigator: {}, document: { createElement: () => ({ getContext }) } };
  ctx.window = ctx;
  vm.runInNewContext(kit, ctx);
  return ctx.StudioGFX;
}

test('kit parses and exposes the API', () => {
  const G = loadKit(() => null);
  assert.equal(typeof G.createTerrain, 'function');
  assert.equal(typeof G.probe, 'function');
  assert.match(G.version, /^\d+\.\d+\.\d+$/);
});

test('no WebGL2 means null, so the viewer keeps Canvas2D', () => {
  const G = loadKit(() => null);
  assert.equal(G.createTerrain({ getContext: () => null }, { cols: 3, rows: 3, tile: () => ({ h: 0 }) }), null);
});

test('software WebGL2 (SwiftShader, llvmpipe) is refused unless forced', () => {
  const G = loadKit(() => null);
  let lost = false;
  const gl = {
    RENDERER: 1, getParameter: () => 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))',
    getExtension: (n) => (n === 'WEBGL_lose_context' ? { loseContext: () => { lost = true; } } : null),
  };
  assert.equal(G.createTerrain({ getContext: () => gl }, { cols: 3, rows: 3, tile: () => ({ h: 0 }) }), null);
  assert.ok(lost, 'the software context is released');
});

test('viewer loads the kit before its own script, is opt-in (#gfx=on/force) and keeps the 2D path', () => {
  assert.ok(html.indexOf('<script src="gfx/studio-gfx.js"></script>') < html.indexOf('<script>\n{'));
  assert.match(html, /gfx=\(\?:on\|force\)/);
  assert.match(html, /if \(!gpu\) \{\s*ctx\.fillStyle = '#061321'; ctx\.fillRect\(0, 0, W, H\);\s*ctx\.imageSmoothingEnabled = true;\s*ctx\.drawImage\(terrainCv/);
  assert.match(html, /onContextLost:/, 'context loss drops to the 2D map');
  assert.match(html, /<canvas id="gfx" aria-hidden="true" hidden><\/canvas>/);
});

test('bad sizes and options are refused before touching WebGL', () => {
  const G = loadKit(() => null);
  let asked = 0;
  const cv = { getContext: () => { asked++; return null; } };
  for (const o of [{ cols: 0, rows: 3 }, { cols: 3.5, rows: 3 }, { cols: 3, rows: 1e6 }, { cols: 3, rows: 3 }]) assert.equal(G.createTerrain(cv, o), null);
  assert.equal(asked, 0, 'no context for invalid input (last case has no tile function)');
  assert.ok(G.limits.maxPixels <= 3840 * 2160 && G.limits.maxBakeSide <= 2048);
});

test('one GPU timer query in flight, reduced motion and context loss handled, dispose frees resources', () => {
  assert.match(kit, /if \(timer && !pendingQuery\)/);
  assert.match(kit, /GPU_DISJOINT_EXT/);
  assert.match(kit, /prefers-reduced-motion/);
  assert.match(kit, /const time = still\(\) \? 0/);
  assert.match(kit, /webglcontextlost/);
  assert.match(kit, /checkFramebufferStatus/);
  assert.match(kit, /if \(disposed\) return;/);
  for (const f of ['deleteTexture', 'deleteFramebuffer', 'deleteProgram', 'deleteBuffer']) assert.ok(kit.includes(f), f);
});

test('kit makes no network requests and stores nothing', () => {
  for (const bad of ['fetch(', 'XMLHttpRequest', 'localStorage', 'import(', 'http://', 'https://']) assert.ok(!kit.includes(bad), bad);
});

test('idle frames are skipped and the GPU choice is left to the browser', () => {
  assert.match(kit, /powerPreference: 'default'/, 'no forced discrete GPU (battery, hybrid laptops)');
  assert.match(kit, /if \(key === lastKey && !s\.force\) \{ info\.skipped\+\+; return true; \}/);
  assert.match(kit, /setQuality\(q\) \{[^}]*lastKey = '';/, 'quality change forces a redraw');
  assert.match(html, /time: play \? t : Math\.floor\(t \* 20\) \/ 20/, 'paused replay animates water at 20 fps');
});

// ---- behavioural tests with a fake WebGL2 context (counts draws and live GPU objects) ----
function fakeGL(opts = {}) {
  const live = { tex: 0, fb: 0 }, calls = { draw: 0 };
  let failFb = false;
  const consts = new Proxy({}, { get: (_, k) => (typeof k === 'string' ? 0x1000 + k.length : undefined) });
  const gl = new Proxy({}, {
    get(_, k) {
      if (k === 'canvas') return opts.canvas;
      if (k === 'FRAMEBUFFER_COMPLETE') return 0x8CD5;
      if (k === 'drawingBufferWidth' || k === 'drawingBufferHeight') return 64;
      if (typeof k === 'string' && /^[A-Z0-9_]+$/.test(k)) return consts[k];
      switch (k) {
        case 'getExtension': return (n) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 1 } : n === 'EXT_color_buffer_float' ? {} : null);
        case 'getParameter': return (p) => (p === 1 ? 'Fake GPU' : 4096);
        case 'isContextLost': return () => false;
        case 'createTexture': return () => (live.tex++, {});
        case 'deleteTexture': return () => live.tex--;
        case 'createFramebuffer': return () => (live.fb++, {});
        case 'deleteFramebuffer': return () => live.fb--;
        case 'checkFramebufferStatus': return () => (failFb ? 0 : 0x8CD5);
        case 'getShaderParameter': case 'getProgramParameter': return () => true;
        case 'getUniformLocation': return () => ({});
        case 'drawArrays': return () => calls.draw++;
        case 'readPixels': return () => {};
        default: return () => ({});
      }
    },
  });
  return { gl, live, calls, failNext: (v) => (failFb = v) };
}
function makeTerrain(f, extra = {}) {
  const ctx = { performance, console, navigator: {}, Float32Array, Uint8Array, Uint16Array, Math, document: { createElement: () => ({ getContext: () => null }) } };
  ctx.window = ctx;
  vm.runInNewContext(kit, ctx);
  const canvas = { width: 0, height: 0, clientWidth: 320, clientHeight: 200, getContext: () => f.gl, addEventListener() {}, removeEventListener() {} };
  const g = ctx.StudioGFX.createTerrain(canvas, { cols: 8, rows: 8, tile: () => ({ h: 0.2 }), autoQuality: false, ...extra });
  return { g, canvas };
}

test('unchanged frames are skipped, any change or force redraws', () => {
  const f = fakeGL(); const { g, canvas } = makeTerrain(f);
  assert.ok(g, 'kit runs on the fake context');
  const s = { ox: 0, oy: 0, scale: 16, time: 1, sunAz: 140, sunEl: 34 };
  assert.equal(g.render(s), true); const d1 = f.calls.draw;
  assert.ok(d1 > 0);
  assert.equal(g.render(s), true); assert.equal(f.calls.draw, d1, 'identical inputs draw nothing');
  assert.equal(g.info.skipped, 1);
  g.render({ ...s, time: 1.05 }); assert.ok(f.calls.draw > d1, 'time change redraws');
  const d2 = f.calls.draw; canvas.clientWidth = 400; g.render({ ...s, time: 1.05 }); assert.ok(f.calls.draw > d2, 'resize redraws');
  const d3 = f.calls.draw; g.render({ ...s, time: 1.05, force: true }); assert.ok(f.calls.draw > d3, 'force redraws');
  const d4 = f.calls.draw; g.setQuality(1); g.render({ ...s, time: 1.05 }); assert.ok(f.calls.draw > d4, 'quality change redraws');
});

test('failed resize keeps the old targets and leaks nothing', () => {
  const f = fakeGL(); const { g, canvas } = makeTerrain(f);
  const s = { ox: 0, oy: 0, scale: 16, time: 1 };
  assert.equal(g.render(s), true);
  const before = { ...f.live };
  f.failNext(true); canvas.clientWidth = 500;
  assert.equal(g.render(s), false, 'allocation failure reports false so the viewer can fall back');
  assert.deepEqual(f.live, before, 'no half-built targets left behind');
  f.failNext(false);
  assert.equal(g.render(s), true, 'retries and recovers on the next frame');
  g.dispose();
});

test('viewer disposes the kit when it falls back, and reduced motion stops the 2D shimmer', () => {
  assert.match(html, /\{ gpu\.dispose\(\); gpu = null; \$\('gfx'\)\.hidden = true; \}/);
  assert.match(html, /if \(!reduceMotion\.matches\) \{\s*ctx\.strokeStyle/);
});
