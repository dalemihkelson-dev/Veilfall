// Highlights war totals follow the timeline; old replays without per-turn wars still load.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../viewer/index.html', import.meta.url), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const src = script.slice(script.indexOf('function warKey('), script.indexOf('function highlights('));
assert.ok(src.includes('function warsAt'), 'viewer defines warsAt');

function load(replay, extras = '') {
  const fn = new Function('R', 'RT', 'ypt', `${src}\n${extras}\nreturn { warsAt, reconstructWar };`);
  return fn(replay, () => false, () => 1);
}

const civs = [{ name: 'A', color: '#111' }, { name: 'B', color: '#222' }];

test('scrubbed highlights use war totals up to the viewed turn', () => {
  const replay = {
    wars: [{ a: 0, b: 1, start: 2, end: 5, lossA: 9, lossB: 8, takenByA: 3, takenByB: 2, betrayal: false }],
    turns: [
      { turn: 0, wars: [], events: [], units: [], civs },
      { turn: 1, wars: [], events: [], units: [], civs },
      { turn: 2, wars: [{ a: 0, b: 1, start: 2, end: null, lossA: 1, lossB: 0, takenByA: 0, takenByB: 0, betrayal: false }], events: [], units: [], civs },
      { turn: 3, wars: [{ a: 0, b: 1, start: 2, end: null, lossA: 2, lossB: 1, takenByA: 1, takenByB: 0, betrayal: false }], events: [], units: [], civs },
      { turn: 4, wars: [{ a: 0, b: 1, start: 2, end: null, lossA: 4, lossB: 3, takenByA: 1, takenByB: 1, betrayal: false }], events: [], units: [], civs },
      { turn: 5, wars: [{ a: 0, b: 1, start: 2, end: 5, lossA: 9, lossB: 8, takenByA: 3, takenByB: 2, betrayal: false }], events: [], units: [], civs },
    ],
  };
  const { warsAt } = load(replay);
  const early = warsAt(3)[0];
  assert.equal(early.lossA + early.lossB, 3);
  assert.equal(early.takenByA, 1);
  const late = warsAt(5)[0];
  assert.equal(late.lossA + late.lossB, 17);
});

test('old replays without per-turn wars reconstruct totals from events', () => {
  const replay = {
    wars: [{ a: 0, b: 1, start: 1, end: 2, lossA: 4, lossB: 4, takenByA: 2, takenByB: 1, betrayal: true }],
    turns: [
      { turn: 0, events: [], units: [[1, 'warrior', 4, 4, 10]], civs },
      { turn: 1, events: [{ type: 'battle', text: "A's swordsman destroyed B's warrior.", civs: [0, 1], x: 4, y: 4 }], units: [], civs },
      { turn: 2, events: [{ type: 'capture', text: 'A CAPTURED B city.', civs: [0, 1], x: 5, y: 5 }], units: [], civs },
    ],
  };
  const { warsAt } = load(replay);
  const mid = warsAt(1)[0];
  assert.equal(mid.lossB, 1);
  assert.equal(mid.takenByA, 0, 'early scrub must not show end-of-match city totals');
  assert.notEqual(mid.takenByA, replay.wars[0].takenByA);
  const end = warsAt(2)[0];
  assert.equal(end.takenByA, 2, 'final turn may use the saved end-of-match totals');
  assert.equal(end.betrayal, true);
});

test('viewer script still parses with front-line cues', () => {
  assert.doesNotThrow(() => new Function(script));
  assert.match(html, /function drawFronts/);
  assert.match(html, /fighters\.length/);
});
