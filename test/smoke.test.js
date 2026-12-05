// Free regression tests: scripted bots only, no network, no model calls, no server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { score, veilOpen, civCities } from '../src/engine.js';
import { PRESETS, BotPlayer } from '../src/players.js';
import { runMatch } from '../src/match.js';
import { N } from '../src/map.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VEIL = 25, TURNS = 40;

async function playMatch(seed, turns = TURNS) {
  const seats = ['A', 'B', 'C', 'D'].map((letter, i) => ({
    key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999',
  }));
  const players = seats.map((_, i) => new BotPlayer(PRESETS.bot, seed + i * 31));
  const frames = [];
  const veilFell = [];
  let s;
  const ac = new AbortController();
  const replay = await runMatch({ seed, players: seats, veilTurns: VEIL, maxTurns: 80, era1Turn: 8 }, players, {
    signal: ac.signal,
    onStart: (ctx) => { s = ctx.s; },
    onFrame: (snap) => {
      if (veilOpen(s) && !veilFell.length) veilFell.push(s.turn);
      if (s.turn >= turns) ac.abort();
      frames.push({
        turn: s.turn, veilOpen: veilOpen(s),
        civs: s.civs.map((c) => ({ alive: c.alive, gold: c.gold, tech: c.tech, score: score(s, c.idx), cities: civCities(s, c.idx).length })),
        owner: s.owner.join(','), units: s.units.map((u) => [u.owner, u.type, u.x, u.y, u.hp]),
      });
    },
  });
  return { s, frames, replay, veilFell: veilFell[0] };
}

test('bots-only seeded match runs past the Veil and stays sane', async () => {
  const { s, frames, veilFell } = await playMatch(42);
  assert.equal(s.civs.length, 4);
  assert.ok(frames.length >= VEIL + 1, 'match must last past the Veil falling');
  assert.equal(veilFell, VEIL + 1, 'Veil falls on schedule');
  frames.forEach((f, i) => {
    assert.equal(f.turn, i + 1);
    assert.equal(f.veilOpen, f.turn > VEIL);
    for (const c of f.civs) for (const k of ['gold', 'tech', 'score', 'cities']) assert.ok(Number.isFinite(c[k]), `${k} finite on turn ${f.turn}`);
  });
  const last = frames.at(-1);
  assert.ok(last.civs.some((c) => c.alive), 'someone survives');
  assert.ok(last.civs.some((c) => c.score > 0));
  assert.doesNotThrow(() => JSON.stringify(frames));
  assert.equal(JSON.parse(JSON.stringify(frames)).length, frames.length);
});

test('same seed gives identical results; different seed differs', async () => {
  const a = await playMatch(7, 30), b = await playMatch(7, 30), c = await playMatch(8, 30);
  assert.deepEqual(a.frames, b.frames);
  assert.notDeepEqual(a.frames, c.frames);
});

test('example replays have the shape the viewer expects', () => {
  const dir = path.join(ROOT, 'examples');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const f of files) {
    const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    assert.ok(Array.isArray(r.turns) && r.turns.length > 0, `${f}: turns`);
    assert.ok(r.meta && r.meta.cfg && Number.isInteger(r.meta.cfg.veilTurns), `${f}: meta.cfg.veilTurns`);
    assert.equal(r.meta.n, N, `${f}: meta.n`);
    assert.equal(typeof r.meta.terrain, 'string');
    assert.equal(r.meta.terrain.length, r.meta.n * r.meta.n, `${f}: terrain size`);
    assert.ok(Array.isArray(r.meta.civs) && r.meta.civs.length >= 2, `${f}: meta.civs`);
    for (const c of r.meta.civs) for (const k of ['label', 'color', 'letter']) assert.equal(typeof c[k], 'string');
    if (r.winner) assert.ok(Number.isInteger(r.winner.idx) && r.meta.civs[r.winner.idx], `${f}: winner.idx`);
    r.turns.forEach((t, k) => {
      assert.equal(typeof t.veilOpen, 'boolean', `${f}[${k}] veilOpen`);
      assert.equal(t.civs.length, r.meta.civs.length, `${f}[${k}] civs`);
      for (const c of t.civs) { assert.equal(typeof c.name, 'string'); assert.ok(Number.isFinite(c.score)); }
      assert.ok(Array.isArray(t.cities) && Array.isArray(t.units) && Array.isArray(t.events) && Array.isArray(t.messages));
      assert.equal(t.owner.length, r.meta.n * r.meta.n, `${f}[${k}] owner`);
      for (const c of t.cities) assert.ok(r.meta.civs[c.oo], `${f}[${k}] city original owner`);
    });
  }
});

test('runMatch returns a replay with one frame per turn plus the opening frame', async () => {
  const { replay, frames } = await playMatch(3, 12);
  assert.equal(replay.turns.length, frames.length + 1);
  assert.equal(replay.turns[0].turn, 0);
  assert.equal(replay.meta.civs.length, 4);
});

test('invariants hold over a 60-turn bots match', async () => {
  const { MAX_TECH, UNITS } = await import('../src/engine.js');
  const { passable, inBounds, idx } = await import('../src/map.js');
  const seats = ['A', 'B', 'C', 'D'].map((letter, i) => ({ key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999' }));
  const players = seats.map((_, i) => new BotPlayer(PRESETS.bot, 11 + i * 31));
  const ac = new AbortController();
  let s, prevTech = null, frames = 0;
  await runMatch({ seed: 11, players: seats, veilTurns: VEIL, maxTurns: 80, era1Turn: 8 }, players, {
    signal: ac.signal,
    onStart: (ctx) => { s = ctx.s; },
    onFrame: () => {
      frames++;
      const at = `turn ${s.turn}`;
      s.civs.forEach((c, i) => {
        assert.ok(c.tech >= 0 && c.tech <= MAX_TECH, `tech in range, civ ${i}, ${at}`);
        if (prevTech) assert.ok(c.tech >= prevTech[i], `tech never decreases, civ ${i}, ${at}`);
        // engine clamps gold at 0 at the end of each turn, and it is only ever whole coins
        assert.ok(Number.isInteger(c.gold) && c.gold >= 0, `gold is a non-negative integer, civ ${i}, ${at}: ${c.gold}`);
        if (!c.alive) assert.equal(civCities(s, i).length, 0, `dead civ owns no cities, ${at}`);
      });
      prevTech = s.civs.map((c) => c.tech);
      for (const city of s.cities) {
        assert.ok(inBounds(city.x, city.y), `city in bounds, ${at}`);
        assert.equal(s.owner[idx(city.x, city.y)], city.owner, `${city.name}: owner tile matches city owner, ${at}`);
        assert.ok(city.pop >= 1, `city pop >= 1, ${at}`);
      }
      for (const u of s.units) {
        assert.ok(UNITS[u.type], `known unit type ${u.type}, ${at}`);
        assert.ok(inBounds(u.x, u.y) && passable(s.map.terrain[idx(u.x, u.y)]), `unit ${u.type} on a valid tile (${u.x},${u.y}), ${at}`);
        assert.ok(u.hp > 0, `unit alive, ${at}`);
      }
      if (s.turn >= 60) ac.abort();
    },
  });
  assert.ok(frames >= 1);
  assert.ok(s.turn === 60 || s.winner !== null, 'ran 60 turns or ended with a winner');
});

// Golden digest: per-civ score/cities/tech at turns 10, 20, 30 (seed 7).
// If you change rules ON PURPOSE, regenerate with:  UPDATE_GOLDEN=1 npm test
test('golden digest: seed 7, 30 turns', async () => {
  const { replay } = await playMatch(7, 30);
  const digest = {};
  for (const t of [10, 20, 30]) {
    digest[t] = replay.turns[t].civs.map((c) => ({ score: c.score, cities: c.cities, tech: c.tech }));
  }
  const file = path.join(ROOT, 'test', 'golden.json');
  if (process.env.UPDATE_GOLDEN) { fs.writeFileSync(file, JSON.stringify(digest, null, 2) + '\n'); return; }
  assert.deepEqual(digest, JSON.parse(fs.readFileSync(file, 'utf8')), 'behaviour changed; if intentional run UPDATE_GOLDEN=1 npm test and commit test/golden.json');
});
