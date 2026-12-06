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
  assert.match(html, /if \(gpu\) \{[\s\S]*?\} else \{\s*ctx\.imageSmoothingEnabled = true;\s*ctx\.drawImage\(terrainCv/);
  assert.match(html, /<canvas id="gfx" aria-hidden="true" hidden><\/canvas>/);
});

test('kit makes no network requests and stores nothing', () => {
  for (const bad of ['fetch(', 'XMLHttpRequest', 'localStorage', 'import(', 'http://', 'https://']) assert.ok(!kit.includes(bad), bad);
});
