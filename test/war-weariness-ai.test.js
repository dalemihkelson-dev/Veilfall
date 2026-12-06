// War weariness is visible to rulers, and scripted bots react, only while cfg.warWeariness is on.
// Bots only. No network, no model calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, resolveTurn, relKey, wearinessPenaltyPct } from '../src/engine.js';
import { systemPrompt, buildView } from '../src/prompt.js';
import { PRESETS, BotPlayer } from '../src/players.js';

const seats = () => ['A', 'B', 'C', 'D'].map((letter, i) => ({
  key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999999',
}));

function game(cfg = {}) {
  return createGame({ seed: 4, veilTurns: 25, maxTurns: 80, era1Turn: 8, players: seats(), ...cfg });
}

// A late, quiet turn: the Veil is down, no doctrine or crisis is on offer, gold is too low to spy.
function stage(cfg = {}) {
  const s = game(cfg);
  s.turn = 35;
  for (const c of s.civs) {
    c.named = true;
    c.origin = 'humans';
    c.doctrines = { 1: 'growth', 2: 'diplomacy' };
    c.gold = 20;
    c.tech = 0;
  }
  return s;
}

function bot(roll, aggression = 0.5) {
  const b = new BotPlayer(PRESETS.bot, 1);
  b.aggression = aggression;
  b.rng = () => roll;
  b.greeted = true;
  b.warTarget = null;
  return b;
}

function knights(s, owner, n) {
  const city = s.cities.find((c) => c.owner === owner);
  for (let i = 0; i < n; i++) {
    s.units.push({ id: `k${owner}-${i}`, owner, type: 'knight', x: city.x, y: city.y, hp: 10, target: null, fortified: false, moved: false });
  }
}

const diplomacy = (order) => order.diplomacy.map((d) => `${d.action}:${d.target}`);

test('prompts say nothing about weariness unless the rule is on', () => {
  const off = game();
  const zero = game({ warWeariness: 0 });
  off.civs[0].weary = 17.5;
  zero.civs[0].weary = 17.5;
  for (let i = 0; i < 4; i++) {
    assert.equal(systemPrompt(off, i), systemPrompt(zero, i));
    assert.equal(buildView(off, i), buildView(zero, i));
    assert.doesNotMatch(systemPrompt(off, i), /weariness/i);
    assert.doesNotMatch(buildView(off, i), /weariness/i);
  }
});

test('when the rule is on, the rules text is static and the report shows own weariness', () => {
  const s = game({ warWeariness: 2 });
  s.civs[0].weary = 14;
  s.civs[1].weary = 17.5;
  const rules = systemPrompt(s, 0);
  assert.match(rules, /WAR WEARINESS \(this match\)/);
  assert.match(rules, /falls by 10%/);
  assert.match(rules, /by 0\.5 for each city you hold that you did not found/);
  assert.match(rules, /cut by 2% per point of weariness, at most 40%/);
  assert.match(rules, /Food is not cut/);
  assert.match(rules, /After the Veil falls, every living ruler's weariness is public/);
  assert.doesNotMatch(rules, /17\.5/, 'the live number stays out of the cached rules prompt');
  assert.equal(wearinessPenaltyPct(s, s.civs[0]), 28);

  const before = buildView(s, 0);
  assert.match(before, /Weariness 14: production and gold -28% \(food unchanged\)\./);
  assert.match(before, /somewhere beyond the Veil/);
  assert.doesNotMatch(before, /17\.5/, 'a rival\'s weariness stays hidden while the Veil stands');

  s.turn = s.cfg.veilTurns + 1;
  const after = buildView(s, 0);
  assert.match(after, /Weariness 14: production and gold -28% \(food unchanged\)\./);
  assert.match(after, /Weariness 17\.5: production and gold -35%\./);
});

test('a paid scout reports weariness only while the rule is on', () => {
  const on = game({ warWeariness: 2 });
  const off = game();
  on.civs[1].weary = 14;
  off.civs[1].weary = 14;
  resolveTurn(on, [{ sabotage: 'scout:bot1' }]);
  resolveTurn(off, [{ sabotage: 'scout:bot1' }]);
  const onText = on.events.find((e) => e.type === 'intel').text;
  const offText = off.events.find((e) => e.type === 'intel').text;
  assert.equal(onText, `${offText} Weariness 14: production and gold -28%.`);
  assert.doesNotMatch(offText, /weariness/i);
});

test('bots ignore a weary field unless the rule is on, and then they hold fire', () => {
  const off = stage();
  const zero = stage({ warWeariness: 0 });
  const on = stage({ warWeariness: 2 });
  for (const s of [off, zero, on]) {
    s.civs[0].weary = 30;
    knights(s, 0, 10);
  }
  const a = bot(0).decide(null, null, off, 0);
  const b = bot(0).decide(null, null, zero, 0);
  const c = bot(0).decide(null, null, on, 0);
  assert.deepEqual(a, b);
  assert.ok(diplomacy(a).includes('declare_war:bot1') || diplomacy(a).some((d) => d.startsWith('declare_war:')));
  assert.equal(diplomacy(c).some((d) => d.startsWith('declare_war:')), false);
  assert.match(c.notes, /weariness 30 \(-40%\)/);
  assert.doesNotMatch(a.notes, /weariness/);
});

test('a tired realm seeks peace even when it is winning, and accepts an offer it would otherwise refuse', () => {
  const on = stage({ warWeariness: 2 });
  const off = stage();
  for (const s of [on, off]) {
    s.rel[relKey(0, 1)] = 'war';
    s.civs[0].weary = 30;
    knights(s, 0, 10);
    s.proposals.push({ from: 1, to: 0, type: 'peace', turn: 30 });
  }
  const tired = bot(0.4).decide(null, null, on, 0);
  const fresh = bot(0.4).decide(null, null, off, 0);
  assert.ok(diplomacy(tired).includes('propose_peace:bot1'));
  assert.match(tired.thoughts, /Weariness is cutting our production and gold by 40%/);
  assert.equal(diplomacy(fresh).includes('propose_peace:bot1'), false);
});

test('a tired realm at war on two fronts proposes peace to both', () => {
  const s = stage({ warWeariness: 2 });
  s.rel[relKey(0, 1)] = 'war';
  s.rel[relKey(0, 2)] = 'war';
  s.civs[0].weary = 30;
  knights(s, 0, 12);
  const order = bot(0.4).decide(null, null, s, 0);
  assert.ok(diplomacy(order).includes('propose_peace:bot1'));
  assert.ok(diplomacy(order).includes('propose_peace:bot2'));
});

test('a weary rival is attacked on a margin that would not start a war if they were fresh', () => {
  function setup(cfg, targetWeary) {
    const s = stage(cfg);
    s.civs[0].weary = 0;
    s.civs[1].weary = targetWeary;
    knights(s, 0, 15);
    knights(s, 1, 12);
    knights(s, 2, 20);
    knights(s, 3, 20);
    return bot(0).decide(null, null, s, 0);
  }
  const soft = setup({ warWeariness: 2 }, 30);
  const freshTarget = setup({ warWeariness: 2 }, 0);
  const ruleOff = setup({}, 30);
  assert.ok(diplomacy(soft).includes('declare_war:bot1'));
  assert.equal(diplomacy(freshTarget).includes('declare_war:bot1'), false);
  assert.equal(diplomacy(ruleOff).some((d) => d.startsWith('declare_war:')), false);
});
