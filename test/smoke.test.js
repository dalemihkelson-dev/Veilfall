// Free regression tests: scripted bots only, no network, no model calls, no server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGame, resolveTurn, score, veilOpen, civCities } from '../src/engine.js';
import { systemPrompt, buildView } from '../src/prompt.js';
import { PRESETS, BotPlayer } from '../src/players.js';
import { N } from '../src/map.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VEIL = 25, TURNS = 40;

async function playMatch(seed, turns = TURNS) {
  const seats = ['A', 'B', 'C', 'D'].map((letter, i) => ({
    key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999',
  }));
  const players = seats.map((_, i) => new BotPlayer(PRESETS.bot, seed + i * 31));
  const s = createGame({ seed, players: seats, veilTurns: VEIL, maxTurns: 80, era1Turn: 8 });
  const frames = [];
  const veilFell = [];
  for (let t = 1; t <= turns && s.winner === null; t++) {
    const before = s.turn;
    s.turn++;
    const decisions = await Promise.all(s.civs.map((civ, i) => (civ.alive
      ? players[i].decide(systemPrompt(s, i), buildView(s, i), s, i) : null)));
    resolveTurn(s, decisions);
    assert.equal(s.turn, before + 1, 'turn must advance by exactly one');
    if (veilOpen(s) && !veilFell.length) veilFell.push(s.turn);
    frames.push({
      turn: s.turn, veilOpen: veilOpen(s),
      civs: s.civs.map((c) => ({ alive: c.alive, gold: c.gold, tech: c.tech, score: score(s, c.idx), cities: civCities(s, c.idx).length })),
      owner: s.owner.join(','), units: s.units.map((u) => [u.owner, u.type, u.x, u.y, u.hp]),
    });
  }
  return { s, frames, veilFell: veilFell[0] };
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
