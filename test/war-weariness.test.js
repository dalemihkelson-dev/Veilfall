// Experimental war weariness (cfg.warWeariness). Bots only, no network, no model calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, warWearinessTick, wearyMult, cityYields, relKey } from '../src/engine.js';
import { PRESETS, BotPlayer } from '../src/players.js';
import { runMatch } from '../src/match.js';

const seats = () => ['A', 'B', 'C', 'D'].map((letter, i) => ({ key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999999' }));
async function play(seed, cfg = {}, turns = 40) {
  const ac = new AbortController(); let s;
  const replay = await runMatch({ seed, players: seats(), veilTurns: 25, maxTurns: 80, era1Turn: 8, ...cfg }, seats().map((_, i) => new BotPlayer(PRESETS.bot, seed + i * 31)), {
    signal: ac.signal, onStart: (ctx) => { s = ctx.s; }, onFrame: (snap) => { if (snap.turn >= turns) ac.abort(); },
  });
  return { s, sim: JSON.stringify(replay.turns, (k, v) => (k === 'ms' ? undefined : v)), replay };
}

test('off by default: no cfg key, no weariness, same match as an explicit 0', async () => {
  const a = await play(5), b = await play(5, { warWeariness: 0 });
  assert.ok(!('warWeariness' in a.replay.meta.cfg));
  assert.ok(a.s.civs.every((c) => !c.weary));
  assert.equal(a.sim, b.sim);
});

test('on: deterministic for a seed and changes the match', async () => {
  const a = await play(5, { warWeariness: 2 }), b = await play(5, { warWeariness: 2 }), off = await play(5);
  assert.equal(a.replay.meta.cfg.warWeariness, 2);
  assert.equal(a.sim, b.sim);
  assert.notEqual(a.sim, off.sim);
});

test('weariness grows with wars and conquests, decays in peace, penalty capped at 40%', () => {
  const s = createGame({ seed: 3, warWeariness: 2, players: seats() });
  s.civs[0].origin = s.civs[1].origin = 'humans';
  s.rel[relKey(0, 1)] = 'war';
  warWearinessTick(s);
  assert.equal(s.civs[0].weary, 1); assert.equal(s.civs[1].weary, 1); assert.ok(!s.civs[2].weary);
  const city = s.cities.find((c) => c.owner === 1); city.owner = 0; // conquered by civ 0
  warWearinessTick(s);
  assert.equal(s.civs[0].weary, 2.4); // 1 * 0.9 + 1 war + 0.5 conquered
  s.rel[relKey(0, 1)] = 'peace'; city.owner = 1;
  warWearinessTick(s);
  assert.ok(Math.abs(s.civs[0].weary - 2.16) < 1e-9);
  s.civs[0].weary = 500;
  assert.equal(wearyMult(s, s.civs[0]), 0.6);
  const cap = s.cities.find((c) => c.owner === 0);
  const tired = cityYields(s, cap); s.civs[0].weary = 0; const fresh = cityYields(s, cap);
  assert.equal(tired.food, fresh.food, 'food is untouched');
  assert.equal(tired.prod, Math.round(fresh.prod * 0.6)); assert.equal(tired.gold, Math.round(fresh.gold * 0.6));
});
