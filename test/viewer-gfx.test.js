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

test('viewer loads the kit before its own script, honours #gfx=off and keeps the 2D path', () => {
  assert.ok(html.indexOf('<script src="gfx/studio-gfx.js"></script>') < html.indexOf('<script>\n{'));
  assert.match(html, /gfx=off/);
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
