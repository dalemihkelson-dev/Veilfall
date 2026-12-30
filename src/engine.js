// Core rules of "Veilfall": four AI-led civilizations grow behind the Veil,
// then the Veil falls and anything goes.
import { mulberry32, shuffle } from './rng.js';
import { N, C, YIELD, passable, idx, inBounds, dist, sectorOf, generateMap } from './map.js';

export const UNITS = {
  warrior:   { cost: 15, str: 2, mv: 1, tech: 0 },
  archer:    { cost: 22, str: 3, mv: 1, tech: 1, defBonus: 1.3 },
  horseman:  { cost: 30, str: 4, mv: 2, tech: 1 },
  swordsman: { cost: 32, str: 5, mv: 1, tech: 2 },
  catapult:  { cost: 40, str: 3, mv: 1, tech: 2, cityMult: 3 },
  knight:    { cost: 50, str: 8, mv: 2, tech: 3 },
  settler:   { cost: 35, str: 0, mv: 1, tech: 0, popCost: 1 },
  rocket:    { cost: 200, str: 0, mv: 0, tech: 8 },
  hero:      { cost: 0, str: 6, mv: 2, tech: 0, unique: true },
};
export const BUILDINGS = {
  granary:  { cost: 30, text: '+2 food' },
  workshop: { cost: 35, text: '+2 production' },
  market:   { cost: 35, text: '+3 gold' },
  walls:    { cost: 40, text: 'doubles defence of units in the city and makes the city itself much tougher' },
};
export const DOCTRINES = {
  1: {
    growth:    'Growth: +1 food in every city and cities grow 20% faster.',
    strength:  'Strength: all your units are 20% stronger.',
    knowledge: 'Knowledge: +1 tech level now and research costs 25% less.',
  },
  2: {
    diplomacy:  'Diplomacy: +2 gold per turn for every civilization you are at peace or allied with.',
    subterfuge: 'Subterfuge: sabotage costs 15 gold instead of 40, succeeds 85% of the time instead of 55%, and is never traced back to you.',
    conquest:   'Conquest: +25% attack strength and military units cost 20% less production.',
  },
};
// Peoples (chosen at the very start, like picking a species and biome).
export const ORIGINS = {
  humans:  'Humans of the plains: cities grow 15% faster and settlers cost 25 instead of 35.',
  orcs:    'Orcs of the wastes: units regenerate twice as fast and military units cost 10% less.',
  elves:   'Elves of the forest: forest tiles give +1 food and your units defend 40% better in forest.',
  dwarves: 'Dwarves of the hills: hill tiles give +1 production, walls cost 20, and your cities are 25% tougher.',
};

// Narrator crises: the world pauses (in spirit) and every leader must choose.
export const CRISES = {
  wrath: {
    title: 'THE WRATH OF THE HEAVENS',
    text: 'The world is unstable. You may secretly call down a calamity on ONE rival (or decline). Everyone will learn who was struck, and by whom.',
    options: {
      tornadoes: 'Tornadoes: unpredictable and light. Each of their cities has a 40% chance to lose 1 population.',
      quake: 'Earthquake: unpredictable but heavy. One random city of theirs loses 3 population and one building.',
      meteors: 'Meteors: precise. Their largest city loses 2 population and every unit there takes 6 damage, but the meteors leave them 60 gold of rare ore.',
      none: 'Decline: hold your hand this time.',
    },
    needsTarget: true,
  },
  pact: {
    title: 'THE HOUR OF CHOOSING',
    text: 'The world is in chaos. Choose one path. An alliance only happens if the other leader also chooses an alliance with YOU.',
    options: {
      alliance: 'Alliance: name one rival. If they name you too, you become allies and each receive 40 gold. If not, you get nothing.',
      war: 'War: name one rival. You declare war on them at once and two of your best units appear in your capital.',
      neutral: 'Neutral: stay out of it and receive 50 gold.',
    },
    needsTarget: true,
  },
};

export const MAX_TECH = 8;
export const POLICIES = {
  balanced: { title: 'Balanced rule', desc: 'no bonus, no penalty' },
  high_tax: { title: 'Heavy taxes', desc: '+60% gold, -1 food per city, and riots now and then shrink a big city' },
  low_tax: { title: 'Light taxes', desc: 'half the gold, +1 food per city (faster growth)' },
  war_economy: { title: 'War economy', desc: '+2 production in cities building units, 40% less gold' },
};
export const crisisOpen = (s, civ) => s.crisisSchedule.find((c) => s.turn >= c.at && s.turn < c.at + Math.max(1, s.cfg.doctrineGrace) && !(s.crisisAnswers[c.key] || {})[civ.idx]);
export const researchCost = (civ) => Math.round((30 + 30 * civ.tech) * (civ.doctrines[1] === 'knowledge' ? 0.75 : 1));
const MAX_POP = 12;
const CITY_MAX_HP = 20;

const CITY_NAMES = [
  ['Aurel', 'Brightfall', 'Cindermoor', 'Dawnhold', 'Emberlyn', 'Fyrecrest', 'Goldmere', 'Hollowsun'],
  ['Ivenreach', 'Jadeport', 'Kestrel', 'Lumen', 'Mirewood', 'Nightvale', 'Oakhaven', 'Pyrewatch'],
  ['Quillstone', 'Ravenmark', 'Saltgrave', 'Thornwick', 'Umberfell', 'Vantor', 'Wyrmrest', 'Yarrowby'],
  ['Zephyr', 'Ashgrove', 'Blueharbor', 'Coldspire', 'Driftmoor', 'Eastwatch', 'Frostgate', 'Glimmerton'],
];

export const relKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

export function createGame({ seed = 1, veilTurns = 25, maxTurns = 80, era1Turn = 8, talkDuringVeil = false, realtime = false, yearsPerTick = 1, warWeariness = 0, players }) {
  const rng = mulberry32(seed);
  const map = generateMap(rng);
  const state = {
    seed, cfg: {
      veilTurns, maxTurns, era1Turn, talkDuringVeil, realtime, yearsPerTick,
      // timings scale with the clock: in real-time mode one tick is a short span of years
      proposalTicks: realtime ? 12 : 3, sabotageCooldown: realtime ? 10 : 3, doctrineGrace: realtime ? 12 : 0,
      disasterChance: realtime ? 0.012 : 0.04, revoltChance: realtime ? 0.02 : 0.06,
      rocketCooldown: realtime ? 25 : 8,
      // experimental, off by default (0): see warWearinessTick
      ...(warWeariness > 0 ? { warWeariness } : {}),
    },
    wars: [],
    turn: 0, map, rng, nextId: 1,
    civs: players.map((p, i) => ({
      idx: i, key: p.key, label: p.label, model: p.model, color: p.color, letter: p.letter,
      name: p.label, gold: 25, tech: 0, doctrines: {}, alive: true, notes: '',
      sabotageCooldown: 0, eliminatedTurn: null, knownCities: {}, cityNameIdx: 0,
      motto: '', policy: 'balanced', kills: 0, losses: 0, rocketReady: 0,
    })),
    cities: [], units: [], rel: {}, proposals: [], events: [], messages: [],
    owner: new Array(N * N).fill(-1), cityOf: new Array(N * N).fill(-1),
    winner: null, winReason: null,
    crisisSchedule: [
      { key: 'wrath', at: veilTurns + 1 + Math.max(2, Math.round((maxTurns - veilTurns) * 0.25)) },
      { key: 'pact', at: veilTurns + 1 + Math.max(4, Math.round((maxTurns - veilTurns) * 0.55)) },
    ],
    crisisAnswers: {},
  };
  for (let a = 0; a < players.length; a++) for (let b = a + 1; b < players.length; b++) state.rel[relKey(a, b)] = 'peace';
  state.civs.forEach((civ, i) => {
    const [x, y] = map.capitals[i];
    const city = foundCity(state, civ, x, y, null, true);
    city.pop = 2;
    addUnit(state, civ.idx, 'warrior', x, y);
    addUnit(state, civ.idx, 'settler', x, y);
    addUnit(state, civ.idx, 'hero', x, y);
  });
  recomputeTerritory(state);
  return state;
}

export const veilOpen = (s) => s.turn > s.cfg.veilTurns;
export const relation = (s, a, b) => (a === b ? 'self' : s.rel[relKey(a, b)]);
// Which doctrine choice (1 or 2) is open for this civ right now, or 0.
export function doctrineOffer(s, civ) {
  if (civ && !civ.doctrines[1] && s.turn >= s.cfg.era1Turn) return 1;
  if (civ && !civ.doctrines[2] && s.turn > s.cfg.veilTurns) return 2;
  if (!civ) { if (s.turn === s.cfg.era1Turn) return 1; if (s.turn === s.cfg.veilTurns + 1) return 2; }
  return 0;
}

function newId(s, p) { return `${p}${s.nextId++}`; }

function addUnit(s, owner, type, x, y) {
  const u = { id: newId(s, 'u'), owner, type, x, y, hp: 10, target: null, fortified: false, moved: false };
  s.units.push(u);
  return u;
}

function foundCity(s, civ, x, y, name, capital = false) {
  const list = CITY_NAMES[civ.idx % 4];
  const fallback = list[civ.cityNameIdx % list.length] + (civ.cityNameIdx >= list.length ? ` ${Math.floor(civ.cityNameIdx / list.length) + 1}` : '');
  civ.cityNameIdx++;
  const city = {
    id: newId(s, 'c'), owner: civ.idx, originalOwner: civ.idx, name: (name || '').trim().slice(0, 24) || fallback,
    x, y, pop: 1, food: 0, prod: 0, build: capital ? 'warrior' : '', buildings: [], hp: CITY_MAX_HP,
    isCapital: capital, founded: s.turn,
  };
  s.cities.push(city);
  return city;
}

export const cityAt = (s, x, y) => s.cities.find((c) => c.x === x && c.y === y);
export const unitsAt = (s, x, y) => s.units.filter((u) => u.x === x && u.y === y);
export const civCities = (s, i) => s.cities.filter((c) => c.owner === i);
export const civUnits = (s, i) => s.units.filter((u) => u.owner === i);

function event(s, type, text, civs, extra = {}) {
  const e = { turn: s.turn, type, text, civs, public: extra.public ?? true, ...extra };
  s.events.push(e);
  return e;
}

export function recomputeTerritory(s) {
  s.owner.fill(-1); s.cityOf.fill(-1);
  const best = new Array(N * N).fill(99);
  const sorted = [...s.cities].sort((a, b) => a.founded - b.founded);
  for (const c of sorted) {
    for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
      const x = c.x + ox, y = c.y + oy;
      if (!inBounds(x, y)) continue;
      if (!veilOpen(s) && sectorOf(x, y) === -1) continue;
      const d = dist(x, y, c.x, c.y), i = idx(x, y);
      if (d < best[i]) { best[i] = d; s.owner[i] = c.owner; s.cityOf[i] = s.cities.indexOf(c); }
    }
  }
}

function techMult(civ) { return 1 + 0.12 * civ.tech; }

function unitStrength(s, u, role, x, y) {
  const civ = s.civs[u.owner];
  const def = UNITS[u.type];
  let str = def.str * techMult(civ) * (0.4 + 0.6 * u.hp / 10);
  if (civ.doctrines[1] === 'strength') str *= 1.2;
  if (u.type !== 'hero' && s.units.some((h) => h.type === 'hero' && h.owner === u.owner && h.x === u.x && h.y === u.y)) str *= 1.25;
  if (role === 'def' && civ.origin === 'elves' && s.map.terrain[idx(x, y)] === 'f') str *= 1.4 / 1.15;
  if (role === 'att' && civ.doctrines[2] === 'conquest') str *= 1.25;
  if (role === 'def') {
    const t = s.map.terrain[idx(x, y)];
    if (t === 'h') str *= 1.3; else if (t === 'f') str *= 1.15;
    if (u.fortified) str *= 1.25;
    if (def.defBonus) str *= def.defBonus;
    const city = cityAt(s, x, y);
    if (city) str *= (city.buildings.includes('walls') ? 2 : 1.5) * (civ.origin === 'dwarves' ? 1.25 : 1);
  }
  return Math.max(0.1, str);
}

function cityDefence(s, city) {
  const civ = s.civs[city.owner];
  return (3 + city.pop * 0.6 + (city.buildings.includes('walls') ? 6 : 0)) * techMult(civ) * (civ.origin === 'dwarves' ? 1.25 : 1) * (0.5 + 0.5 * city.hp / CITY_MAX_HP);
}

const atWar = (s, a, b) => relation(s, a, b) === 'war';

// A tile is a war target when any unit on it, or the city itself, belongs to a realm we are at war with.
function warHostileAt(s, civIdx, x, y) {
  if (unitsAt(s, x, y).some((u) => u.owner !== civIdx && atWar(s, civIdx, u.owner))) return true;
  const city = cityAt(s, x, y);
  return !!(city && city.owner !== civIdx && atWar(s, civIdx, city.owner));
}

function canEnter(s, civIdx, x, y, { forAttack = false } = {}) {
  if (!inBounds(x, y)) return false;
  const i = idx(x, y);
  if (!passable(s.map.terrain[i])) return false;
  if (!veilOpen(s) && sectorOf(x, y) === -1) return false;
  const tileOwner = s.owner[i];
  if (tileOwner !== -1 && tileOwner !== civIdx) {
    const r = relation(s, civIdx, tileOwner);
    if (r === 'peace') return false;
  }
  if (warHostileAt(s, civIdx, x, y)) return forAttack;
  const occupants = unitsAt(s, x, y).filter((u) => u.owner !== civIdx);
  const city = cityAt(s, x, y);
  // Peace or allied units, and cities of realms we are not at war with, still block movement.
  if (occupants.length > 0 || (city && city.owner !== civIdx)) return false;
  return true;
}

function reconstructPath(prev, start, goal) {
  const path = [];
  for (let c = goal; c !== start; c = prev.get(c)) path.push([c % N, Math.floor(c / N)]);
  return path.reverse();
}

// BFS path from unit to target. War-hostile tiles may be entered (and then attacked);
// peace borders, the Veil, and impassable terrain still block. If the exact goal is
// unreachable, a unit at war advances toward it and engages the nearest blocking enemy.
function findPath(s, u, tx, ty) {
  const start = idx(u.x, u.y), goal = idx(tx, ty);
  if (start === goal) return [];
  const prev = new Map([[start, -1]]);
  const q = [start];
  while (q.length) {
    const cur = q.shift();
    if (cur === goal) break;
    const cx = cur % N, cy = Math.floor(cur / N);
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const nx = cx + ox, ny = cy + oy, ni = idx(nx, ny);
      if (!inBounds(nx, ny) || prev.has(ni)) continue;
      const attackStep = ni === goal || warHostileAt(s, u.owner, nx, ny);
      if (!canEnter(s, u.owner, nx, ny, { forAttack: attackStep })) continue;
      prev.set(ni, cur);
      q.push(ni);
    }
  }
  if (prev.has(goal)) return reconstructPath(prev, start, goal);

  const atWarNow = s.civs.some((c) => c.idx !== u.owner && c.alive && atWar(s, u.owner, c.idx));
  if (!warHostileAt(s, u.owner, tx, ty) && !atWarNow) return null;

  // Unreachable goals: keep closing on the ordered tile. A hostile tile is preferred
  // only when it is at least as close to that goal as the unit already is, so an
  // unrelated war on the far side of the map cannot pull the unit off course.
  const here = dist(u.x, u.y, tx, ty);
  let best = null, bestScore = Infinity;
  for (const ni of prev.keys()) {
    if (ni === start) continue;
    const x = ni % N, y = Math.floor(ni / N);
    const d = dist(x, y, tx, ty);
    const approach = d < here ? 0 : 1;
    const engage = warHostileAt(s, u.owner, x, y) && d <= here ? 0 : 1;
    const score = approach * 10000 + d * 10 + engage;
    if (score < bestScore) { bestScore = score; best = ni; }
  }
  if (best === null) return null;
  return reconstructPath(prev, start, best);
}

function hostileAt(s, civIdx, x, y) {
  if (warHostileAt(s, civIdx, x, y)) return true;
  const occ = unitsAt(s, x, y).filter((u) => u.owner !== civIdx);
  const city = cityAt(s, x, y);
  return occ.length > 0 || (city && city.owner !== civIdx);
}

function logWar(s, a, b, betrayal) {
  if (s.wars.some((w) => w.end === null && ((w.a === a && w.b === b) || (w.b === a && w.a === b)))) return;
  s.wars.push({ a, b, start: s.turn, end: null, lossA: 0, lossB: 0, takenByA: 0, takenByB: 0, betrayal: !!betrayal });
}

function tally(s, victim, killer, n = 1) {
  if (killer === undefined || killer === null || killer === victim) return;
  s.civs[victim].losses += n; s.civs[killer].kills += n;
  const w = s.wars.find((w) => w.end === null && ((w.a === victim && w.b === killer) || (w.b === victim && w.a === killer)));
  if (w) { if (w.a === victim) w.lossA += n; else w.lossB += n; }
}
function killUnit(s, u, killer) {
  s.units = s.units.filter((x) => x !== u);
  tally(s, u.owner, killer);
  if (u.type === 'hero') heroFalls(s, u, killer);
}
function heroFalls(s, u, killer) {
  const civ = s.civs[u.owner];
  if (!civ.alive) return;
  const lost = Math.floor(civ.gold * 0.3);
  civ.gold -= lost;
  for (const c of civCities(s, civ.idx)) c.pop = Math.max(1, c.pop - 1);
  const slayer = killer !== undefined && killer !== null ? s.civs[killer] : null;
  event(s, 'hero', `${civ.name}'s CHAMPION${u.name ? ` ${u.name}` : ''} has fallen${slayer ? ` at the hands of ${slayer.name}` : ''}! The realm mourns: every city loses 1 population and ${lost} gold is spent on the funeral.`, [civ.idx], { big: true, x: u.x, y: u.y });
}
function removeUnits(s, pred, killer) {
  const dead = s.units.filter(pred);
  s.units = s.units.filter((u) => !pred(u));
  for (const u of dead) { tally(s, u.owner, killer); if (u.type === 'hero') heroFalls(s, u, killer); }
}

function resolveAttack(s, att, x, y) {
  const rng = s.rng;
  const aCiv = s.civs[att.owner];
  const defenders = unitsAt(s, x, y).filter((u) => u.owner !== att.owner && atWar(s, att.owner, u.owner));
  const city = cityAt(s, x, y);
  const roll = () => 0.6 + 0.8 * rng();
  if (defenders.length) {
    const def = defenders.reduce((b, u) => (unitStrength(s, u, 'def', x, y) > unitStrength(s, b, 'def', x, y) ? u : b));
    const A = unitStrength(s, att, 'att', att.x, att.y), D = unitStrength(s, def, 'def', x, y);
    const dmgD = Math.round(12 * (A / (A + D)) * roll());
    const dmgA = Math.round(12 * (D / (A + D)) * roll());
    def.hp -= dmgD; att.hp -= dmgA;
    const dCiv = s.civs[def.owner];
    let outcome;
    if (def.hp <= 0 && att.hp > 0) outcome = `${aCiv.name}'s ${att.type} destroyed ${dCiv.name}'s ${def.type}`;
    else if (att.hp <= 0 && def.hp > 0) outcome = `${dCiv.name}'s ${def.type} repelled and destroyed ${aCiv.name}'s ${att.type}`;
    else if (att.hp <= 0 && def.hp <= 0) outcome = `${aCiv.name}'s ${att.type} and ${dCiv.name}'s ${def.type} destroyed each other`;
    else outcome = `${aCiv.name}'s ${att.type} hit ${dCiv.name}'s ${def.type} (${att.hp} vs ${def.hp} hp left)`;
    event(s, 'battle', `Battle at (${x},${y})${city ? ` near ${city.name}` : ''}: ${outcome}.`, [att.owner, def.owner], { x, y });
    if (def.hp <= 0) killUnit(s, def, att.owner);
    if (att.hp <= 0) { killUnit(s, att, def.owner); return false; }
    if (!hostileAt(s, att.owner, x, y)) { att.x = x; att.y = y; }
    return true;
  }
  if (city && city.owner !== att.owner && atWar(s, att.owner, city.owner)) {
    const mult = UNITS[att.type].cityMult || 1;
    const A = unitStrength(s, att, 'att', att.x, att.y) * mult, D = cityDefence(s, city);
    const dmgC = Math.round(9 * (A / (A + D)) * roll());
    const dmgA = Math.round(7 * (D / (A + D)) * roll());
    city.hp -= dmgC; att.hp -= dmgA;
    const dCiv = s.civs[city.owner];
    if (att.hp <= 0) {
      killUnit(s, att);
      event(s, 'siege', `${dCiv.name}'s city ${city.name} destroyed an attacking ${aCiv.name} ${att.type} (city at ${Math.max(0, city.hp)}/${CITY_MAX_HP}).`, [att.owner, city.owner], { x, y });
      city.hp = Math.max(1, city.hp);
      return false;
    }
    if (city.hp <= 0 && UNITS[att.type].str > 0) {
      captureCity(s, city, att);
      return true;
    }
    city.hp = Math.max(1, city.hp);
    event(s, 'siege', `${aCiv.name} besieged ${dCiv.name}'s city ${city.name} (city now ${city.hp}/${CITY_MAX_HP}).`, [att.owner, city.owner], { x, y });
    return true;
  }
  return true;
}

function captureCity(s, city, att) {
  const oldOwner = city.owner;
  const aCiv = s.civs[att.owner], dCiv = s.civs[oldOwner];
  city.owner = att.owner; city.pop = Math.max(1, city.pop - 1); city.hp = 10;
  { const w = s.wars.find((w) => w.end === null && ((w.a === att.owner && w.b === oldOwner) || (w.b === att.owner && w.a === oldOwner))); if (w) { if (w.a === att.owner) w.takenByA++; else w.takenByB++; } }
  city.build = ''; city.prod = 0; city.food = 0;
  city.buildings = city.buildings.filter((b) => b !== 'walls');
  att.x = city.x; att.y = city.y;
  // Units of the old owner standing in the city are lost.
  removeUnits(s, (u) => u.x === city.x && u.y === city.y && u.owner === oldOwner);
  event(s, 'capture', `${aCiv.name} CAPTURED ${city.isCapital ? 'the capital ' : ''}${city.name} from ${dCiv.name}!`, [att.owner, oldOwner], { x: city.x, y: city.y, big: true });
  if (civCities(s, oldOwner).length === 0) {
    dCiv.alive = false; dCiv.eliminatedTurn = s.turn;
    s.units = s.units.filter((u) => u.owner !== oldOwner);
    event(s, 'eliminated', `${dCiv.name} (${dCiv.label}) has been ELIMINATED by ${aCiv.name}.`, [oldOwner, att.owner], { big: true });
  }
}

function moveUnit(s, u) {
  if (!u.target) return;
  let mv = UNITS[u.type].mv;
  while (mv > 0 && u.target) {
    const [tx, ty] = u.target;
    const path = findPath(s, u, tx, ty);
    if (path === null) {
      event(s, 'order', `${s.civs[u.owner].name}: ${u.type} ${u.id} at (${u.x},${u.y}) has no route to (${tx},${ty}); order cancelled.`, [u.owner], { public: false });
      u.target = null; return;
    }
    if (path.length === 0) { u.target = null; return; }
    const [nx, ny] = path[0];
    if (hostileAt(s, u.owner, nx, ny)) {
      if (UNITS[u.type].str === 0) { u.target = null; return; }
      u.moved = true; u.fortified = false;
      const alive = resolveAttack(s, u, nx, ny);
      if (alive && u.x === tx && u.y === ty) u.target = null;
      return;
    }
    u.x = nx; u.y = ny; u.moved = true; u.fortified = false; mv--;
    if (u.x === tx && u.y === ty) u.target = null;
  }
}

function cityYields(s, city) {
  const ci = s.cities.indexOf(city);
  const tiles = [];
  for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
    const x = city.x + ox, y = city.y + oy;
    if ((!ox && !oy) || !inBounds(x, y)) continue;
    const i = idx(x, y);
    if (s.cityOf[i] !== ci) continue;
    if (unitsAt(s, x, y).some((u) => relation(s, u.owner, city.owner) === 'war')) continue;
    let [f, p, g] = YIELD[s.map.terrain[i]];
    const oc = s.civs[city.owner].origin;
    if (oc === 'elves' && s.map.terrain[i] === 'f') f += 1;
    if (oc === 'dwarves' && s.map.terrain[i] === 'h') p += 1;
    tiles.push([f, p, g, f * 1.3 + p + g * 0.8]);
  }
  tiles.sort((a, b) => b[3] - a[3]);
  const worked = tiles.slice(0, city.pop);
  const [cf, cp, cg] = YIELD[s.map.terrain[idx(city.x, city.y)]];
  let food = cf + 1, prod = cp + 1, gold = cg + 1;
  for (const [f, p, g] of worked) { food += f; prod += p; gold += g; }
  const civ = s.civs[city.owner];
  if (city.buildings.includes('granary')) food += 2;
  if (city.buildings.includes('workshop')) prod += 2;
  if (city.buildings.includes('market')) gold += 3;
  if (civ.doctrines[1] === 'growth') food += 1;
  if (city.isCapital && city.originalOwner === city.owner) { prod += 1; gold += 2; }
  if (s.cfg.warWeariness && civ.weary) { const m = wearyMult(s, civ); prod = Math.round(prod * m); gold = Math.round(gold * m); }
  if (civ.policy === 'high_tax') { gold = Math.round(gold * 1.6); food -= 1; }
  else if (civ.policy === 'low_tax') { gold = Math.floor(gold * 0.5); food += 1; }
  else if (civ.policy === 'war_economy') { gold = Math.floor(gold * 0.6); if (UNITS[city.build]) prod += 2; }
  return { food, prod, gold, need: city.pop * 2 };
}
export { cityYields };

// Experimental war weariness (cfg.warWeariness = strength, 0 = off). Each turn a civ's weariness decays 10%
// and grows by its active wars plus half its conquered cities; production and gold drop by
// strength * 1% per point, at most 40%. Deterministic, uses no rng. Steady state = 10 x (wars + conquered/2).
export function warWearinessTick(s) {
  if (!s.cfg.warWeariness) return;
  for (const civ of s.civs) {
    if (!civ.alive) continue;
    const wars = s.civs.filter((o) => o.alive && o.idx !== civ.idx && relation(s, civ.idx, o.idx) === 'war').length;
    const conquered = civCities(s, civ.idx).filter((c) => c.originalOwner !== civ.idx).length;
    civ.weary = Math.round(((civ.weary || 0) * 0.9 + wars + conquered * 0.5) * 100) / 100;
  }
}
export function wearyMult(s, civ) { return 1 - Math.min(0.4, 0.01 * s.cfg.warWeariness * (civ.weary || 0)); }

export function growthThreshold(s, city) {
  const t = 6 + 3 * city.pop;
  const c = s.civs[city.owner];
  return Math.round(t * (c.doctrines[1] === 'growth' ? 0.8 : 1) * (c.origin === 'humans' ? 0.85 : 1));
}

export function buildCost(s, civ, item) {
  if (UNITS[item]) {
    const base = UNITS[item].cost;
    if (item === 'settler') return civ.origin === 'humans' ? 25 : base;
    return Math.round(base * (civ.doctrines[2] === 'conquest' ? 0.8 : 1) * (civ.origin === 'orcs' ? 0.9 : 1));
  }
  if (item === 'walls' && civ.origin === 'dwarves') return 20;
  {
  }
  return BUILDINGS[item]?.cost;
}

export function canBuild(s, civ, city, item) {
  if (item === 'rocket') {
    if (civ.tech < UNITS.rocket.tech || s.turn < (civ.rocketReady || 0)) return false;
    if (s.units.some((u) => u.owner === civ.idx && u.type === 'rocket')) return false;
    if (s.cities.some((c) => c !== city && c.owner === civ.idx && c.build === 'rocket')) return false;
    return true;
  }
  if (UNITS[item]) return !UNITS[item].unique && civ.tech >= UNITS[item].tech;
  if (BUILDINGS[item]) return !city.buildings.includes(item);
  return false;
}

export function score(s, civIdx) {
  const civ = s.civs[civIdx];
  if (!civ.alive) return 0;
  const cities = civCities(s, civIdx);
  const pop = cities.reduce((a, c) => a + c.pop, 0);
  const caps = cities.filter((c) => c.isCapital).length;
  const mil = civUnits(s, civIdx).filter((u) => UNITS[u.type].str > 0).reduce((a, u) => a + UNITS[u.type].str, 0);
  return Math.round(cities.length * 10 + pop * 3 + civ.tech * 6 + caps * 15 + mil * 0.5 + civ.gold / 10);
}

export function computeVisibility(s, civIdx) {
  const vis = new Set();
  const allies = s.civs.filter((c) => c.idx === civIdx || relation(s, civIdx, c.idx) === 'alliance').map((c) => c.idx);
  const mark = (cx, cy, r, owner) => {
    for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
      const x = cx + ox, y = cy + oy;
      if (!inBounds(x, y)) continue;
      if (!veilOpen(s)) { const sec = sectorOf(x, y); if (sec !== -1 && sec !== owner) continue; }
      vis.add(idx(x, y));
    }
  };
  for (const c of s.cities) if (allies.includes(c.owner)) mark(c.x, c.y, 3, c.owner);
  for (const u of s.units) if (allies.includes(u.owner)) mark(u.x, u.y, 2, u.owner);
  return vis;
}

// ---- Resolve one turn of simultaneous orders ----------------------------
// orders: array indexed by civ idx; each is the parsed decision object or null.
export function resolveTurn(s, orders) {
  const rng = s.rng;
  const open = veilOpen(s);
  const alive = s.civs.filter((c) => c.alive);

  // 1. naming, notes and doctrines
  for (const civ of alive) {
    const o = orders[civ.idx];
    if (o && !civ.named && typeof o.civ_name === 'string' && o.civ_name.trim()) { civ.name = o.civ_name.trim().slice(0, 30); civ.named = true; }
    if (o && typeof o.notes === 'string') civ.notes = o.notes.slice(0, 2500);
    if (o && !civ.motto && typeof o.motto === 'string' && o.motto.trim()) civ.motto = o.motto.trim().slice(0, 60);
    const pol = String(o?.policy || '').toLowerCase().trim();
    if (POLICIES[pol] && pol !== civ.policy) {
      civ.policy = pol;
      event(s, 'policy', `${civ.name} adopted a new policy: ${POLICIES[pol].title}.`, [civ.idx], { public: veilOpen(s) });
    }
    if (!civ.origin) {
      const pick = String(o?.doctrine || '').toLowerCase().trim();
      if (!ORIGINS[pick] && s.turn < 1 + s.cfg.doctrineGrace) continue;
      civ.origin = ORIGINS[pick] ? pick : Object.keys(ORIGINS)[Math.floor(rng() * 4)];
      event(s, 'origin', `${civ.name} are ${civ.origin.toUpperCase()}${ORIGINS[pick] ? '' : ' (chosen at random)'}.`, [civ.idx], { big: true, public: veilOpen(s) });
      continue;
    }
    const offer = doctrineOffer(s, civ);
    if (offer) {
      const pick = String(o?.doctrine || '').toLowerCase().trim();
      const offerTurn = offer === 1 ? s.cfg.era1Turn : s.cfg.veilTurns + 1;
      if (!DOCTRINES[offer][pick] && s.turn < offerTurn + s.cfg.doctrineGrace) continue; // still waiting for a choice
      const choice = DOCTRINES[offer][pick] ? pick : Object.keys(DOCTRINES[offer])[Math.floor(rng() * 3)];
      civ.doctrines[offer] = choice;
      if (choice === 'knowledge') civ.tech = Math.min(MAX_TECH, civ.tech + 1);
      event(s, 'doctrine', `${civ.name} embraced the doctrine of ${choice.toUpperCase()}${DOCTRINES[offer][pick] ? '' : ' (chosen at random: no valid choice given)'}.`, [civ.idx], { big: true });
    }
  }

  // 1b. narrator crises
  for (const sched of s.crisisSchedule) {
    if (s.turn < sched.at) continue;
    const answers = (s.crisisAnswers[sched.key] ||= {});
    if (answers.resolved) continue;
    const cr = CRISES[sched.key];
    for (const civ of alive) {
      if (answers[civ.idx]) continue;
      const o = orders[civ.idx];
      const choice = String(o?.crisis_choice || '').toLowerCase().trim();
      if (o && cr.options[choice]) {
        const t = findCiv(s, o.crisis_target);
        answers[civ.idx] = { choice, target: t && t.alive && t.idx !== civ.idx ? t.idx : null };
      }
    }
    const deadline = sched.at + Math.max(1, s.cfg.doctrineGrace);
    const everyone = alive.every((c) => answers[c.idx]);
    if (!everyone && s.turn < deadline - 1) continue;
    answers.resolved = true;
    resolveCrisis(s, sched.key, answers);
  }

  // 2. diplomacy
  if (open) {
    for (const civ of shuffle([...alive], rng)) {
      const o = orders[civ.idx]; if (!o) continue;
      for (const d of o.diplomacy || []) {
        const t = findCiv(s, d.target);
        if (!t || t.idx === civ.idx || !t.alive) continue;
        const k = relKey(civ.idx, t.idx), cur = s.rel[k];
        if (d.action === 'declare_war' && cur !== 'war') {
          s.rel[k] = 'war';
          logWar(s, civ.idx, t.idx, cur === 'alliance');
          s.proposals = s.proposals.filter((p) => !(sameParties(p, civ.idx, t.idx)));
          event(s, 'war', cur === 'alliance'
            ? `BETRAYAL! ${civ.name} broke its alliance and declared WAR on ${t.name}!`
            : `${civ.name} declared WAR on ${t.name}!`, [civ.idx, t.idx], { big: true });
        } else if (d.action === 'break_alliance' && cur === 'alliance') {
          s.rel[k] = 'peace';
          event(s, 'treaty', `${civ.name} dissolved its alliance with ${t.name}.`, [civ.idx, t.idx]);
        } else if ((d.action === 'propose_peace' && cur === 'war') || (d.action === 'propose_alliance' && cur === 'peace')) {
          const type = d.action === 'propose_peace' ? 'peace' : 'alliance';
          const match = s.proposals.find((p) => p.from === t.idx && p.to === civ.idx && p.type === type);
          if (match && type === 'alliance' && (allianceOf(s, civ.idx) !== null || allianceOf(s, t.idx) !== null)) {
            event(s, 'treaty', `${civ.name} and ${t.name} could not ally: a realm may hold only ONE alliance at a time.`, [civ.idx, t.idx], { public: false });
            s.proposals = s.proposals.filter((p) => !sameParties(p, civ.idx, t.idx));
          } else if (match) {
            s.rel[k] = type;
            s.proposals = s.proposals.filter((p) => !sameParties(p, civ.idx, t.idx));
            if (type === 'peace') {
              // Units left inside the other side's land are pushed home.
              for (const u of s.units) {
                const o2 = s.owner[idx(u.x, u.y)];
                if ((u.owner === civ.idx && o2 === t.idx) || (u.owner === t.idx && o2 === civ.idx)) evict(s, u);
              }
            }
            event(s, 'treaty', type === 'peace' ? `${civ.name} and ${t.name} signed a PEACE treaty.` : `${civ.name} and ${t.name} formed an ALLIANCE.`, [civ.idx, t.idx], { big: true });
          } else if (!s.proposals.some((p) => p.from === civ.idx && p.to === t.idx && p.type === type)) {
            s.proposals.push({ from: civ.idx, to: t.idx, type, turn: s.turn });
            event(s, 'proposal', `${civ.name} proposed ${type === 'peace' ? 'peace' : 'an alliance'} to ${t.name}.`, [civ.idx, t.idx], { public: false });
          }
        }
      }
    }
    s.proposals = s.proposals.filter((p) => s.turn - p.turn < s.cfg.proposalTicks);
  }

  // 3. messages
  if (open || s.cfg.talkDuringVeil) {
    for (const civ of alive) {
      const o = orders[civ.idx]; if (!o) continue;
      for (const m of (o.messages || []).slice(0, 4)) {
        const text = String(m.text || '').trim().slice(0, 600);
        if (!text) continue;
        const to = String(m.to || 'all').toLowerCase() === 'all' ? 'all' : findCiv(s, m.to)?.idx;
        if (to === undefined || to === civ.idx) continue;
        s.messages.push({ turn: s.turn, from: civ.idx, to, text });
      }
    }
  }

  // 4. gifts
  if (open) {
    for (const civ of alive) {
      const o = orders[civ.idx]; if (!o) continue;
      for (const g of o.gifts || []) {
        const t = findCiv(s, g.to);
        const amt = Math.floor(Number(g.amount) || 0);
        if (!t || !t.alive || t.idx === civ.idx || amt <= 0 || amt > civ.gold) continue;
        civ.gold -= amt; t.gold += amt;
        event(s, 'gift', `${civ.name} sent ${amt} gold to ${t.name}.`, [civ.idx, t.idx], { public: false });
      }
    }
  }

  // 5a. espionage: scout (works even through the Veil) and steal technology
  for (const civ of alive) {
    const o = orders[civ.idx]; if (!o || typeof o.sabotage !== 'string') continue;
    const m = o.sabotage.toLowerCase().match(/^\s*(scout|steal)\s*[:\s]\s*(.+)$/);
    if (!m) continue;
    o.sabotage = '';
    const t = findCiv(s, m[2]);
    const sub = civ.doctrines[2] === 'subterfuge';
    if (!t || !t.alive || t.idx === civ.idx || civ.sabotageCooldown > 0) continue;
    if (m[1] === 'scout') {
      if (civ.gold < 15) continue;
      civ.gold -= 15; civ.sabotageCooldown = Math.ceil(s.cfg.sabotageCooldown / 2);
      const cc = civCities(s, t.idx);
      event(s, 'intel', `Your scouts report on ${t.name} (${t.label}): ${cc.length} cities, population ${cc.reduce((a, c) => a + c.pop, 0)}, ${civUnits(s, t.idx).filter((u) => UNITS[u.type].str > 0).length} fighting units, tech ${t.tech}, gold ${t.gold}, people ${t.origin || 'unknown'}, doctrines ${Object.values(t.doctrines).join(', ') || 'none'}. Their capital is ${cc.find((c) => c.isCapital && c.originalOwner === t.idx)?.name || 'lost'}.`, [civ.idx], { public: false, secretOf: civ.idx });
    } else if (open) {
      const cost = sub ? 20 : 40;
      if (civ.gold < cost || t.tech <= civ.tech || civ.tech >= MAX_TECH) continue;
      civ.gold -= cost; civ.sabotageCooldown = s.cfg.sabotageCooldown;
      if (rng() < (sub ? 0.8 : 0.5)) {
        civ.tech++;
        event(s, 'intel', `Your spies stole the secrets of ${t.name}: tech level ${civ.tech} reached.`, [civ.idx], { public: false, secretOf: civ.idx });
        event(s, 'intel', `Foreign spies copied ${t.name}'s technology. Nobody knows who.`, [t.idx], { public: false });
      } else if (!sub) {
        event(s, 'sabotage', `${t.name} caught spies from ${civ.name} trying to steal its technology!`, [t.idx, civ.idx], { big: true });
      }
    }
  }

  // 5. sabotage
  if (open) {
    for (const civ of alive) {
      const o = orders[civ.idx]; if (!o || !o.sabotage) continue;
      const t = findCiv(s, o.sabotage);
      const sub = civ.doctrines[2] === 'subterfuge';
      const cost = sub ? 15 : 40;
      if (!t || !t.alive || t.idx === civ.idx || civ.sabotageCooldown > 0 || civ.gold < cost) continue;
      civ.gold -= cost; civ.sabotageCooldown = s.cfg.sabotageCooldown;
      if (rng() < (sub ? 0.85 : 0.55)) {
        const stolen = Math.min(80, Math.floor(t.gold * 0.35));
        t.gold -= stolen;
        const tc = civCities(s, t.idx);
        const city = tc[Math.floor(rng() * tc.length)];
        const lost = city ? city.prod : 0;
        if (city) city.prod = 0;
        event(s, 'sabotage', `Saboteurs struck ${t.name}: ${stolen} gold vanished${city ? ` and ${city.name}'s workshops burned (${lost} production lost)` : ''}. The culprit is unknown.`, [t.idx], { public: false });
        event(s, 'sabotage', `Your agents succeeded against ${t.name}: they lost ${stolen} gold${city ? ` and ${lost} production in ${city.name}` : ''}. They do not know it was you.`, [civ.idx], { public: false, secretOf: civ.idx });
      } else if (sub) {
        event(s, 'sabotage', `Saboteurs were caught in ${t.name}'s lands, but would not say who sent them.`, [t.idx], { public: false });
        event(s, 'sabotage', `Your agents were caught by ${t.name} but stayed silent.`, [civ.idx], { public: false, secretOf: civ.idx });
      } else {
        event(s, 'sabotage', `${t.name} caught saboteurs sent by ${civ.name}!`, [t.idx, civ.idx], { big: true });
      }
    }
  }

  // 6. research
  for (const civ of alive) {
    const o = orders[civ.idx]; if (!o || !o.research) continue;
    const cost = researchCost(civ);
    if (civ.tech < MAX_TECH && civ.gold >= cost) {
      civ.gold -= cost; civ.tech++;
      event(s, 'tech', `${civ.name} advanced to tech level ${civ.tech}.`, [civ.idx], { public: false });
    }
  }

  // 7. city build orders
  for (const civ of alive) {
    const o = orders[civ.idx]; if (!o) continue;
    for (const co of o.city_orders || []) {
      const city = s.cities.find((c) => c.id === co.city_id && c.owner === civ.idx);
      const item = String(co.build || '').toLowerCase().trim();
      if (city && (item === '' || canBuild(s, civ, city, item))) city.build = item;
      if (city && co.buy && city.build) {
        const need = buildCost(s, civ, city.build) - city.prod;
        const price = need * 2;
        if (need > 0 && civ.gold >= price) {
          civ.gold -= price; city.prod += need;
          event(s, 'buy', `${civ.name} bought ${city.build} in ${city.name} for ${price} gold.`, [civ.idx], { public: false });
        }
      }
    }
  }

  // 8. unit orders
  for (const civ of alive) {
    const o = orders[civ.idx]; if (!o) continue;
    for (const uo of o.unit_orders || []) {
      const u = s.units.find((x) => x.id === uo.unit_id && x.owner === civ.idx);
      if (!u) continue;
      if (uo.action === 'move' && u.type === 'rocket') {
        launchRocket(s, u, Math.round(Number(uo.x)), Math.round(Number(uo.y)));
      } else if (uo.action === 'move') {
        const x = Math.round(Number(uo.x)), y = Math.round(Number(uo.y));
        if (inBounds(x, y)) u.target = [x, y];
      } else if (uo.action === 'hold') {
        u.target = null;
      } else if (uo.action === 'disband') {
        killUnit(s, u);
      } else if (uo.action === 'found_city' && u.type === 'settler') {
        const tooClose = s.cities.some((c) => dist(c.x, c.y, u.x, u.y) < 3);
        const o2 = s.owner[idx(u.x, u.y)];
        if (!tooClose && (o2 === -1 || o2 === civ.idx) && passable(s.map.terrain[idx(u.x, u.y)]) && (open || sectorOf(u.x, u.y) !== -1)) {
          const c = foundCity(s, civ, u.x, u.y, uo.name);
          killUnit(s, u);
          event(s, 'city', `${civ.name} founded the city of ${c.name} at (${c.x},${c.y}).`, [civ.idx], { x: c.x, y: c.y, public: open });
          recomputeTerritory(s);
        } else {
          event(s, 'order', `${civ.name}: settler ${u.id} could not found a city at (${u.x},${u.y}) (must be 3+ tiles from any city, on your own or unclaimed land).`, [civ.idx], { public: false });
        }
      }
    }
  }

  // 9. movement & combat (interleaved, random order)
  for (const u of s.units) u.moved = false;
  for (const u of shuffle([...s.units], rng)) {
    if (!s.units.includes(u)) continue;
    moveUnit(s, u);
  }
  recomputeTerritory(s);

  warWearinessTick(s);
  // 10. cities: growth, production, gold
  for (const city of s.cities) {
    const civ = s.civs[city.owner];
    const y = cityYields(s, city);
    city.food += y.food - y.need;
    if (city.food < 0) {
      if (city.pop > 1) { city.pop--; event(s, 'starve', `${city.name} (${civ.name}) is starving and lost population.`, [civ.idx], { public: false }); }
      city.food = 0;
    } else if (city.food >= growthThreshold(s, city) && city.pop < MAX_POP) {
      city.food -= growthThreshold(s, city); city.pop++;
    }
    city.prod += y.prod;
    civ.gold += y.gold;
    if (city.build) {
      const cost = buildCost(s, civ, city.build);
      if (city.prod >= cost) {
        if (UNITS[city.build]) {
          if (city.build === 'settler' && city.pop < 2) { /* wait for growth */ } else {
            city.prod -= cost;
            if (city.build === 'settler') city.pop--;
            addUnit(s, civ.idx, city.build, city.x, city.y);
            if (city.build === 'settler') city.build = '';
          }
        } else {
          city.prod -= cost;
          city.buildings.push(city.build);
          event(s, 'build', `${city.name} (${civ.name}) completed ${city.build}.`, [civ.idx], { public: false });
          city.build = '';
        }
      }
    }
    city.prod = Math.min(city.prod, 120);
    city.hp = Math.min(CITY_MAX_HP, city.hp + 3);
  }

  // 11. diplomacy income, upkeep, healing, fortify
  for (const civ of s.civs.filter((c) => c.alive)) {
    if (civ.doctrines[2] === 'diplomacy') {
      const friends = s.civs.filter((o) => o.alive && o.idx !== civ.idx && relation(s, civ.idx, o.idx) !== 'war').length;
      civ.gold += 2 * friends;
    }
    const mil = civUnits(s, civ.idx).filter((u) => u.type !== 'settler' && u.type !== 'hero');
    const free = civCities(s, civ.idx).length * 2;
    civ.gold -= Math.max(0, mil.length - free);
    while (civ.gold < 0 && mil.length) {
      const weakest = mil.sort((a, b) => UNITS[a.type].str - UNITS[b.type].str).shift();
      killUnit(s, weakest);
      civ.gold += 5;
      event(s, 'upkeep', `${civ.name} could not pay its army; a ${weakest.type} deserted.`, [civ.idx], { public: false });
    }
    civ.gold = Math.max(0, civ.gold);
    if (civ.sabotageCooldown > 0) civ.sabotageCooldown--;
  }
  for (const u of s.units) {
    if (!u.moved) {
      u.fortified = true;
      const home = s.owner[idx(u.x, u.y)] === u.owner;
      u.hp = Math.min(10, u.hp + (cityAt(s, u.x, u.y)?.owner === u.owner ? 3 : home ? 2 : 1));
    }
  }

  // 12. remember enemy cities that are visible
  for (const civ of s.civs.filter((c) => c.alive)) {
    const vis = computeVisibility(s, civ.idx);
    for (const c of s.cities) {
      if (c.owner !== civ.idx && vis.has(idx(c.x, c.y))) civ.knownCities[c.id] = { owner: c.owner, name: c.name, x: c.x, y: c.y, pop: c.pop, seen: s.turn };
    }
    for (const id of Object.keys(civ.knownCities)) if (!s.cities.find((c) => c.id === id)) delete civ.knownCities[id];
  }

  // 12b. the world strikes back: plagues, droughts and revolts
  if (s.turn > 10 && rng() < s.cfg.disasterChance) {
    const big = [...s.cities].sort((a, b) => b.pop - a.pop)[0];
    if (rng() < 0.5 && big && big.pop >= 5) {
      const hit = s.cities.filter((c) => dist(c.x, c.y, big.x, big.y) <= 4);
      hit.forEach((c) => { c.pop = Math.max(1, c.pop - (c === big ? 2 : 1)); });
      event(s, 'disaster', `PLAGUE broke out in the crowded city of ${big.name} and spread: ${hit.map((c) => c.name).join(', ')} lost people.`, [...new Set(hit.map((c) => c.owner))], { big: true, x: big.x, y: big.y });
    } else {
      const victim = s.civs.filter((c) => c.alive)[Math.floor(rng() * s.civs.filter((c) => c.alive).length)];
      if (victim) {
        const cs = civCities(s, victim.idx);
        cs.forEach((c) => { c.food = 0; if (c.pop >= 4) c.pop--; });
        event(s, 'disaster', `DROUGHT struck the lands of ${victim.name}: granaries emptied and the larger cities shrank.`, [victim.idx], { big: true });
      }
    }
  }
  for (const c of s.cities) {
    if (c.owner === c.originalOwner || !s.civs[c.originalOwner].alive) continue;
    if (unitsAt(s, c.x, c.y).some((u) => u.owner === c.owner && UNITS[u.type].str > 0)) continue;
    if (rng() >= s.cfg.revoltChance) continue;
    const from = s.civs[c.owner], to = s.civs[c.originalOwner];
    c.owner = c.originalOwner; c.build = ''; c.prod = 0;
    addUnit(s, to.idx, 'warrior', c.x, c.y);
    event(s, 'revolt', `REVOLT! The people of ${c.name} rose up against ${from.name} and returned to ${to.name}.`, [from.idx, to.idx], { big: true, x: c.x, y: c.y });
    if (civCities(s, from.idx).length === 0) { from.alive = false; from.eliminatedTurn = s.turn; removeUnits(s, (u) => u.owner === from.idx); }
  }
  for (const civ of s.civs) {
    if (!civ.alive || civ.policy !== 'high_tax' || rng() >= s.cfg.revoltChance / 2) continue;
    const big = civCities(s, civ.idx).filter((c) => c.pop >= 4 && !c.isCapital);
    if (!big.length) continue;
    const c = big[Math.floor(rng() * big.length)];
    c.pop -= 1;
    event(s, 'unrest', `RIOTS in ${c.name}: ${civ.name}'s heavy taxes drove people into the streets.`, [civ.idx], { x: c.x, y: c.y });
  }
  for (const w of s.wars) if (w.end === null && (s.rel[relKey(w.a, w.b)] !== 'war' || !s.civs[w.a].alive || !s.civs[w.b].alive)) w.end = s.turn;
  recomputeTerritory(s);

  // 13. victory
  const living = s.civs.filter((c) => c.alive);
  if (living.length === 1) { s.winner = living[0].idx; s.winReason = 'last civilization standing'; }
  for (const civ of living) {
    const caps = civCities(s, civ.idx).filter((c) => c.isCapital).length;
    if (caps >= 3 && s.winner === null) { s.winner = civ.idx; s.winReason = `domination: holds ${caps} of the 4 original capitals`; }
  }
  if (s.winner === null && s.turn >= s.cfg.maxTurns) {
    const best = living.map((c) => [c.idx, score(s, c.idx)]).sort((a, b) => b[1] - a[1])[0];
    s.winner = best[0]; s.winReason = `highest score (${best[1]}) when time ran out`;
  }
  if (s.winner !== null) {
    event(s, 'victory', `${s.civs[s.winner].name} (${s.civs[s.winner].label}) WINS: ${s.winReason}.`, [s.winner], { big: true });
  }
}

function launchRocket(s, u, x, y) {
  const civ = s.civs[u.owner];
  if (!inBounds(x, y)) return;
  const city = cityAt(s, x, y);
  const victims = unitsAt(s, x, y).filter((v) => v.owner !== u.owner && atWar(s, u.owner, v.owner));
  const cityTarget = city && city.owner !== u.owner && atWar(s, u.owner, city.owner) ? city.owner : undefined;
  const target = cityTarget ?? victims[0]?.owner;
  if (target === undefined || target === u.owner || relation(s, u.owner, target) !== 'war') {
    event(s, 'order', `${civ.name}: the doomsday rocket can only be fired at a city or army of a civ you are at war with.`, [u.owner], { public: false });
    return;
  }
  killUnit(s, u);
  civ.rocketReady = s.turn + s.cfg.rocketCooldown;
  removeUnits(s, (v) => v.x === x && v.y === y && v.owner !== u.owner && atWar(s, u.owner, v.owner), u.owner);
  const t = s.civs[target];
  if (city && cityTarget !== undefined) { city.pop = Math.max(1, Math.floor(city.pop / 3)); city.buildings = []; city.hp = 1; city.prod = 0; }
  event(s, 'doom', `${civ.name} FIRED THE DOOMSDAY ROCKET at ${city && cityTarget !== undefined ? `${t.name}'s city of ${city.name}` : `${t.name}'s army at (${x},${y})`}. ${city && cityTarget !== undefined ? 'The city is in ruins.' : 'Nothing is left.'}`, [u.owner, target], { big: true, x, y });
}

function resolveCrisis(s, key, answers) {
  const rng = s.rng;
  const alive = s.civs.filter((c) => c.alive);
  const cr = CRISES[key];
  event(s, 'crisis', `${cr.title}: the leaders have chosen.`, alive.map((c) => c.idx), { big: true });
  for (const civ of alive) {
    const a = answers[civ.idx] || { choice: key === 'wrath' ? 'none' : 'neutral', target: null, silent: true };
    const t = a.target !== null && a.target !== undefined ? s.civs[a.target] : null;
    if (key === 'wrath') {
      if (a.choice === 'none' || !t || !t.alive) { event(s, 'crisis', `${civ.name} stayed its hand${a.silent ? ' (no answer in time)' : ''}.`, [civ.idx]); continue; }
      const cities = civCities(s, t.idx);
      if (!cities.length) continue;
      if (a.choice === 'tornadoes') {
        const hit = cities.filter(() => rng() < 0.4);
        hit.forEach((c) => { c.pop = Math.max(1, c.pop - 1); });
        event(s, 'strike', `${civ.name} sent TORNADOES against ${t.name}: ${hit.length ? hit.map((c) => c.name).join(', ') + ' lost people' : 'they missed everything'}.`, [civ.idx, t.idx], { big: true, x: cities[0].x, y: cities[0].y });
      } else if (a.choice === 'quake') {
        const c = cities[Math.floor(rng() * cities.length)];
        c.pop = Math.max(1, c.pop - 3);
        const lost = c.buildings.length ? c.buildings.splice(Math.floor(rng() * c.buildings.length), 1)[0] : null;
        event(s, 'strike', `${civ.name} shook the earth under ${t.name}: ${c.name} lost 3 population${lost ? ` and its ${lost}` : ''}.`, [civ.idx, t.idx], { big: true, x: c.x, y: c.y });
      } else if (a.choice === 'meteors') {
        const c = [...cities].sort((a2, b2) => b2.pop - a2.pop)[0];
        c.pop = Math.max(1, c.pop - 2);
        for (const u of unitsAt(s, c.x, c.y)) u.hp -= 6;
        removeUnits(s, (u) => u.hp <= 0);
        t.gold += 60;
        event(s, 'strike', `${civ.name} rained METEORS on ${t.name}'s ${c.name}: 2 population lost and the garrison battered, but ${t.name} mined 60 gold from the craters.`, [civ.idx, t.idx], { big: true, x: c.x, y: c.y });
      }
    } else if (key === 'pact') {
      if (a.choice === 'neutral' || !t || !t.alive) { civ.gold += 50; event(s, 'crisis', `${civ.name} stayed NEUTRAL and took 50 gold.`, [civ.idx], { big: !a.silent }); continue; }
      if (a.choice === 'alliance') {
        const back = answers[t.idx];
        if (back && back.choice === 'alliance' && back.target === civ.idx && civ.idx < t.idx) {
          // one alliance per realm: an old alliance is dissolved by the new oath
          for (const x of [civ.idx, t.idx]) { const old = allianceOf(s, x); if (old !== null && old !== civ.idx && old !== t.idx) s.rel[relKey(x, old)] = 'peace'; }
        }
        if (back && back.choice === 'alliance' && back.target === civ.idx) {
          if (civ.idx < t.idx) {
            s.rel[relKey(civ.idx, t.idx)] = 'alliance';
            civ.gold += 40; t.gold += 40;
            event(s, 'treaty', `${civ.name} and ${t.name} chose each other: a sworn ALLIANCE.`, [civ.idx, t.idx], { big: true });
          }
        } else {
          event(s, 'crisis', `${civ.name} offered an alliance to ${t.name}, who did not choose them back. They get nothing.`, [civ.idx, t.idx], { big: true });
        }
      } else if (a.choice === 'war') {
        const k = relKey(civ.idx, t.idx), was = s.rel[k];
        s.rel[k] = 'war';
        logWar(s, civ.idx, t.idx, was === 'alliance');
        const cap = civCities(s, civ.idx).find((c) => c.isCapital && c.originalOwner === civ.idx) || civCities(s, civ.idx)[0];
        const best = ['knight', 'swordsman', 'horseman', 'archer', 'warrior'].find((u) => civ.tech >= UNITS[u].tech);
        if (cap) { addUnit(s, civ.idx, best, cap.x, cap.y); addUnit(s, civ.idx, best, cap.x, cap.y); }
        event(s, 'war', `${was === 'alliance' ? 'BETRAYAL! ' : ''}${civ.name} chose WAR against ${t.name} and was granted two ${best}s.`, [civ.idx, t.idx], { big: true });
      }
    }
  }
}

function evict(s, u) {
  const ring = [];
  for (let r = 1; r <= 6 && !ring.length; r++) {
    for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
      const x = u.x + ox, y = u.y + oy;
      if (inBounds(x, y) && passable(s.map.terrain[idx(x, y)]) && s.owner[idx(x, y)] !== -1 && s.owner[idx(x, y)] === u.owner) ring.push([x, y]);
      else if (inBounds(x, y) && passable(s.map.terrain[idx(x, y)]) && s.owner[idx(x, y)] === -1 && !hostileAt(s, u.owner, x, y)) ring.push([x, y]);
    }
  }
  if (ring.length) { [u.x, u.y] = ring[0]; u.target = null; } else killUnit(s, u);
}

export function allianceOf(s, i) {
  const o = s.civs.find((c) => c.idx !== i && c.alive && s.rel[relKey(i, c.idx)] === 'alliance');
  return o ? o.idx : null;
}

function sameParties(p, a, b) { return (p.from === a && p.to === b) || (p.from === b && p.to === a); }

export function findCiv(s, ref) {
  if (ref === null || ref === undefined) return null;
  const r = String(ref).toLowerCase().trim();
  return s.civs.find((c) => c.key === r || c.name.toLowerCase() === r || c.label.toLowerCase() === r || c.letter.toLowerCase() === r || String(c.idx) === r)
    || s.civs.find((c) => r.includes(c.key) || c.name.toLowerCase().includes(r));
}
