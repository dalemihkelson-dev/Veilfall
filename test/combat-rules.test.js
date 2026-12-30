// Combat, rocket, crisis-war and pathing regressions. Bots only, no network, no model calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, resolveTurn, relKey, cityAt, unitsAt } from '../src/engine.js';
import { idx, inBounds, passable } from '../src/map.js';
import { PRESETS, BotPlayer } from '../src/players.js';
import { snapshot } from '../src/match.js';

const seats = () => ['A', 'B', 'C', 'D'].map((letter, i) => ({
  key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999999',
}));

function game() {
  const s = createGame({ seed: 3, veilTurns: 0, maxTurns: 40, era1Turn: 1, players: seats() });
  s.civs.forEach((c) => { c.origin = 'humans'; c.named = true; c.doctrines = { 1: 'growth', 2: 'conquest' }; });
  s.turn = 2;
  return s;
}

function spawn(s, owner, type, x, y) {
  const u = { id: `t${s.nextId++}`, owner, type, x, y, hp: 10, target: null, fortified: false, moved: false };
  s.units.push(u);
  return u;
}

function orders(s, extra = {}) {
  return s.civs.map((c) => ({
    thoughts: '', notes: '', civ_name: '', motto: '', policy: '', doctrine: '',
    crisis_choice: extra[c.idx]?.crisis_choice || '', crisis_target: extra[c.idx]?.crisis_target || '',
    city_orders: [], unit_orders: extra[c.idx]?.unit_orders || [], research: false,
    diplomacy: extra[c.idx]?.diplomacy || [], messages: [], gifts: [], sabotage: '',
  }));
}

function corridor(s, x, y) {
  for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 4; ox++) {
    const nx = x + ox, ny = y + oy;
    if (!inBounds(nx, ny)) continue;
    s.map.terrain[idx(nx, ny)] = (oy === 0 && ox >= 0 && ox <= 2) ? '.' : '^';
    s.owner[idx(nx, ny)] = -1;
  }
}

function plainsNearCapital(s) {
  const [cx, cy] = s.map.capitals[0];
  for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 6; x++) {
    if (inBounds(x, y) && inBounds(x + 2, y) && passable(s.map.terrain[idx(x, y)])) return [x, y];
  }
  return [cx, cy];
}

test('blocked war march engages the blocker instead of cancelling with no route', () => {
  const s = game();
  const [x, y] = plainsNearCapital(s);
  corridor(s, x, y);
  s.units = s.units.filter((u) => u.owner > 1);
  const att = spawn(s, 0, 'swordsman', x, y);
  spawn(s, 1, 'warrior', x + 1, y);
  s.rel[relKey(0, 1)] = 'war';
  s.wars.push({ a: 0, b: 1, start: s.turn, end: null, lossA: 0, lossB: 0, takenByA: 0, takenByB: 0, betrayal: false });
  resolveTurn(s, orders(s, { 0: { unit_orders: [{ unit_id: att.id, action: 'move', x: x + 2, y }] } }));
  assert.equal(s.events.some((e) => /no route/.test(e.text)), false, 'order must not cancel');
  assert.ok(s.events.some((e) => e.type === 'battle'), 'blocker is engaged');
});

test('unreachable goal does not divert a unit into an unrelated war', () => {
  const s = game();
  const [x, y] = plainsNearCapital(s);
  for (let oy = -2; oy <= 2; oy++) for (let ox = -3; ox <= 5; ox++) {
    const nx = x + ox, ny = y + oy;
    if (!inBounds(nx, ny)) continue;
    s.map.terrain[idx(nx, ny)] = (oy === 0 && ox >= -1 && ox <= 2) ? '.' : '^';
    s.owner[idx(nx, ny)] = -1;
  }
  s.map.terrain[idx(x + 3, y)] = '^';
  s.units = [];
  const att = spawn(s, 0, 'swordsman', x, y);
  spawn(s, 1, 'warrior', x - 1, y);
  spawn(s, 2, 'warrior', x + 2, y);
  s.rel[relKey(0, 1)] = 'war';
  s.rel[relKey(0, 2)] = 'war';
  resolveTurn(s, orders(s, { 0: { unit_orders: [{ unit_id: att.id, action: 'move', x: x + 3, y }] } }));
  const moved = s.units.find((u) => u.id === att.id);
  assert.ok(moved, 'attacker survives');
  assert.ok(moved.x >= x, 'unit stays on course toward the ordered goal');
  assert.equal(s.events.some((e) => e.type === 'battle' && e.civs?.includes(1)), false, 'does not turn back to fight the unrelated enemy');
});

test('peace borders still block movement', () => {
  const s = game();
  const [x, y] = plainsNearCapital(s);
  corridor(s, x, y);
  s.owner[idx(x + 1, y)] = 1;
  s.owner[idx(x + 2, y)] = 1;
  s.units = [];
  const att = spawn(s, 0, 'warrior', x, y);
  resolveTurn(s, orders(s, { 0: { unit_orders: [{ unit_id: att.id, action: 'move', x: x + 2, y }] } }));
  const moved = s.units.find((u) => u.id === att.id);
  assert.ok(moved);
  assert.equal(moved.x, x);
  assert.equal(moved.y, y);
});

test('third-party unit on an enemy capital does not shield the city', () => {
  const s = game();
  const cap = s.cities.find((c) => c.owner === 1 && c.isCapital);
  s.units = s.units.filter((u) => !(u.x === cap.x && u.y === cap.y));
  const guest = spawn(s, 2, 'warrior', cap.x, cap.y);
  let ax = cap.x - 1, ay = cap.y;
  if (!inBounds(ax, ay) || !passable(s.map.terrain[idx(ax, ay)])) { ax = cap.x + 1; ay = cap.y; }
  s.map.terrain[idx(ax, ay)] = '.';
  const att = spawn(s, 0, 'catapult', ax, ay);
  s.rel[relKey(0, 1)] = 'war';
  s.rel[relKey(0, 2)] = 'peace';
  s.wars.push({ a: 0, b: 1, start: s.turn, end: null, lossA: 0, lossB: 0, takenByA: 0, takenByB: 0, betrayal: false });
  const hp = cap.hp;
  resolveTurn(s, orders(s, { 0: { unit_orders: [{ unit_id: att.id, action: 'move', x: cap.x, y: cap.y }] } }));
  const city = cityAt(s, cap.x, cap.y);
  assert.ok(s.events.some((e) => e.type === 'siege' || e.type === 'battle' || e.type === 'capture'), 'city or garrison is attacked');
  assert.ok(!city || city.hp < hp || city.owner === 0 || s.events.some((e) => e.type === 'siege' || e.type === 'capture'));
  assert.ok(s.units.some((u) => u.id === guest.id), 'peace-time guest is not targeted');
});

test('rocket destroys only units of realms at war with the launcher', () => {
  const s = game();
  const [x, y] = plainsNearCapital(s);
  s.map.terrain[idx(x, y)] = '.';
  s.units = [];
  const rocket = spawn(s, 0, 'rocket', s.map.capitals[0][0], s.map.capitals[0][1]);
  const foe = spawn(s, 1, 'knight', x, y);
  const friend = spawn(s, 2, 'knight', x, y);
  s.rel[relKey(0, 1)] = 'war';
  s.rel[relKey(0, 2)] = 'peace';
  s.civs[0].tech = 8;
  resolveTurn(s, orders(s, { 0: { unit_orders: [{ unit_id: rocket.id, action: 'move', x, y }] } }));
  assert.equal(s.units.some((u) => u.id === foe.id), false, 'hostile unit is destroyed');
  assert.equal(s.units.some((u) => u.id === friend.id), true, 'peace-time unit survives');
  assert.ok(s.events.some((e) => e.type === 'doom'));
});

test('Hour of Choosing war is logged, including betrayal', () => {
  const s = game();
  s.cfg.doctrineGrace = 0;
  s.crisisSchedule = [{ key: 'pact', at: s.turn }];
  s.rel[relKey(0, 1)] = 'alliance';
  const extra = {
    0: { crisis_choice: 'war', crisis_target: 'bot1' },
    1: { crisis_choice: 'neutral', crisis_target: '' },
    2: { crisis_choice: 'neutral', crisis_target: '' },
    3: { crisis_choice: 'neutral', crisis_target: '' },
  };
  resolveTurn(s, orders(s, extra));
  const war = s.wars.find((w) => (w.a === 0 && w.b === 1) || (w.a === 1 && w.b === 0));
  assert.ok(war, 'crisis war is appended to s.wars');
  assert.equal(war.betrayal, true);
  assert.equal(s.rel[relKey(0, 1)], 'war');
});

test('bots only choose valid options for the active crisis', () => {
  const s = game();
  s.crisisSchedule = [{ key: 'wrath', at: s.turn }, { key: 'pact', at: s.turn + 20 }];
  const bot = new BotPlayer(PRESETS.bot, 9);
  const wrath = bot.decide('', '', s, 0);
  assert.ok(['tornadoes', 'quake', 'meteors', 'none'].includes(wrath.crisis_choice), wrath.crisis_choice);
  s.crisisAnswers.wrath = { resolved: true, 0: { choice: 'none' } };
  s.crisisSchedule = [{ key: 'pact', at: s.turn }];
  const pact = bot.decide('', '', s, 0);
  assert.ok(['alliance', 'war', 'neutral'].includes(pact.crisis_choice), pact.crisis_choice);
  s.crisisAnswers.pact = { resolved: true, 0: { choice: 'neutral' } };
  const quiet = bot.decide('', '', s, 0);
  assert.equal(quiet.crisis_choice, '');
});

test('champion escorts the army and late bots can order a rocket strike', () => {
  const s = game();
  s.civs[0].tech = 8;
  s.rel[relKey(0, 1)] = 'war';
  const bot = new BotPlayer(PRESETS.bot, 4);
  bot.warTarget = 1;
  const hero = s.units.find((u) => u.owner === 0 && u.type === 'hero');
  const army = s.units.find((u) => u.owner === 0 && u.type === 'warrior');
  army.x = hero.x + 2; army.y = hero.y;
  const rocket = spawn(s, 0, 'rocket', hero.x, hero.y);
  const o = bot.decide('', '', s, 0);
  const heroOrder = o.unit_orders.find((u) => u.unit_id === hero.id);
  assert.ok(heroOrder && heroOrder.action === 'move', 'champion is ordered to the field');
  assert.notEqual(`${heroOrder.x},${heroOrder.y}`, `${hero.x},${hero.y}`);
  const strike = o.unit_orders.find((u) => u.unit_id === rocket.id);
  assert.ok(strike && strike.action === 'move');
});

test('replay snapshots carry running war totals', () => {
  const s = game();
  s.wars.push({ a: 0, b: 1, start: 2, end: null, lossA: 3, lossB: 1, takenByA: 1, takenByB: 0, betrayal: false });
  const snap = snapshot(s, {}, {});
  assert.equal(snap.wars[0].lossA, 3);
  assert.equal(snap.wars[0].takenByA, 1);
});
