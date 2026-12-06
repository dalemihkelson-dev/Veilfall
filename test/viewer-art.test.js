// Settlement art: files, explicit faction mapping, fallback rules and replay compatibility. Bots only, no network.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, BotPlayer } from '../src/players.js';
import { runMatch } from '../src/match.js';

const ROOT = new URL('../', import.meta.url);
const html = readFileSync(new URL('viewer/index.html', ROOT), 'utf8');
const civjs = readFileSync(new URL('civ.js', ROOT), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const artSrc = script.slice(script.indexOf('const FACTION_ART = {'), script.indexOf('function drawSprite('));

// SHA-256 from the owner-approved veilfall-art-package.zip manifest.json (see viewer/art/PROVENANCE.md)
const SPRITES = {
  'art/settlements/sun-tier1.webp': '6d916d95c8dc40557d31a4accfea60e0b5d7a8534c6995df28b481d970fb620d',
  'art/settlements/sun-tier3.webp': 'c1d5820e3c62794483f15483601ad87227d2d0e9194ecb506d7122c74683cf71',
};

function loadArt({ hash = '', civs, imageFails = false } = {}) {
  const listeners = {};
  class FakeImage { set src(v) { this._src = v; FakeImage.loads.push(v); queueMicrotask(() => { if (imageFails) this.onerror?.(); else { this.naturalWidth = 512; this.naturalHeight = 512; this.onload?.(); } }); } }
  FakeImage.loads = [];
  const document = { createElement: () => ({ getContext: () => ({ drawImage() {} }) }) };
  const env = { location: { hash }, window: { addEventListener: (n, f) => { listeners[n] = f; } }, Image: FakeImage, document, R: { meta: { civs } }, dpr: 1 };
  const api = new Function(...Object.keys(env), artSrc + '\nreturn { FACTION_ART, artFor, settlementSprite, artImgs, ART_MIN_TILE_PX };')(...Object.values(env));
  return { ...api, env, loads: FakeImage.loads, listeners };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const civs = [{ key: 'bot1', art: 'golden-sun' }, { key: 'bot2' }, { key: 'bot3', art: 'https://evil.example/x.webp' }, { key: 'bot4', art: 'constructor' }];

test('sprite files match the package manifest and are alpha WebP', () => {
  for (const [rel, sha] of Object.entries(SPRITES)) {
    const buf = readFileSync(new URL('viewer/' + rel, ROOT));
    assert.equal(createHash('sha256').update(buf).digest('hex'), sha, rel);
    assert.equal(buf.toString('ascii', 0, 4), 'RIFF'); assert.equal(buf.toString('ascii', 8, 12), 'WEBP');
    assert.equal(buf.toString('ascii', 12, 16), 'VP8X', rel + ' needs the extended header'); assert.ok(buf[20] & 0x10, rel + ' has no alpha flag');
  }
});

test('art table uses only fixed local paths that civ.js serves', () => {
  const { FACTION_ART } = loadArt({ civs });
  const srcs = Object.values(FACTION_ART).flatMap((a) => a.tiers.map((t) => t.src));
  for (const s of srcs) { assert.match(s, /^art\/settlements\/[a-z0-9-]+\.webp$/); assert.ok(SPRITES[s], s + ' has no pinned hash'); assert.ok(civjs.includes(`'${s}'`), s + ' not served by civ.js'); }
  const keys = /const ART_KEYS = \[([^\]]*)\]/.exec(civjs)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
  assert.deepEqual(keys.sort(), Object.keys(FACTION_ART).sort());
});

test('mapping is explicit: replay art key or URL override by civ key, never seat index or URLs', () => {
  const a = loadArt({ civs });
  assert.ok(a.artFor(0)); assert.equal(a.artFor(1), null); assert.equal(a.artFor(2), null); assert.equal(a.artFor(3), null); assert.equal(a.artFor(9), null);
  const b = loadArt({ civs, hash: '#art=bot2:golden-sun,bot1:nope,0:golden-sun' });
  assert.ok(b.artFor(0), 'unknown override keeps replay key'); assert.ok(b.artFor(1)); assert.equal(b.artFor(2), null);
  const c = loadArt({ civs, hash: '#art=off' });
  assert.equal(c.artFor(0), null);
});

test('malformed %-encoding in #art never throws, at startup or on hashchange', () => {
  for (const hash of ['#art=%', '#art=%E0%A4%A', '#x=1&art=%zz']) {
    let a; assert.doesNotThrow(() => { a = loadArt({ civs, hash }); }, hash);
    assert.ok(a.artFor(0), hash + ' keeps the replay mapping'); assert.equal(a.artFor(1), null);
  }
  const b = loadArt({ civs, hash: '#art=bot2:golden-sun' });
  assert.ok(b.artFor(1));
  b.env.location.hash = '#art=%E0%A4%A';
  assert.doesNotThrow(() => b.listeners.hashchange());
  assert.equal(b.artFor(1), null, 'bad hash clears the old override'); assert.ok(b.artFor(0));
});

test('walled sprite does not hide the real walls state', () => {
  const overlays = script.slice(script.indexOf('function drawCityOverlays('), script.indexOf('const GLYPH'));
  assert.match(overlays, /badge = sprite && c\.w \?/); assert.match(overlays, /if \(badge\) drawWallBadge\(/);
});

test('population picks the tier; low zoom, unmapped civs and failed loads fall back to procedural', async () => {
  const a = loadArt({ civs });
  const city = (o, p) => ({ o, p, x: 1, y: 1 });
  assert.equal(a.settlementSprite(city(0, 3), 30), null, 'first call starts loading, procedural until decoded');
  a.settlementSprite(city(0, 9), 30); await tick();
  assert.deepEqual(a.loads.sort(), ['art/settlements/sun-tier1.webp', 'art/settlements/sun-tier3.webp']);
  assert.equal(a.settlementSprite(city(0, 5), 30), a.artImgs.get('art/settlements/sun-tier1.webp'));
  assert.equal(a.settlementSprite(city(0, 6), 30), a.artImgs.get('art/settlements/sun-tier3.webp'));
  assert.equal(a.settlementSprite(city(0, 12), 30), a.artImgs.get('art/settlements/sun-tier3.webp'));
  assert.equal(a.settlementSprite(city(0, 12), a.ART_MIN_TILE_PX - 1), null, 'low zoom');
  assert.equal(a.settlementSprite(city(1, 12), 30), null, 'unmapped owner');
  const f = loadArt({ civs, imageFails: true });
  f.settlementSprite(city(0, 3), 30); await tick();
  assert.equal(f.settlementSprite(city(0, 3), 30), null, 'failed load');
  assert.equal(f.loads.length, 1, 'failed image is not retried every frame');
});

test('art key is stored in replay meta only and does not change the simulation', async () => {
  const play = async (arts) => {
    const seats = arts.map((art, i) => ({ key: 'bot' + (i + 1), label: 'Bot ' + i, model: 'heuristic', provider: 'bot', letter: 'ABCD'[i], color: '#999999', ...(art ? { art } : {}) }));
    const ac = new AbortController();
    const r = await runMatch({ seed: 77, players: seats, veilTurns: 25, maxTurns: 80, era1Turn: 8 }, seats.map((_, i) => new BotPlayer(PRESETS.bot, 77 + i * 31)), { signal: ac.signal, onFrame: (snap) => { if (snap.turn >= 15) ac.abort(); } });
    return r;
  };
  const plain = await play([null, null, null, null]);
  const art = await play(['golden-sun', null, 'https://evil.example/x', 'Golden Sun']);
  assert.equal(art.meta.civs[0].art, 'golden-sun');
  assert.ok(!('art' in art.meta.civs[1]) && !('art' in art.meta.civs[2]) && !('art' in art.meta.civs[3]));
  assert.ok(plain.meta.civs.every((c) => !('art' in c)), 'replays without --art are unchanged');
  const sim = (r) => JSON.stringify(r.turns, (k, v) => (k === 'ms' ? undefined : v)); // ms = wall-clock decision time
  assert.equal(sim(art), sim(plain));
});
