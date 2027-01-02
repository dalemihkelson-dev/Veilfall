// Replay schema validator and JSON roundtrip. Bots only: no network, no model calls.
// Fresh replays are written under os.tmpdir(), never into matches/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESETS, BotPlayer } from '../src/players.js';
import { runMatch } from '../src/match.js';
import {
  REPLAY_SCHEMA_VERSION, validateReplay, formatReplayErrors, parseReplayJson,
  roundtripReplay, replayJsonStable,
} from '../src/replay-schema.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const seats = () => ['A', 'B', 'C', 'D'].map((letter, i) => ({
  key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999999',
}));

async function playBotReplay({ seed = 42, turns = 12, maxTurns = 16 } = {}) {
  const list = seats();
  const players = list.map((_, i) => new BotPlayer(PRESETS.bot, seed + i * 31));
  const ac = new AbortController();
  return runMatch(
    { seed, players: list, veilTurns: 8, maxTurns, era1Turn: 4, id: `bots-seed${seed}`, demo: true },
    players,
    { signal: ac.signal, onFrame: (snap) => { if (snap.turn >= turns) ac.abort(); } },
  );
}

function clone(data) {
  return JSON.parse(JSON.stringify(data));
}

function stripMs(replay) {
  return JSON.parse(JSON.stringify(replay, (k, v) => (k === 'ms' ? undefined : v)));
}

test('schema version constant matches current Veilfall saves', () => {
  assert.equal(REPLAY_SCHEMA_VERSION, 1);
});

test('example replays pass the schema validator', () => {
  const dir = path.join(ROOT, 'examples');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const result = validateReplay(data);
    assert.equal(result.ok, true, `${f}: ${formatReplayErrors(result)}`);
    assert.equal(replayJsonStable(data), true, `${f}: JSON stringify is not stable`);
  }
});

test('fresh bots-only replay validates, including a completed match with a winner', async () => {
  const aborted = await playBotReplay({ seed: 3, turns: 10, maxTurns: 40 });
  const done = await playBotReplay({ seed: 11, turns: 99, maxTurns: 12 });
  for (const [label, replay] of [['aborted', aborted], ['finished', done]]) {
    const result = validateReplay(replay);
    assert.equal(result.ok, true, `${label}: ${formatReplayErrors(result)}`);
    assert.equal(replay.turns[0].turn, 0);
    assert.equal(replay.meta.civs.length, 4);
  }
  assert.equal(done.winner !== null, true);
  assert.ok(Number.isInteger(done.winner.idx));
});

test('JSON roundtrip is deterministic and still valid', async () => {
  const replay = await playBotReplay({ seed: 5, turns: 12, maxTurns: 20 });
  assert.equal(replayJsonStable(replay), true);
  const once = roundtripReplay(replay);
  const twice = roundtripReplay(once);
  assert.deepEqual(once, twice);
  assert.equal(JSON.stringify(once), JSON.stringify(twice));
  const result = validateReplay(once);
  assert.equal(result.ok, true, formatReplayErrors(result));
  // Disk saves drop `basedOn: undefined` from turn-based orders; the parsed form stays valid.
  assert.equal('basedOn' in (once.turns[1].orders[0] || {}), false);
});

test('saved replay in a temp dir roundtrips and never touches matches/', async () => {
  const replay = await playBotReplay({ seed: 9, turns: 8, maxTurns: 16 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veilfall-replay-'));
  const file = path.join(dir, 'replay.json');
  try {
    fs.writeFileSync(file, JSON.stringify(replay));
    const text = fs.readFileSync(file, 'utf8');
    const parsed = parseReplayJson(text);
    assert.equal(parsed.ok, true, formatReplayErrors(parsed));
    assert.equal(JSON.stringify(parsed.data), JSON.stringify(roundtripReplay(replay)));
    assert.equal(replayJsonStable(parsed.data), true);
    const matchesDir = path.join(ROOT, 'matches');
    if (fs.existsSync(matchesDir)) {
      const leaked = fs.readdirSync(matchesDir).filter((name) => name.includes('veilfall-replay-') || name.includes('bots-seed9'));
      assert.deepEqual(leaked, []);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('same seed yields the same replay frames aside from wall-clock ms', async () => {
  const a = stripMs(await playBotReplay({ seed: 7, turns: 10, maxTurns: 20 }));
  const b = stripMs(await playBotReplay({ seed: 7, turns: 10, maxTurns: 20 }));
  const c = stripMs(await playBotReplay({ seed: 8, turns: 10, maxTurns: 20 }));
  assert.deepEqual(a.turns, b.turns);
  assert.notDeepEqual(a.turns, c.turns);
  assert.equal(validateReplay(a).ok, true);
});

test('optional civ.js fields (chronicle, wars, narratorUsage) are accepted', async () => {
  const replay = clone(await playBotReplay({ seed: 4, turns: 6, maxTurns: 12 }));
  replay.chronicle = [{ from: 0, to: 6, text: 'The bots built quietly.' }];
  replay.wars = [{ a: 0, b: 1, start: 9, end: null, lossA: 0, lossB: 0, takenByA: 0, takenByB: 0, betrayal: false }];
  replay.narratorUsage = null;
  const result = validateReplay(replay);
  assert.equal(result.ok, true, formatReplayErrors(result));
});

test('per-turn war ledgers from later replay writers are accepted', async () => {
  const replay = clone(await playBotReplay({ seed: 4, turns: 6, maxTurns: 12 }));
  const row = { a: 0, b: 1, start: 3, end: null, lossA: 1, lossB: 0, takenByA: 0, takenByB: 0, betrayal: false };
  replay.wars = [row];
  replay.turns[0].wars = [];
  for (let i = 1; i < replay.turns.length; i++) replay.turns[i].wars = i >= 3 ? [{ ...row }] : [];
  const result = validateReplay(replay);
  assert.equal(result.ok, true, formatReplayErrors(result));
});

test('rejects self-wars, reversed war spans, and bad casualty totals', async () => {
  const good = clone(await playBotReplay({ seed: 1, turns: 4, maxTurns: 8 }));
  const cases = [
    ['WAR_SELF', (r) => { r.wars = [{ a: 1, b: 1, start: 2, end: null, lossA: 0, lossB: 0, takenByA: 0, takenByB: 0 }]; }, 'wars[0]'],
    ['WAR_SPAN', (r) => { r.wars = [{ a: 0, b: 1, start: 5, end: 4, lossA: 0, lossB: 0, takenByA: 0, takenByB: 0 }]; }, 'wars[0].end'],
    ['WAR_COUNT', (r) => { r.wars = [{ a: 0, b: 1, start: 2, end: null, lossA: -1, lossB: 0, takenByA: 0, takenByB: 0 }]; }, 'wars[0].lossA'],
    ['WAR_COUNT', (r) => { r.wars = [{ a: 0, b: 1, start: 2, end: 3, lossA: 0, lossB: 0, takenByA: 1.5, takenByB: 0 }]; }, 'wars[0].takenByA'],
    ['WAR_SELF', (r) => { r.turns[1].wars = [{ a: 2, b: 2, start: 1, end: null }]; }, 'turns[1].wars[0]'],
  ];
  for (const [code, mutate, path] of cases) {
    const bad = clone(good);
    mutate(bad);
    const result = validateReplay(bad);
    assert.equal(result.ok, false, code);
    assert.ok(result.errors.some((e) => e.code === code && e.path === path), `${code} @ ${path}: ${formatReplayErrors(result)}`);
  }
});

test('unknown extra fields are ignored (no forced refactor)', async () => {
  const replay = clone(await playBotReplay({ seed: 2, turns: 4, maxTurns: 8 }));
  replay.futureField = { note: 'kept for readers that understand it' };
  replay.turns[0].extra = true;
  const result = validateReplay(replay);
  assert.equal(result.ok, true, formatReplayErrors(result));
});

test('rejects non-objects and invalid JSON with structured errors', () => {
  for (const bad of [null, undefined, 3, 'replay', [], true]) {
    const result = validateReplay(bad);
    assert.equal(result.ok, false);
    assert.ok(result.errors.length >= 1);
    assert.equal(typeof result.errors[0].path, 'string');
    assert.equal(typeof result.errors[0].code, 'string');
    assert.equal(typeof result.errors[0].message, 'string');
  }
  const parsed = parseReplayJson('{not json');
  assert.equal(parsed.ok, false);
  assert.equal(parsed.errors[0].code, 'JSON_PARSE');
});

test('rejects missing version, meta, or turns with path-coded errors', async () => {
  const good = clone(await playBotReplay({ seed: 1, turns: 4, maxTurns: 8 }));
  const cases = [
    ['VERSION', (r) => { r.version = 2; }, 'version'],
    ['META_N', (r) => { r.meta.n = 0; }, 'meta.n'],
    ['META_TERRAIN_LENGTH', (r) => { r.meta.terrain = r.meta.terrain.slice(1); }, 'meta.terrain'],
    ['CFG_VEIL', (r) => { delete r.meta.cfg.veilTurns; }, 'meta.cfg.veilTurns'],
    ['TURNS_EMPTY', (r) => { r.turns = []; }, 'turns'],
    ['TURN_CIVS', (r) => { r.turns[1].civs = r.turns[1].civs.slice(0, 2); }, 'turns[1].civs'],
    ['OWNER_LENGTH', (r) => { r.turns[0].owner = '.'; }, 'turns[0].owner'],
    ['WINNER_IDX', (r) => { r.winner = { idx: 9, reason: 'nope' }; }, 'winner.idx'],
    ['INVARIANT_VEIL', (r) => { r.turns[0].veilOpen = true; }, 'turns[0].veilOpen'],
    ['UNIT_TYPE', (r) => { r.turns[0].units[0] = [0, 'dragon', 1, 1, 10]; }, 'turns[0].units[0][1]'],
    ['CITY_OWNER', (r) => { r.turns[0].cities[0].o = 8; }, 'turns[0].cities[0].o'],
    ['CIV_COLOR', (r) => { r.meta.civs[0].color = 'red'; }, 'meta.civs[0].color'],
  ];
  for (const [code, mutate, path] of cases) {
    const bad = clone(good);
    mutate(bad);
    const result = validateReplay(bad);
    assert.equal(result.ok, false, code);
    assert.ok(result.errors.some((e) => e.code === code && e.path === path), `${code} @ ${path}: ${formatReplayErrors(result)}`);
  }
});

test('formatReplayErrors lists every collected problem', () => {
  const result = validateReplay({ version: 1 });
  assert.equal(result.ok, false);
  const text = formatReplayErrors(result);
  assert.match(text, /meta/);
  assert.match(text, /turns/);
});
