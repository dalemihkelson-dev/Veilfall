// The balance report tool must keep working: bots only, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playBotMatch, summarise } from '../tools/balance.js';

test('balance report plays bot matches to a finish and summarises them', async () => {
  const results = [];
  for (const seed of [1, 2, 3]) results.push(await playBotMatch({ seed }));
  for (const r of results) {
    assert.ok(r.winner >= 0 && r.winner < 4, 'has a winner');
    assert.ok(r.turns > 25 && r.turns <= 80, 'ends after the Veil and by the time limit');
    assert.ok(['domination', 'last standing', 'score at time limit'].includes(r.kind), r.kind);
  }
  assert.deepEqual(await playBotMatch({ seed: 2 }), results[1], 'deterministic for a seed');
  const sum = summarise(results);
  assert.equal(sum.matches, 3);
  assert.equal(sum.seatWins.reduce((a, b) => a + b, 0), 3);
});

test('balance report fails loudly when a bot throws (no silent empty orders)', async () => {
  const { PRESETS, BotPlayer } = await import('../src/players.js');
  const makePlayer = (i, seed) => {
    const bot = new BotPlayer(PRESETS.bot, seed + i * 31);
    if (i !== 2) return bot;
    let calls = 0;
    return { decide: (...a) => { if (++calls === 3) throw new Error('injected bot failure'); return bot.decide(...a); } };
  };
  await assert.rejects(playBotMatch({ seed: 5, makePlayer }), /seed 5, seat C: injected bot failure/);
});
