// Replay scoreboard (AI view): the viewer's numbers must be the replay's numbers. Bots only, no network.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNITS } from '../src/engine.js';
import { PRESETS, BotPlayer } from '../src/players.js';
import { runMatch } from '../src/match.js';

const html = readFileSync(new URL('../viewer/index.html', import.meta.url), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const src = script.slice(script.indexOf('function scoreTurns('), script.indexOf('function drawMarks('));
const { scoreTurns, scoreboardRows, scoreboardHtml } = new Function(src + '\nreturn { scoreTurns, scoreboardRows, scoreboardHtml };')();
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (k) => `T${k}`;

async function botReplay(seed = 11, turns = 45) {
  const seats = ['A', 'B', 'C', 'D'].map((letter, i) => ({ key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999999' }));
  const ac = new AbortController();
  return runMatch({ seed, players: seats, veilTurns: 10, maxTurns: 80, era1Turn: 8 }, seats.map((_, i) => new BotPlayer(PRESETS.bot, seed + i * 31)),
    { signal: ac.signal, onFrame: (snap) => { if (snap.turn >= turns) ac.abort(); } });
}

test('scoreTurns: every turn when few, else evenly spaced from k down to 0', () => {
  assert.deepEqual(scoreTurns(0), [0]);
  assert.deepEqual(scoreTurns(3), [3, 2, 1, 0]);
  const t = scoreTurns(45, 8);
  assert.equal(t.length, 8); assert.equal(t[0], 45); assert.equal(t[t.length - 1], 0);
  assert.ok(t.every((j, n) => n === 0 || j < t[n - 1]), 'strictly newest first');
});

test('replay frames carry army = base strength of the civ units, the same sum score() uses', async () => {
  const r = await botReplay();
  let sawArmy = false;
  for (const T of r.turns) {
    T.civs.forEach((c, i) => {
      const expect = T.units.filter((u) => u[0] === i).reduce((a, u) => a + UNITS[u[1]].str, 0);
      assert.equal(c.army, expect, `turn ${T.turn} civ ${i}`);
      if (c.army > 0) sawArmy = true;
    });
  }
  assert.ok(sawArmy, 'bots built an army, so the check is not trivially zero');
});

test('scoreboard numbers match the replay for every civ and every shown turn', async () => {
  const r = await botReplay();
  for (const k of [0, 5, r.turns.length - 1]) {
    const board = scoreboardRows(r, k);
    assert.equal(board.length, r.meta.civs.length);
    assert.deepEqual(board.map((b) => b.i).sort(), r.meta.civs.map((_, i) => i), 'every civ once');
    for (const { i, rows } of board) {
      assert.deepEqual(rows.map((x) => x.k), scoreTurns(k));
      for (const x of rows) {
        const s = r.turns[x.k].civs[i];
        assert.deepEqual([x.score, x.cities, x.army, x.alive], [s.score, s.cities, s.army, s.alive], `civ ${i} turn ${x.k}`);
      }
    }
    const h = scoreboardHtml(r, k, esc, when);
    for (const { i, rows } of board) {
      assert.ok(h.includes(esc(r.turns[k].civs[i].name)));
      const x = rows[0];
      if (x.alive) assert.ok(h.includes(`<td>${x.score}</td><td>${x.cities}</td><td>${x.army}</td>`), `civ ${i} row for turn ${k} is in the panel`);
    }
    const scores = board.map((b) => r.turns[k].civs[b.i].score);
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a), 'leader first');
  }
});

test('old replays without army show a dash, names are escaped', () => {
  const old = { meta: { cfg: {}, civs: [{ label: 'Bot <A>', color: '#123456' }] }, turns: [{ civs: [{ name: '<b>x</b>', alive: true, score: 12, cities: 2 }] }] };
  const h = scoreboardHtml(old, 0, esc, when);
  assert.ok(h.includes('<td>12</td><td>2</td><td>–</td>'));
  assert.ok(!h.includes('<b>x</b>') && h.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(!/undefined|NaN/.test(h));
});
