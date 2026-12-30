// War ledger: every declared or crisis war is recorded, and replays carry that ledger.
// Bots only, no network, no model calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, BotPlayer } from '../src/players.js';
import { runMatch } from '../src/match.js';

const seats = ['A', 'B', 'C', 'D'].map((letter, i) => ({
  key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999',
}));

async function play(seed) {
  const players = seats.map((_, i) => new BotPlayer(PRESETS.bot, seed + i * 31));
  let s;
  const replay = await runMatch({ seed, players: seats, veilTurns: 25, maxTurns: 80, era1Turn: 8 }, players, {
    onStart: (ctx) => { s = ctx.s; },
  });
  return { s, replay };
}

function pairOpen(wars, a, b, turn) {
  return wars.some((w) => ((w.a === a && w.b === b) || (w.a === b && w.b === a)) && w.start <= turn && (w.end === null || w.end >= turn));
}

test('replay includes the war ledger, including Hour of Choosing wars', async () => {
  const { s, replay } = await play(1);
  assert.ok(Array.isArray(replay.wars), 'runMatch replay must carry wars');
  assert.equal(replay.wars.length, s.wars.length);
  assert.deepEqual(replay.wars, s.wars.map((w) => ({ ...w })));
  assert.deepEqual(replay.turns[0].wars, []);
  assert.deepEqual(replay.turns[replay.turns.length - 1].wars, replay.wars);
  for (const frame of replay.turns) assert.ok(Array.isArray(frame.wars), `turn ${frame.turn} must store the war ledger`);

  const warEvents = [];
  for (const t of replay.turns) for (const e of t.events || []) if (e.type === 'war') warEvents.push({ turn: t.turn, e });
  assert.ok(warEvents.length > 0, 'seed 1 should produce wars');
  assert.ok(warEvents.some(({ e }) => /chose WAR/.test(e.text)), 'seed 1 should include a crisis war');
  for (const { turn, e } of warEvents) {
    const [a, b] = e.civs;
    assert.ok(pairOpen(replay.wars, a, b, turn), `war event on turn ${turn} (${e.text}) missing from ledger`);
  }
});

test('recorded wars keep casualty and city-capture tallies', async () => {
  const { replay } = await play(7);
  assert.ok(replay.wars.some((w) => w.lossA + w.lossB > 0), 'some war should record fallen units');
  assert.ok(replay.wars.some((w) => w.takenByA + w.takenByB > 0), 'some war should record captured cities');
  const grew = replay.wars.find((w) => w.lossA + w.lossB > 0);
  const earlier = replay.turns.find((frame) => frame.turn > grew.start && frame.turn < replay.turns.length - 1
    && (frame.wars.find((row) => row.start === grew.start && row.a === grew.a && row.b === grew.b)?.lossA ?? 0)
      + (frame.wars.find((row) => row.start === grew.start && row.a === grew.a && row.b === grew.b)?.lossB ?? 0)
      < grew.lossA + grew.lossB);
  assert.ok(earlier, 'an earlier turn should store fewer casualties than the final ledger');
  for (const w of replay.wars) {
    for (const k of ['a', 'b', 'start', 'lossA', 'lossB', 'takenByA', 'takenByB']) assert.equal(typeof w[k], 'number');
    assert.equal(typeof w.betrayal, 'boolean');
    assert.ok(w.end === null || Number.isInteger(w.end));
  }
});
