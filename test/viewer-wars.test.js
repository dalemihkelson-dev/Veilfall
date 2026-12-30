// Highlights war list: recorded ledger, or rebuilt from events on older replays. No network.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../viewer/index.html', import.meta.url), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const src = script.slice(script.indexOf('function sameWarPair('), script.indexOf('function highlights('));
const { warsForTurn } = new Function(src + '\nreturn { warsForTurn };')();

const example = JSON.parse(readFileSync(new URL('../examples/real-time-1000-years.json', import.meta.url), 'utf8'));

test('viewer script still parses with war-ledger helpers', () => {
  assert.doesNotThrow(() => new Function(script));
});

test('older example replay has no wars field, but Highlights can rebuild the wars', () => {
  assert.equal(example.wars, undefined);
  const k = example.turns.length - 1;
  const wars = warsForTurn(example, k);
  const warEvents = example.turns.flatMap((t, j) => (t.events || []).filter((e) => e.type === 'war').map((e) => ({ turn: j, e })));
  assert.equal(warEvents.length, 3);
  assert.equal(wars.length, 3);
  assert.deepEqual(wars.map((w) => [w.a, w.b, w.start]), [[0, 3, 112], [1, 3, 112], [2, 3, 134]]);
  assert.ok(wars[0].takenByA + wars[0].takenByB > 0, 'captures during the first war should be counted');
  assert.ok(wars[1].takenByA + wars[1].takenByB > 0, 'captures during the second war should be counted');
  assert.ok(wars.every((w) => w.lossA === null && w.lossB === null), 'old replays do not record per-war casualties');
  assert.equal(warsForTurn(example, 111).length, 0);
  assert.equal(warsForTurn(example, 112).length, 2);
});

test('40-turn example replay rebuilds its two wars and their end turns', () => {
  const replay = JSON.parse(readFileSync(new URL('../examples/first-match-40-turns.json', import.meta.url), 'utf8'));
  assert.equal(replay.wars, undefined);
  const wars = warsForTurn(replay, replay.turns.length - 1);
  assert.deepEqual(wars.map((w) => [w.a, w.b, w.start, w.end]), [[3, 1, 19, 21], [3, 1, 26, 29]]);
});

test('recorded ledger is preferred and filtered to the current turn', () => {
  const replay = {
    wars: [
      { a: 0, b: 1, start: 4, end: 6, lossA: 2, lossB: 1, takenByA: 1, takenByB: 0, betrayal: false },
      { a: 2, b: 3, start: 8, end: null, lossA: 0, lossB: 0, takenByA: 0, takenByB: 0, betrayal: true },
    ],
    turns: [{ civs: [] }, { civs: [] }],
  };
  assert.equal(warsForTurn(replay, 3).length, 0);
  assert.equal(warsForTurn(replay, 4).length, 1);
  assert.equal(warsForTurn(replay, 8)[1].betrayal, true);
});

test('a turn snapshot keeps that turn\'s casualties and captures', () => {
  const early = { a: 0, b: 1, start: 2, end: null, lossA: 1, lossB: 0, takenByA: 0, takenByB: 0, betrayal: false };
  const later = { a: 0, b: 1, start: 2, end: 4, lossA: 4, lossB: 2, takenByA: 2, takenByB: 1, betrayal: false };
  const replay = {
    wars: [later],
    turns: [
      { civs: [{ alive: true }, { alive: true }], wars: [], events: [] },
      { civs: [{ alive: true }, { alive: true }], wars: [], events: [] },
      { civs: [{ alive: true }, { alive: true }], wars: [early], events: [{ type: 'war', civs: [0, 1], text: 'WAR' }] },
      { civs: [{ alive: true }, { alive: true }], wars: [early], events: [] },
      { civs: [{ alive: true }, { alive: true }], wars: [later], events: [] },
    ],
  };
  const mid = warsForTurn(replay, 2)[0];
  assert.equal(mid.lossA + mid.lossB, 1);
  assert.equal(mid.takenByA + mid.takenByB, 0);
  assert.equal(mid.end, null);
  assert.equal(mid.lossesAreFinal, false);
  const end = warsForTurn(replay, 4)[0];
  assert.equal(end.lossA + end.lossB, 6);
  assert.equal(end.takenByA, 2);
  assert.equal(end.end, 4);
});

test('a final-only ledger does not show later captures while scrubbing', () => {
  const turns = Array.from({ length: 6 }, () => ({ civs: [{ alive: true }, { alive: true }], events: [] }));
  turns[2].events = [{ type: 'war', civs: [0, 1], text: 'WAR declared' }];
  turns[3].events = [{ type: 'capture', civs: [0, 1], text: 'captured a city' }];
  turns[5].events = [
    { type: 'capture', civs: [0, 1], text: 'captured a city' },
    { type: 'capture', civs: [1, 0], text: 'captured a city' },
    { type: 'treaty', civs: [0, 1], text: 'PEACE' },
  ];
  const replay = {
    wars: [{ a: 0, b: 1, start: 2, end: 5, lossA: 3, lossB: 1, takenByA: 2, takenByB: 1, betrayal: false }],
    turns,
  };
  const mid = warsForTurn(replay, 3)[0];
  assert.equal(mid.takenByA, 1);
  assert.equal(mid.takenByB, 0);
  assert.equal(mid.end, null);
  assert.equal(mid.lossA + mid.lossB, 4);
  assert.equal(mid.lossesAreFinal, true);
  const end = warsForTurn(replay, 5)[0];
  assert.equal(end.takenByA, 2);
  assert.equal(end.takenByB, 1);
  assert.equal(end.lossesAreFinal, false);
  assert.match(html, /by match end/);
});
