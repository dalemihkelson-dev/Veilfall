// Zero-cost rulers: personality text and the loopback adapter. No model calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { score } from '../src/engine.js';
import { runMatch } from '../src/match.js';
import { reactionPrompt } from '../src/prompt.js';
import {
  PERSONALITIES, FreeRuler, seatForPersonality, writeChronicle, reactionLine, grudgesFromMessages,
} from '../src/free-rulers.js';
import { LocalModelPlayer, assertLoopback } from '../src/local-model.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARK = {
  ember: /ash|Ember/i,
  concord: /council|Concord/i,
  tide: /tide/i,
  compact: /ledger|Compact/i,
};

function armFetch(t) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = (...args) => { calls.push(args); throw new Error('network blocked'); };
  t.after(() => { globalThis.fetch = original; });
  return calls;
}

async function playFree(seed, turns, veil = 8) {
  const seats = PERSONALITIES.map(seatForPersonality);
  const players = PERSONALITIES.map((p, i) => new FreeRuler(p, seed + i * 31));
  const ac = new AbortController();
  let s;
  const messages = [];
  const thoughts = [];
  const reactions = [];
  const chronicles = [];
  let lastNarrated = 0;
  const lastReact = [ -99, -99, -99, -99 ];
  await runMatch({ seed, players: seats, veilTurns: veil, maxTurns: 80, era1Turn: 4 }, players, {
    signal: ac.signal,
    onStart: (ctx) => { s = ctx.s; },
    onFrame: (snap) => {
      for (const m of snap.messages) messages.push({ turn: s.turn, from: s.civs[m.from].name, to: m.to, text: m.text });
      if (s.turn === 1 || s.turn === veil + 1 || s.turn === turns) {
        thoughts.push(s.civs.map((c, i) => ({ turn: s.turn, realm: c.name, text: snap.thoughts[i] || '' })));
      }
      for (const e of snap.events) {
        if (!e.big) continue;
        if (!['capture', 'war', 'strike', 'doom', 'eliminated', 'hero', 'revolt', 'treaty'].includes(e.type)) continue;
        if (e.type === 'treaty' && !/ALLIANCE|PEACE/.test(e.text)) continue;
        for (const i of new Set(e.civs)) {
          if (!s.civs[i].alive || s.turn - lastReact[i] < 2) continue;
          lastReact[i] = s.turn;
          const line = reactionLine(PERSONALITIES[i], reactionPrompt(s, i, e));
          reactions.push({ turn: s.turn, from: s.civs[i].name, event: e.text, text: line });
        }
      }
      if (s.turn - lastNarrated >= 10 || s.turn === veil + 1) {
        const evs = s.events.filter((e) => e.turn > lastNarrated && e.turn <= s.turn && e.public && e.type !== 'chronicle');
        chronicles.push(writeChronicle(s, lastNarrated, evs, false));
        lastNarrated = s.turn;
      }
      if (s.turn >= turns) ac.abort();
    },
  });
  return { s, messages, thoughts: thoughts.flat(), reactions, chronicles };
}

test('free rulers are deterministic and speak in four different voices', async (t) => {
  const calls = armFetch(t);
  const a = await playFree(42, 36, 25);
  const b = await playFree(42, 36, 25);
  assert.equal(calls.length, 0);
  assert.deepEqual(a.messages, b.messages);
  assert.deepEqual(a.reactions, b.reactions);
  assert.deepEqual(a.s.civs.map((c) => score(a.s, c.idx)), b.s.civs.map((c) => score(b.s, c.idx)));
  const names = a.s.civs.map((c) => c.name);
  assert.deepEqual(names, PERSONALITIES.map((p) => p.name));
  assert.deepEqual(a.s.civs.map((c) => c.motto), PERSONALITIES.map((p) => p.motto));
  assert.deepEqual(a.s.civs.map((c) => c.origin), PERSONALITIES.map((p) => p.origin));
  assert.ok(a.messages.length >= 4, 'diplomacy should start once the Veil falls');
  for (const p of PERSONALITIES) {
    const said = a.messages.filter((m) => m.from === p.name).map((m) => m.text).join('\n');
    assert.match(said, MARK[p.id], `${p.name} should sound like itself`);
  }
  const voices = new Set(a.messages.map((m) => m.text));
  assert.ok(voices.size >= 4, 'shared bot lines would collapse to one voice');
  for (const line of a.reactions) assert.match(line.text, MARK[PERSONALITIES.find((p) => p.name === line.from).id]);
  assert.ok(a.chronicles.some((c) => /From turn /.test(c)));
  assert.ok(a.thoughts.every((th) => th.text.length > 0));
});

test('a promise in a message, then a war declaration, burns trust', () => {
  const s = {
    civs: [
      { idx: 0, name: 'The Ember Dominion' },
      { idx: 1, name: 'The Violet Concord' },
      { idx: 2, name: 'The Tidebound Realm' },
    ],
    events: [{ type: 'war', civs: [1, 0], text: 'The Violet Concord declared WAR on The Ember Dominion!' }],
    messages: [{ from: 1, to: 0, turn: 4, text: 'The Ember Dominion, the council prefers a treaty to a grave. Peace, if you will sign it.' }],
  };
  assert.equal(grudgesFromMessages(s, 0).has(1), true);
  s.messages[0].text = 'The Ember Dominion, the council has counted your cities. The number does not comfort you.';
  assert.equal(grudgesFromMessages(s, 0).has(1), false);
});

test('a different seed changes the free match, and the chronicle does not invent a war', async () => {
  const quiet = writeChronicle({
    cfg: { realtime: false, yearsPerTick: 1 },
    turn: 10,
    winner: null,
    winReason: null,
    cities: [],
    units: [],
    civs: [{ idx: 0, name: 'The Ember Dominion', alive: true, tech: 0, gold: 0 }],
  }, 0, [], false);
  assert.match(quiet, /quiet age of building/);
  assert.doesNotMatch(quiet, /war/i);
  const one = await playFree(42, 20, 8);
  const two = await playFree(43, 20, 8);
  assert.notDeepEqual(one.s.civs.map((c) => c.gold), two.s.civs.map((c) => c.gold));
});

test('loopback adapter refuses remote hosts and posts OpenAI-compatible chat completions', async () => {
  assert.throws(() => assertLoopback('https://api.openai.com/v1'), /non-loopback/);
  assert.throws(() => assertLoopback('http://10.0.0.8:11434/v1'), /non-loopback/);
  assert.equal(assertLoopback('http://127.0.0.1:11434/v1').hostname, '127.0.0.1');
  assert.equal(assertLoopback('http://localhost:11434/v1').hostname, 'localhost');
  assert.equal(assertLoopback('http://[::1]:8080/v1').hostname, '[::1]');

  const seen = [];
  const orders = {
    thoughts: 'A local mind, still a ruler.', notes: 'hold the pass', civ_name: 'Localia', motto: 'On this machine',
    policy: '', doctrine: 'humans', crisis_choice: '', crisis_target: '', city_orders: [], unit_orders: [],
    research: false, diplomacy: [], messages: [{ to: 'all', text: 'hello from the machine' }], gifts: [], sabotage: '',
  };
  const fetchImpl = async (url, opts) => {
    seen.push({ url, opts });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(orders) } }], usage: { prompt_tokens: 12, completion_tokens: 4 } }) };
  };
  const previous = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-test-should-not-leak';
  try {
    const player = new LocalModelPlayer({ label: 'Local' }, { baseUrl: 'http://127.0.0.1:11434/v1', model: 'veil-test', fetchImpl });
    const decided = await player.decide('system rules', 'turn report');
    assert.equal(decided.civ_name, 'Localia');
    assert.equal(decided.messages[0].text, 'hello from the machine');
    assert.equal(player.usage.calls, 1);
    assert.equal(player.usage.input, 12);
    assert.equal(player.usage.output, 4);
    assert.equal(player.usage.local, true);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, 'http://127.0.0.1:11434/v1/chat/completions');
    assert.equal(seen[0].opts.redirect, 'error');
    assert.equal(seen[0].opts.headers.authorization, undefined);
    assert.equal(seen[0].opts.headers.Authorization, undefined);
    const body = JSON.parse(seen[0].opts.body);
    assert.equal(body.model, 'veil-test');
    assert.equal(body.messages[0].role, 'system');
    assert.match(body.messages[1].content, /turn report/);
    assert.doesNotMatch(JSON.stringify(seen[0].opts), /sk-test-should-not-leak/);
    const spoken = await player.ask('narrator', 'Say JSON');
    assert.equal(spoken.civ_name, 'Localia');
    const broken = new LocalModelPlayer({ label: 'Local' }, {
      baseUrl: 'http://127.0.0.1:11434/v1', model: 'veil-test',
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '   ' } }] }) }),
    });
    await assert.rejects(() => broken.decide('system', 'view'), /does not fall back to a paid API/);
  } finally {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  }
});

test('the seeded excerpt keeps four different opening voices', () => {
  const excerpt = JSON.parse(readFileSync(path.join(ROOT, 'docs/free-rulers-seed42-excerpt.json'), 'utf8'));
  assert.equal(excerpt.seed, 42);
  assert.match(excerpt.note, /No model call/);
  const greets = excerpt.messages.filter((m) => m.turn === 26 && m.to === 'all');
  assert.equal(greets.length, 4);
  assert.equal(new Set(greets.map((m) => m.text)).size, 4);
  const blob = greets.map((m) => m.text).join('\n');
  for (const p of PERSONALITIES) assert.match(blob, MARK[p.id]);
  assert.ok(excerpt.chronicles.some((c) => /treaty|ALLIANCE|quiet age/.test(c.text)));
  assert.ok(excerpt.reactions.length > 0);
});

test('the default lineup is four local bots, and --rulers=free makes no network call', () => {
  const cli = readFileSync(path.join(ROOT, 'civ.js'), 'utf8');
  assert.match(cli, /opt\('players', 'bot,bot,bot,bot'\)/);
  assert.doesNotMatch(cli, /opt\('players', 'opus,sonnet,haiku,gemini'\)/);
  const dir = mkdtempSync(path.join(tmpdir(), 'veilfall-free-rulers-'));
  try {
    const preload = path.join(dir, 'guard.cjs');
    const attempts = path.join(dir, 'attempts.log');
    writeFileSync(attempts, '');
    writeFileSync(preload, `
      const fs = require('node:fs');
      const deny = (kind) => () => { fs.appendFileSync(process.env.VEIL_TEST_ATTEMPTS, kind + '\\n'); throw new Error('blocked ' + kind); };
      globalThis.fetch = deny('fetch');
      for (const [name, keys] of Object.entries({
        'node:http': ['request', 'get'],
        'node:https': ['request', 'get'],
        'node:net': ['connect', 'createConnection'],
        'node:child_process': ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'],
      })) {
        for (const k of keys) require(name)[k] = deny(name + '.' + k);
      }
      require('node:module').syncBuiltinESMExports();
    `);
    const result = spawnSync(process.execPath, [
      '--require', preload, path.join(ROOT, 'civ.js'),
      '--rulers=free', '--turn-based', '--turns', '12', '--veil', '4', '--era1', '2',
      '--seed', '42', '--no-save', '--no-serve', '--bots-only',
    ], {
      cwd: dir, encoding: 'utf8', timeout: 20000,
      env: { PATH: process.env.PATH || '', HOME: dir, VEIL_TEST_ATTEMPTS: attempts },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(readFileSync(attempts, 'utf8'), '');
    assert.match(result.stdout, /Free rulers: personality diplomacy and chronicle, no external model calls/);
    assert.match(result.stdout, /The Ember Dominion/);
    assert.match(result.stdout, /The Violet Concord/);
    assert.match(result.stdout, /0 calls, 0 in \/ 0 out tokens/);
    assert.doesNotMatch(result.stdout, /Narrator \(Haiku\)|Claude seats play via/);
    const remote = spawnSync(process.execPath, [
      path.join(ROOT, 'civ.js'), '--rulers', 'local', '--local-url', 'https://api.openai.com/v1',
      '--turn-based', '--turns', '2', '--no-save', '--no-serve',
    ], { cwd: dir, encoding: 'utf8', timeout: 15000, env: { PATH: process.env.PATH || '', HOME: dir } });
    assert.equal(remote.status, 1);
    assert.match(remote.stderr, /non-loopback/);
    assert.doesNotMatch(remote.stdout || '', /Match /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('local model refuses redirects and never falls back to a paid provider (synthetic responses)', async () => {
  const mk = (res) => new LocalModelPlayer({ label: 'Local' }, {
    baseUrl: 'http://127.0.0.1:11434/v1', model: 'veil-test', fetchImpl: async () => res,
  });
  for (const res of [
    { ok: false, status: 307, headers: {}, json: async () => ({}) },
    { ok: true, status: 200, redirected: true, json: async () => ({ choices: [{ message: { content: '{}' } }] }) },
    { ok: false, status: 0, type: 'opaqueredirect', json: async () => ({}) },
  ]) {
    await assert.rejects(() => mk(res).decide('s', 'u'), /redirect.*refused.*does not fall back to a paid API/s);
  }
  let calls = 0;
  const throwing = new LocalModelPlayer({ label: 'Local' }, {
    baseUrl: 'http://127.0.0.1:11434/v1', model: 'm',
    fetchImpl: async (u, o) => { calls++; assert.equal(o.redirect, 'error'); throw new TypeError('fetch failed: unexpected redirect'); },
  });
  await assert.rejects(() => throwing.decide('s', 'u'), /does not fall back to a paid API/);
  assert.ok(calls >= 1 && calls <= 2, `bounded attempts, got ${calls}`);
  assert.equal(throwing.usage.calls, 0);
  assert.equal(throwing.usage.local, true);
});

test('real loopback redirects (301/302/303/307/308) never reach the destination listener', () => {
  const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'test-support', 'redirect-loopback.mjs')], { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ok 301,302,303,307,308/);
});
