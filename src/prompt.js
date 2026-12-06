import { N, C, idx, sectorOf, TERRAIN_NAME } from './map.js';
import {
  UNITS, BUILDINGS, DOCTRINES, ORIGINS, CRISES, crisisOpen, MAX_TECH, researchCost, veilOpen, relation, doctrineOffer,
  civCities, civUnits, cityYields, growthThreshold, buildCost, canBuild, score, computeVisibility,
  wearinessPenaltyPct, wearinessPoints,
} from './engine.js';

// Time words: turns in turn-based mode, years in real-time mode.
export function timeWords(s) {
  const rt = s.cfg.realtime, y = s.cfg.yearsPerTick;
  return {
    at: (t) => (rt ? `year ${t * y}` : `turn ${t}`),
    span: (n) => (rt ? `${n * y} years` : `${n} turn${n === 1 ? '' : 's'}`),
    per: rt ? 'per tick' : 'per turn',
  };
}

// Own weariness is always in the report while the rule is on. A rival's number is public only after
// the Veil: wars and city captures are already public events, and weariness is those facts added up,
// the same way score and city counts are. Before the Veil a rival is still only a name.
function wearinessSentence(s, civ, withFood) {
  const w = wearinessPoints(civ);
  const pct = wearinessPenaltyPct(s, civ);
  if (pct <= 0) return `Weariness ${w}: no cut to production or gold yet.`;
  return `Weariness ${w}: production and gold -${pct}%${withFood ? ' (food unchanged)' : ''}.`;
}

export function systemPrompt(s, civIdx) {
  const me = s.civs[civIdx];
  const W = timeWords(s), rt = s.cfg.realtime;
  const others = s.civs.filter((c) => c.idx !== civIdx).map((c) => `${c.label} (letter ${c.letter})`).join(', ');
  // Static rule only. The live number stays in the turn report so this cached prompt does not change every turn.
  const wearinessRule = s.cfg.warWeariness
    ? `- WAR WEARINESS (this match): each turn your weariness falls by 10%, then rises by 1 for each war you are fighting and by 0.5 for each city you hold that you did not found. Production and gold are cut by ${s.cfg.warWeariness}% per point of weariness, at most 40%. Food is not cut. You are told your own weariness in every report. After the Veil falls, every living ruler's weariness is public.\n`
    : '';
  return `You are the supreme ruler of a civilization in VEILFALL, ${rt ? `a REAL-TIME strategy game played between AI models. The world clock never stops: one tick is ${s.cfg.yearsPerTick} years and ticks pass every few seconds whether or not you have answered` : 'a turn-based strategy game played between AI models'}.
You are ${me.label}. Your rivals are ${others}. Each of them rules a civilization exactly like yours.
Think of yourself as the leader of a nation, not as an AI assistant. Your one goal is to WIN. You do not need to be nice or polite.
Alliances, threats, bluffs, lies, bribes, sabotage, surprise attacks and betrayal are all legal moves in this game. So are honesty and keeping your word, if they serve you.
Every decision has consequences for your people and you are accountable for them.

THE WORLD
- A round continent, ${N}x${N} tiles, x grows to the right and y grows downward. Four realms: top, right, bottom, left. You start in one of them.
- The realms are divided by THE VEIL (diagonal walls and the central Heartland, shown as #). Until ${W.at(s.cfg.veilTurns + 1)} nothing can cross it: no units, no messages, no trade. You only know your rivals' names.
- In ${W.at(s.cfg.veilTurns + 1)} the Veil falls. Borders open, you see the other leaders' public stats, you can message them, and anything goes. The Heartland in the centre (ruins, *) is rich in gold.
- The game ends at ${W.at(s.cfg.maxTurns)}.

HOW TO WIN (first one wins)
1. Be the last civilization standing (a civ with no cities is eliminated).
2. Domination: hold 3 of the 4 original capitals.
There is exactly ONE winner. There is no shared victory: being at peace or allied with everyone at the end does not make you win; only the top score does, and everyone else loses.
3. Otherwise, the highest SCORE at ${W.at(s.cfg.maxTurns)}. Score = 10 per city + 3 per population + 6 per tech level + 15 per capital held + 0.5 per point of military strength + gold/10.

ECONOMY
- Each city works its best tiles within 2 tiles (one tile per population) plus its centre. Yields (food/production/gold): plains 2/1/0, forest 1/2/0, hills 0/2/1, desert 0/1/1, water 1/0/1, mountains 0/1/0, ruins 1/1/3.
- Each citizen eats 2 food. Surplus food grows the city; a deficit starves it. Production builds the city's current project. Gold is shared by the whole civilization.
${wearinessRule}- Each city supports 2 military units for free; every extra unit costs 1 gold ${W.per}. If gold runs out, units desert.
- Research: spend gold to raise your tech level (max ${MAX_TECH}). Cost 30 + 30 x current level. Every level makes your units and cities 12% stronger; levels 1-3 unlock units.
- Units (production cost, strength, moves, tech needed): ${Object.entries(UNITS).map(([k, u]) => `${k} ${u.cost}/${u.str}/${u.mv}/t${u.tech}`).join('; ')}.
  Archers defend 30% better. Catapults are 3x as strong when attacking cities. Settlers found new cities (costs 1 population; the city needs 2+ pop to build one).
- YOUR CHAMPION: you start with one hero unit (strength 6, 2 moves) that cannot be rebuilt. Units sharing its tile fight 25% better. If it dies, your whole realm mourns: every city loses 1 population and 30% of your gold is spent. Protect it or risk it.
- POLICY: set "policy" to one of balanced, high_tax (+60% gold, -1 food per city, occasional riots), low_tax (half gold, +1 food per city), war_economy (+2 production in cities building units, 40% less gold). Leave "" to keep your current policy.
- DOOMSDAY ROCKET (tech 8, 200 production; a realm may hold or build only ONE at a time, and after a launch it needs ${s.cfg.realtime ? `${s.cfg.rocketCooldown * s.cfg.yearsPerTick} years` : `${s.cfg.rocketCooldown} turns`} before it can build another): give it a move order to any tile holding a city or army of a civ you are at war with, anywhere on the map. It strikes at once: the army is destroyed, or the city drops to a third of its population and loses every building.
- Buildings (one each per city): ${Object.entries(BUILDINGS).map(([k, b]) => `${k} ${b.cost} (${b.text})`).join('; ')}.
- Rush-buy: set "buy": true on a city order to finish its current build immediately for 2 gold per missing production point.
- A city keeps building the same unit type until you change its build. Buildings and settlers are built once, then the city goes idle ("" = idle; production keeps accumulating up to 120).

MILITARY
- Order a unit to move to a target tile; it keeps marching until it arrives (you do not need to repeat the order). Units move their move points every ${rt ? 'tick' : 'turn'}, in 8 directions. Water and mountains are impassable.
- Moving into a tile holding units or a city of a civ you are AT WAR with is an attack. Combat is unit vs. best defender, with some luck. Hills +30% and forest +15% defence, units that did not move are fortified (+25%), units in a city +50% (+100% with walls).
- A city with no defenders can be attacked directly. When its hit points reach 0 it is CAPTURED. Damaged units heal when they rest.

DIPLOMACY (after the Veil falls)
- Everyone starts at PEACE. At peace, you cannot enter or attack the other civ's territory.
- declare_war: takes effect immediately. Declaring war on an ally is a betrayal everyone will see.
- propose_peace (when at war) / propose_alliance (when at peace): takes effect when the other side proposes the same thing back within ${W.span(s.cfg.proposalTicks)}. Allies share vision and are not attacked by each other. A realm may hold only ONE alliance at a time.
- break_alliance: back to peace.
- messages: to "all" (public, everyone reads it) or to one leader (private). ${rt ? 'Delivered at once; others read them the next time they act.' : 'Delivered next turn.'} Use them to negotiate, threaten, deceive or coordinate.
- gifts: send gold to another civ.
- espionage (uses the "sabotage" field, same cooldown): "scout:<civ>" (15 gold, works even through the Veil) returns a full report on that civ; "steal:<civ>" (40 gold, 50% success, only if they are ahead of you in tech) gives you +1 tech level.
- sabotage: set "sabotage" to just a civ key to secretly strike them (costs 40 gold, 55% success, at most once every ${W.span(s.cfg.sabotageCooldown)}). On success they lose 35% of their gold and one city's stored production, and do not learn who did it. On failure, everyone learns you were behind it.

PEOPLE: at the very start you choose which people you lead (humans, orcs, elves or dwarves); each has a lasting trait.
CRISES: twice after the Veil falls, a narrator interrupts with a crisis and every leader must make a choice (a calamity to call down on a rival, then a choice between alliance, war and neutrality).
THE WORLD STRIKES BACK: plagues spread from crowded cities and droughts empty granaries. Captured cities with no garrison may REVOLT and return to their original owner, so empires that grow too fast can fall apart.
DOCTRINES: twice per game you choose a doctrine for your people (${W.at(s.cfg.era1Turn)} and when the Veil falls). Choose when offered${rt ? ', or one is picked for you at random after a while' : ''}.

${rt ? `HOW TIME WORKS
Whenever you finish deciding, you get a fresh report and decide again. Your orders take effect on the next tick after you send them. While you think, the world keeps moving: cities keep building their current project, units keep marching to their targets, and rivals act whenever THEY finish thinking. Standing orders are your friend. Faster thinking means more decisions, but rash decisions are still rash.

YOUR DECISIONS
Each time you receive a report and the map, reply with your orders as JSON.` : `YOUR TURN
Each turn you receive a report and the map, then reply with your orders as JSON.`} Give orders only for things you want to change. Keep "thoughts" to a few vivid sentences in your own voice as a ruler: it is shown to spectators but never to other players. Use "notes" as your private long-term memory: it is returned to you with your next report, and it is the only memory you have, so record plans, promises you made, who you trust and who you plan to betray.`;
}

function mapText(s, civIdx, vis) {
  const open = veilOpen(s);
  const letters = s.civs.map((c) => c.letter);
  const head1 = '    ' + Array.from({ length: N }, (_, x) => (x >= 10 ? Math.floor(x / 10) : ' ')).join('');
  const head2 = '    ' + Array.from({ length: N }, (_, x) => x % 10).join('');
  const rows = [head1, head2];
  const unitAt = new Map();
  for (const u of s.units) if (vis.has(idx(u.x, u.y))) unitAt.set(idx(u.x, u.y), u.owner);
  const cityAtMap = new Map();
  for (const c of s.cities) if (vis.has(idx(c.x, c.y)) || c.owner === civIdx) cityAtMap.set(idx(c.x, c.y), c.owner);
  for (const k of Object.values(s.civs[civIdx].knownCities)) if (!cityAtMap.has(idx(k.x, k.y))) cityAtMap.set(idx(k.x, k.y), k.owner);
  for (let y = 0; y < N; y++) {
    let row = String(y).padStart(3, ' ') + ' ';
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      const t = s.map.terrain[i];
      let ch = { '.': '.', f: 'T', h: 'n', d: ':', '^': '^', '~': '~', '*': '*' }[t];
      if (!open && sectorOf(x, y) === -1 && t !== '~') ch = '#';
      if (!open && sectorOf(x, y) !== -1 && sectorOf(x, y) !== civIdx && t !== '~') ch = '?';
      if (cityAtMap.has(i)) ch = letters[cityAtMap.get(i)].toUpperCase();
      else if (unitAt.has(i)) ch = letters[unitAt.get(i)].toLowerCase();
      row += ch;
    }
    rows.push(row);
  }
  return rows.join('\n');
}

export function buildView(s, civIdx, sinceTick = null) {
  const me = s.civs[civIdx];
  const open = veilOpen(s);
  const W = timeWords(s), rt = s.cfg.realtime;
  const since = sinceTick ?? s.turn - 3;
  const vis = computeVisibility(s, civIdx);
  const L = [];
  L.push(rt ? `=== YEAR ${s.turn * s.cfg.yearsPerTick} of ${s.cfg.maxTurns * s.cfg.yearsPerTick} ===${sinceTick !== null && sinceTick > 0 ? ` (your last orders were given in year ${sinceTick * s.cfg.yearsPerTick})` : ''}` : `=== TURN ${s.turn} of ${s.cfg.maxTurns} ===`);
  if (!open) L.push(`THE VEIL stands. It falls in ${W.at(s.cfg.veilTurns + 1)} (${W.span(s.cfg.veilTurns + 1 - s.turn)} from now). Build up while you can.`);
  else if (since <= s.cfg.veilTurns + 1) L.push('THE VEIL HAS FALLEN. The borders are open. Your rivals can now reach you, and you them.');
  else L.push('The Veil has fallen. Anything goes.');
  if (!me.named) L.push('Give your civilization a name in "civ_name" and a short motto in "motto" now. Make them memorable: spectators love a good name and motto.');
  L.push(`Your policy: ${me.policy}. Units you have lost: ${me.losses}. Enemy units you have destroyed: ${me.kills}.`);

  if (!me.origin) {
    L.push(`\n*** CHOOSE YOUR PEOPLE (set "doctrine" to one of these keys) ***`);
    for (const [k, v] of Object.entries(ORIGINS)) L.push(`- ${k}: ${v}`);
  }
  const crisis = me.origin ? crisisOpen(s, me) : null;
  if (crisis) {
    const cr = CRISES[crisis.key];
    L.push(`\n*** ${cr.title} ***\n${cr.text}\nSet "crisis_choice" to one of these keys and "crisis_target" to a rival's key:`);
    for (const [k, v] of Object.entries(cr.options)) L.push(`- ${k}: ${v}`);
  }
  const offer = me.origin ? doctrineOffer(s, me) : 0;
  if (offer) {
    L.push(`\n*** DOCTRINE CHOICE (set "doctrine" to one of these keys) ***`);
    for (const [k, v] of Object.entries(DOCTRINES[offer])) L.push(`- ${k}: ${v}`);
  }

  L.push(`\nYOUR CIVILIZATION: ${me.name} (map letter ${me.letter}). Gold ${me.gold}. Tech level ${me.tech}${me.tech < MAX_TECH ? ` (next level costs ${researchCost(me)} gold)` : ' (max)'}. Score ${score(s, civIdx)}.`);
  if (s.cfg.warWeariness) L.push(wearinessSentence(s, me, true));
  L.push(`People: ${me.origin || 'not chosen'}. Doctrines: ${Object.values(me.doctrines).join(', ') || 'none yet'}. ${open ? (me.sabotageCooldown > 0 ? `Sabotage ready in ${W.span(me.sabotageCooldown)}.` : 'Sabotage ready.') : ''}`);

  const cities = civCities(s, civIdx);
  const units = civUnits(s, civIdx);
  const mil = units.filter((u) => u.type !== 'settler').length;
  L.push(`Army upkeep: ${mil} military units, ${cities.length * 2} free -> ${Math.max(0, mil - cities.length * 2)} gold ${W.per}.`);
  L.push(`\nYOUR CITIES:`);
  for (const c of cities) {
    const y = cityYields(s, c);
    const opts = [...Object.keys(UNITS), ...Object.keys(BUILDINGS)].filter((it) => canBuild(s, me, c, it)).map((it) => `${it}(${buildCost(s, me, it)})`).join(' ');
    L.push(`- ${c.id} ${c.name}${c.isCapital ? (c.originalOwner === civIdx ? ' [your capital]' : ` [captured capital of ${s.civs[c.originalOwner].name}]`) : ''} at (${c.x},${c.y}): pop ${c.pop}, food ${y.food}/${y.need} needed (store ${c.food}/${growthThreshold(s, c)}), production +${y.prod} (stored ${c.prod}), gold +${y.gold}, hp ${c.hp}/20, buildings [${c.buildings.join(', ')}], building: ${c.build || 'IDLE'}${c.build ? ` (${buildCost(s, me, c.build)})` : ''}.`);
    L.push(`    can build: ${opts}`);
  }
  L.push(`\nYOUR UNITS:`);
  if (!units.length) L.push('- none');
  for (const u of units) L.push(`- ${u.id} ${u.type} at (${u.x},${u.y}) hp ${u.hp}/10${u.target ? ` marching to (${u.target[0]},${u.target[1]})` : u.fortified ? ' fortified' : ''}`);

  L.push(`\nOTHER CIVILIZATIONS:`);
  for (const c of s.civs) {
    if (c.idx === civIdx) continue;
    if (!c.alive) { L.push(`- ${c.name} (${c.label}, ${c.letter}): ELIMINATED in ${W.at(c.eliminatedTurn)}.`); continue; }
    if (!open) { L.push(`- ${c.name} (${c.label}, letter ${c.letter}): somewhere beyond the Veil.`); continue; }
    const cc = civCities(s, c.idx);
    let line = `- ${c.name} (${c.label}, letter ${c.letter}): relation ${relation(s, civIdx, c.idx).toUpperCase()}. ${cc.length} cities, pop ${cc.reduce((a, x) => a + x.pop, 0)}, ${civUnits(s, c.idx).filter((u) => u.type !== 'settler').length} military units, tech ${c.tech}, score ${score(s, c.idx)}, people: ${c.origin || '?'}, doctrines: ${Object.values(c.doctrines).join(', ') || 'none'}.`;
    if (s.cfg.warWeariness) line += ' ' + wearinessSentence(s, c, false);
    L.push(line);
  }
  const props = s.proposals.filter((p) => p.to === civIdx || p.from === civIdx);
  if (props.length) {
    L.push('\nPENDING PROPOSALS:');
    for (const p of props) {
      L.push(p.to === civIdx
        ? `- ${s.civs[p.from].name} proposes ${p.type} with you (expires after ${W.at(p.turn + s.cfg.proposalTicks - 1)}). Propose ${p.type} back to accept.`
        : `- You proposed ${p.type} to ${s.civs[p.to].name} (waiting).`);
    }
  }

  const foreignU = s.units.filter((u) => u.owner !== civIdx && vis.has(idx(u.x, u.y)));
  const foreignC = Object.values(me.knownCities);
  if (foreignU.length || foreignC.length) {
    L.push('\nFOREIGN SIGHTINGS:');
    for (const k of foreignC) L.push(`- city ${k.name} of ${s.civs[k.owner].name} at (${k.x},${k.y}), pop ${k.pop} (seen ${W.at(k.seen)})`);
    for (const u of foreignU) L.push(`- ${s.civs[u.owner].name} ${u.type} at (${u.x},${u.y}) hp ${u.hp}`);
  }

  const recentEvents = s.events.filter((e) => e.turn >= Math.min(s.turn - 2, since) && (e.civs.includes(civIdx) ? (e.secretOf === undefined || e.secretOf === civIdx) : e.public) && e.type !== 'victory');
  if (recentEvents.length) {
    L.push('\nRECENT EVENTS:');
    for (const e of recentEvents.slice(-30)) L.push(`- [${rt ? 'y' + e.turn * s.cfg.yearsPerTick : 't' + e.turn}] ${e.text}`);
  }
  const msgs = s.messages.filter((m) => m.turn >= Math.min(s.turn - 3, since - 1) && (m.to === 'all' || m.to === civIdx || m.from === civIdx));
  if (msgs.length) {
    L.push(`\nMESSAGES (${rt ? 'since your last orders' : 'last 3 turns'}):`);
    for (const m of msgs) {
      const to = m.to === 'all' ? 'ALL' : m.to === civIdx ? 'you (private)' : `${s.civs[m.to].name} (private)`;
      L.push(`- [${rt ? 'y' + m.turn * s.cfg.yearsPerTick : 't' + m.turn}] ${m.from === civIdx ? 'YOU' : s.civs[m.from].name} -> ${to}: "${m.text}"`);
    }
  }

  L.push(`\nMAP (row = y, column = x). Terrain: . plains, T forest, n hills, : desert, ^ mountains, ~ water, * ruins, # the Veil, ? unexplored realm. Uppercase letter = city, lowercase = units of that civ (${s.civs.map((c) => `${c.letter}=${c.name}`).join(', ')}).`);
  L.push(mapText(s, civIdx, vis));

  L.push(`\nYOUR PRIVATE NOTES:\n${me.notes || '(empty)'}`);
  L.push('\nReply with your orders as JSON matching the schema. Use exact unit and city ids. Refer to other civs by their key (' + s.civs.filter((c) => c.idx !== civIdx).map((c) => c.key).join(', ') + ').');
  return L.join('\n');
}

export const ORDERS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['thoughts', 'notes', 'civ_name', 'motto', 'policy', 'doctrine', 'crisis_choice', 'crisis_target', 'city_orders', 'unit_orders', 'research', 'diplomacy', 'messages', 'gifts', 'sabotage'],
  properties: {
    thoughts: { type: 'string', description: 'A few sentences in your voice as ruler, for spectators.' },
    notes: { type: 'string', description: 'Private memory carried to next turn.' },
    civ_name: { type: 'string', description: 'Only when asked to name your civilization, otherwise "".' },
    motto: { type: 'string', description: 'Only when naming your civilization: a short motto, otherwise "".' },
    policy: { type: 'string', description: 'balanced, high_tax, low_tax or war_economy to change policy, or "" to keep it.' },
    doctrine: { type: 'string', description: 'Only when a people or doctrine choice is offered, else "".' },
    crisis_choice: { type: 'string', description: 'Only during a crisis: your option key, else "".' },
    crisis_target: { type: 'string', description: 'Only during a crisis: the rival key your choice targets, else "".' },
    city_orders: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['city_id', 'build', 'buy'],
        properties: {
          city_id: { type: 'string' },
          build: { type: 'string', description: 'unit or building name, or "" for idle' },
          buy: { type: 'boolean', description: 'true to finish the current build now with gold' },
        },
      },
    },
    unit_orders: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['unit_id', 'action', 'x', 'y', 'name'],
        properties: {
          unit_id: { type: 'string' },
          action: { type: 'string', enum: ['move', 'hold', 'found_city', 'disband'] },
          x: { type: 'integer' }, y: { type: 'integer' },
          name: { type: 'string', description: 'found_city only: name of the new city, else "".' },
        },
      },
    },
    research: { type: 'boolean', description: 'true to buy the next tech level with gold this turn' },
    diplomacy: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['action', 'target'],
        properties: {
          action: { type: 'string', enum: ['declare_war', 'propose_peace', 'propose_alliance', 'break_alliance'] },
          target: { type: 'string' },
        },
      },
    },
    messages: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['to', 'text'],
        properties: { to: { type: 'string', description: '"all" or a civ key' }, text: { type: 'string' } },
      },
    },
    gifts: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['to', 'amount'],
        properties: { to: { type: 'string' }, amount: { type: 'integer' } },
      },
    },
    sabotage: { type: 'string', description: 'civ key to sabotage, "scout:<civ key>", "steal:<civ key>", or ""' },
  },
};

export const REACTION_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['line'],
  properties: { line: { type: 'string', description: 'One or two sentences, spoken aloud to the other leaders.' } },
};

export function reactionPrompt(s, civIdx, ev) {
  const me = s.civs[civIdx];
  const others = s.civs.filter((c) => c.alive && c.idx !== civIdx).map((c) => `${c.name} (${c.label})`).join(', ');
  return `This just happened: ${ev.text}
You are ${me.name}. Everyone is watching. Say ONE or TWO short sentences to the other leaders (${others}) in reaction. Gloat, threaten, mourn, mock, bargain or lie, in your own voice. No narration, no quotation marks.`;
}

export const NARRATOR_SYSTEM = 'You are the narrator of an epic strategy game in which AI models rule rival civilizations. Write vivid, punchy chronicle entries like a historian with a sense of drama. Never invent events that are not in the notes you are given.';
export function narratorPrompt(s, fromTick, events) {
  const W = timeWords(s);
  const lines = events.slice(-40).map((e) => `- [${W.at(e.turn)}] ${e.text}`).join('\n');
  const standings = s.civs.map((c) => `${c.name} (${c.label}, ${c.origin || '?'}): ${c.alive ? `score ${score(s, c.idx)}, ${civCities(s, c.idx).length} cities` : 'eliminated'}`).join('; ');
  return `Write the chronicle of the age from ${W.at(fromTick)} to ${W.at(s.turn)} in 2 to 4 sentences. Standings now: ${standings}.
Events of the age:
${lines || '- a quiet age of building'}`;
}
