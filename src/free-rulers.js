// Personality layer for zero-cost play.
// Orders still come from the scripted bot. This file only replaces the voice
// (name, motto, doctrine bias, temper, diplomacy lines, reactions, chronicle).
// No network, no model, no new dependency.
import { doctrineOffer, relation, score } from './engine.js';
import { BotPlayer, PRESETS } from './players.js';

export const PERSONALITIES = [
  {
    id: 'ember',
    key: 'ember',
    label: 'Ember Queen',
    letter: 'E',
    color: '#E8743B',
    name: 'The Ember Dominion',
    motto: 'Ash before surrender',
    origin: 'orcs',
    doctrine1: 'growth',
    doctrine2: 'conquest',
    aggression: 0.33,
    sated: true,
    leadRatio: 1,
    earlyTaxUntil: 20,
    token: 'ash',
  },
  {
    id: 'concord',
    key: 'concord',
    label: 'Concord Speaker',
    letter: 'V',
    color: '#9B6BF2',
    name: 'The Violet Concord',
    motto: 'Many voices, one blade',
    origin: 'elves',
    doctrine1: 'strength',
    doctrine2: 'diplomacy',
    aggression: 0.52,
    token: 'council',
  },
  {
    id: 'tide',
    key: 'tide',
    label: 'Tide Speaker',
    letter: 'T',
    color: '#1FB5A0',
    name: 'The Tidebound Realm',
    motto: 'The tide always returns',
    origin: 'humans',
    doctrine1: 'strength',
    doctrine2: 'subterfuge',
    aggression: 0.48,
    leadBump: 0.22,
    token: 'tide',
  },
  {
    id: 'compact',
    key: 'compact',
    label: 'Compact Warden',
    letter: 'C',
    color: '#3B82F6',
    name: 'The Azure Compact',
    motto: 'Order is eternal',
    origin: 'dwarves',
    doctrine1: 'growth',
    doctrine2: 'diplomacy',
    aggression: 0.4,
    token: 'ledger',
  },
];

const LINES = {
  ember: {
    greet: ['The Veil burns away. Neighbours, the Ember Dominion does not share a border gently.'],
    threat: ['{who}, your walls look thin. Ash is patient, and so are we.'],
    war: ['{who}, you were warned. The Ember Dominion marches, and we do not march home empty.'],
    peace: ['{who}, enough ash for one age. We offer peace while we still have cities to burn later.'],
    ally: ['{who}, stand with the Ember Dominion. Together we put the leader to the torch.'],
    talk: ['{who}, speak plainly. The throne has no patience for riddles.'],
  },
  concord: {
    greet: ['The Concord greets you. Many voices sit at our council, and every one of them carries a blade.'],
    threat: ['{who}, the council has counted your cities. The number does not comfort you.'],
    war: ['{who}, the Concord votes for war. Our blade is the minutes of that council.'],
    peace: ['{who}, the council prefers a treaty to a grave. Peace, if you will sign it.'],
    ally: ['{who}, take a seat at the council. An alliance serves us both while a greater realm still stands.'],
    talk: ['{who}, the Concord heard you. We answer in one voice.'],
  },
  tide: {
    greet: ['The tide is in. We have watched you from the deep, and the deep remembers.'],
    threat: ['{who}, every debt comes back with the tide. Yours is coming in.'],
    war: ['{who}, the tide turns to war. We will be on your shore before you finish counting ships.'],
    peace: ['{who}, let the water go still. Peace, before the tide takes us both.'],
    ally: ['{who}, two currents run stronger than one. Ally with us, and the tide drowns the leader\'s harbours.'],
    talk: ['{who}, we speak softly. The tide still cuts stone.'],
  },
  compact: {
    greet: ['The Compact opens its ledger. Neighbours, order is cheaper than war. For now.'],
    threat: ['{who}, clause one: your border. Clause two: our patience. The ledger shows both running short.'],
    war: ['{who}, the Compact strikes the peace from the ledger. War is now the law between us.'],
    peace: ['{who}, we propose peace in writing. Sign the ledger, and the killing stops being policy.'],
    ally: ['{who}, an alliance is a contract in the ledger. We will keep it until it stops paying.'],
    talk: ['{who}, your message is entered in the ledger. You will have our answer in order.'],
  },
};

const REACT = {
  ember: {
    capture: ['Ash on their stones. The Ember Dominion is only getting warm.'],
    betrayal: ['Oaths burn. Ash does not. Steel answers the traitor.'],
    general: ['The heavens can throw what they like. The throne is still hot, and so is the ash.'],
  },
  concord: {
    capture: ['The council notes a city changed hands. We intend to note another.'],
    betrayal: ['You broke the council table. The blade was always the other side of the bargain.'],
    general: ['The Concord will remember who stood in council, and who flinched.'],
  },
  tide: {
    capture: ['The tide took what it was owed. The shore belongs to us now.'],
    betrayal: ['You lied to the tide. The tide keeps that debt.'],
    general: ['Currents shift. The tide does not apologise.'],
  },
  compact: {
    capture: ['Entered in the ledger: one city, seized under the laws of war.'],
    betrayal: ['The contract is void. The ledger\'s remedy is steel.'],
    general: ['The ledger records this. Nothing the heavens do is off the books.'],
  },
};

const THOUGHT_WAR = {
  ember: 'We march on {who}. Let the ash fall where it must.',
  concord: 'The council has voted. {who} is the enemy, and the blade is unsheathed.',
  tide: 'The tide runs toward {who}. We do not row against it.',
  compact: 'The ledger names {who} as the opposing party. War is the entry.',
};

const THOUGHT_VEIL = {
  ember: ['Behind the Veil the forges stay hot. Ash later. Growth now.', 'We stack spears where the Veil cannot see them.'],
  concord: ['The council builds while the Veil holds. A full table is a quiet threat.', 'Let the other realms wonder what the council is growing.'],
  tide: ['Under the Veil we gather, the way a tide gathers. They will feel it when it turns.', 'Quiet water is not empty water. We study, and we wait.'],
  compact: ['The ledger of these years is grain, stone and walls. War is a later clause.', 'Order first. The Compact does not open the books until the Veil falls.'],
};

const THOUGHT_OPEN = {
  ember: ['The border is open. Anyone fat and slow is fuel.', 'We keep the blades sharp and the granaries mean.'],
  concord: ['The council watches the score, not the slogans.', 'Friendship is a tool. The council does not forget which way it cuts.'],
  tide: ['Channels are open. We listen for the debt that will pull someone under.', 'The tide can wait one more turn. Waiting is also a weapon.'],
  compact: ['Borders open. The Compact prefers a contract to a gamble, until the numbers say otherwise.', 'Every neighbour is a line in the ledger. We read before we strike.'],
};

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function pick(bank, salt) {
  return bank[hash(salt) % bank.length];
}

function whoName(s, key) {
  if (!key || key === 'all') return 'neighbours';
  return s.civs.find((c) => c.key === key)?.name || key;
}

function kindOf(msg, orders) {
  const dip = orders.diplomacy || [];
  if (msg.to === 'all') return 'greet';
  if (dip.some((d) => d.action === 'declare_war' && d.target === msg.to)) return 'war';
  if (dip.some((d) => d.action === 'propose_peace' && d.target === msg.to)) return 'peace';
  if (dip.some((d) => d.action === 'propose_alliance' && d.target === msg.to)) return 'ally';
  if (dip.some((d) => d.target === msg.to)) return 'talk';
  return 'threat';
}

function voiceMessages(personality, orders, s) {
  const bank = LINES[personality.id];
  return (orders.messages || []).map((msg, i) => {
    const kind = kindOf(msg, orders);
    const text = pick(bank[kind] || bank.talk, `${personality.id}|${kind}|${s.turn}|${msg.to}|${i}`);
    return { to: msg.to, text: text.replaceAll('{who}', whoName(s, msg.to)) };
  });
}

function voiceThoughts(personality, orders, s, me) {
  const war = (orders.diplomacy || []).find((d) => d.action === 'declare_war');
  if (war) return THOUGHT_WAR[personality.id].replaceAll('{who}', whoName(s, war.target));
  const open = s.turn > s.cfg.veilTurns;
  const bank = open ? THOUGHT_OPEN[personality.id] : THOUGHT_VEIL[personality.id];
  return pick(bank, `${personality.id}|${open ? 'open' : 'veil'}|${s.turn}|${me}`);
}

export function reactionLine(personality, prompt) {
  const text = String(prompt || '');
  let kind = 'general';
  if (/captured|CAPTURED/i.test(text)) kind = 'capture';
  else if (/BETRAYAL|\bWAR\b/.test(text)) kind = 'betrayal';
  return pick(REACT[personality.id][kind], `${personality.id}|react|${kind}|${text}`);
}

const PROMISE = /peace|alliance|\bally\b/i;

// A rival who promised peace or an alliance in a message, then declared war on us,
// is not offered that deal again. The check reads message text. It does not touch the bot's rng.
export function grudgesFromMessages(s, me) {
  const burned = new Set();
  const meName = s.civs[me].name;
  for (const e of s.events) {
    if (e.type !== 'war' || !e.civs?.includes(me) || !e.text.includes(meName)) continue;
    const declarer = s.civs.find((c) => c.idx !== me && (e.text.startsWith(c.name) || e.text.startsWith(`BETRAYAL! ${c.name}`)));
    if (!declarer) continue;
    const promised = s.messages.some((m) => m.from === declarer.idx && (m.to === me || m.to === 'all') && (e.turn == null || m.turn <= e.turn) && PROMISE.test(m.text));
    if (promised) burned.add(declarer.idx);
  }
  return burned;
}

function temperFor(personality, s, me) {
  let agg = personality.aggression;
  if (s.turn > s.cfg.veilTurns) {
    const mine = score(s, me);
    const rivals = s.civs.filter((c) => c.alive && c.idx !== me);
    const best = rivals.reduce((hi, c) => Math.max(hi, score(s, c.idx)), 0);
    if (personality.leadBump && mine > best) agg += personality.leadBump;
    // A conqueror who is already clearly ahead stops picking new wars. A council that is ahead does the opposite.
    const leadRatio = personality.leadRatio ?? 1.15;
    if (personality.leadCap != null && best > 0 && mine > best * leadRatio) agg = Math.min(agg, personality.leadCap);
    if (personality.trailCap != null && best > mine * 1.25) agg = Math.min(agg, personality.trailCap);
  }
  return Math.max(0.05, Math.min(0.9, agg));
}

export class FreeRuler extends BotPlayer {
  constructor(personality, seed = 1) {
    super(PRESETS.bot, seed);
    this.personality = personality;
    this.aggression = personality.aggression;
    this.usage = { input: 0, output: 0, cacheRead: 0, calls: 0, failures: 0 };
  }

  decide(system, view, s, me) {
    const p = this.personality;
    this.aggression = temperFor(p, s, me);
    const orders = super.decide(system, view, s, me);
    const civ = s.civs[me];
    const atWarNow = s.civs.some((c) => c.idx !== me && c.alive && relation(s, me, c.idx) === 'war');
    if (p.earlyTaxUntil && s.turn <= p.earlyTaxUntil && !atWarNow) orders.policy = civ.policy === 'high_tax' ? '' : 'high_tax';
    if (p.sated && s.turn > s.cfg.veilTurns) {
      const mine = score(s, me);
      const bestOther = s.civs.filter((c) => c.alive && c.idx !== me).reduce((hi, c) => Math.max(hi, score(s, c.idx)), 0);
      if (bestOther > 0 && mine > bestOther * (p.leadRatio ?? 1.1)) {
        orders.diplomacy = (orders.diplomacy || []).filter((d) => d.action !== 'declare_war');
        for (const other of s.civs) {
          if (other.idx === me || !other.alive || relation(s, me, other.idx) !== 'war') continue;
          if (!(orders.diplomacy || []).some((d) => d.action === 'propose_peace' && d.target === other.key)) {
            orders.diplomacy.push({ action: 'propose_peace', target: other.key });
          }
        }
      }
    }
    const burned = grudgesFromMessages(s, me);
    if (burned.size) {
      orders.diplomacy = (orders.diplomacy || []).filter((d) => {
        if (d.action !== 'propose_peace' && d.action !== 'propose_alliance') return true;
        const who = s.civs.find((c) => c.key === d.target);
        return !(who && burned.has(who.idx));
      });
    }
    if (!civ.named) {
      orders.civ_name = p.name;
      orders.motto = p.motto;
    }
    if (!civ.origin) orders.doctrine = p.origin;
    else {
      const offer = doctrineOffer(s, civ);
      if (offer === 1) orders.doctrine = p.doctrine1;
      if (offer === 2) orders.doctrine = p.doctrine2;
    }
    orders.messages = voiceMessages(p, orders, s);
    orders.thoughts = voiceThoughts(p, orders, s, me);
    orders.notes = `voice ${p.id}; ${orders.notes}`;
    return orders;
  }

  async ask(_system, prompt) {
    return { line: reactionLine(this.personality, prompt) };
  }
}

export function seatForPersonality(personality) {
  return {
    key: personality.key,
    letter: personality.letter,
    color: personality.color,
    label: personality.label,
    model: 'personality',
    provider: 'bot',
    preset: 'bot',
  };
}

// Chronicle from events the engine already logged. Counts and short quotes only,
// so a quiet age cannot grow a battle that did not happen.
export function writeChronicle(s, fromTick, events, final = false) {
  const rt = !!s.cfg.realtime;
  const y = s.cfg.yearsPerTick || 1;
  const when = (t) => (rt ? `year ${t * y}` : `turn ${t}`);
  const n = (type) => events.filter((e) => e.type === type).length;
  const bits = [];
  const add = (count, one, many) => { if (count) bits.push(count === 1 ? one : `${count} ${many}`); };
  add(n('war'), '1 declaration of war', 'declarations of war');
  add(n('capture'), '1 city taken', 'cities taken');
  add(n('treaty'), '1 treaty', 'treaties');
  add(n('strike'), '1 strike from the heavens', 'strikes from the heavens');
  add(n('doom'), '1 doomsday rocket', 'doomsday rockets');
  add(n('disaster'), '1 disaster', 'disasters');
  add(n('revolt'), '1 revolt', 'revolts');
  add(n('eliminated'), '1 realm eliminated', 'realms eliminated');
  add(n('hero'), '1 champion fallen', 'champions fallen');
  const alive = s.civs.filter((c) => c.alive).sort((a, b) => score(s, b.idx) - score(s, a.idx));
  const head = `From ${when(fromTick)} to ${when(s.turn)}: ${bits.length ? bits.join(', ') : 'a quiet age of building'}.`;
  const lead = alive[0] ? `${alive[0].name} leads.` : '';
  const quotes = events.filter((e) => e.text && (e.big || e.type === 'war' || e.type === 'capture' || e.type === 'treaty')).slice(0, 2).map((e) => e.text);
  const close = final
    ? (s.winner !== null && s.civs[s.winner] ? `${s.civs[s.winner].name} wins: ${s.winReason}.` : 'The chronicle closes on this age.')
    : '';
  return [head, lead, ...quotes, close].filter(Boolean).join(' ').slice(0, 900);
}
