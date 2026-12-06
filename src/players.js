// Player back-ends. Every player gets the same system prompt + turn report and
// must return an orders object matching ORDERS_SCHEMA.
import Anthropic from '@anthropic-ai/sdk';
import { spawn } from 'node:child_process';
import { ORDERS_SCHEMA, REACTION_SCHEMA } from './prompt.js';
import { idx, passable, dist, sectorOf, YIELD, N } from './map.js';
import {
  UNITS, civCities, civUnits, canBuild, researchCost, MAX_TECH, relation, veilOpen, doctrineOffer, score,
  wearinessPenaltyPct, wearinessPoints,
} from './engine.js';

export const PRESETS = {
  opus:   { label: 'Claude Opus 5.5',   provider: 'anthropic', model: 'claude-opus-5-5',   color: '#E8743B', letter: 'O' },
  sonnet: { label: 'Claude Sonnet 5.5', provider: 'anthropic', model: 'claude-sonnet-5-5', color: '#9B6BF2', letter: 'S' },
  haiku:  { label: 'Claude Haiku 5.5',  provider: 'anthropic', model: 'claude-haiku-5-5',  color: '#1FB5A0', letter: 'H' },
  gemini: { label: 'Gemini',            provider: 'google',    model: process.env.GEMINI_MODEL || 'gemini-pro-latest', color: '#3B82F6', letter: 'G' },
  bot:    { label: 'Scripted Bot',      provider: 'bot',       model: 'heuristic',         color: '#9CA3AF', letter: 'B' },
};

const EMPTY = { thoughts: '', notes: '', civ_name: '', motto: '', policy: '', doctrine: '', crisis_choice: '', crisis_target: '', city_orders: [], unit_orders: [], research: false, diplomacy: [], messages: [], gifts: [], sabotage: '' };

function extractJson(text) {
  try { return JSON.parse(text); } catch {}
  const m = text.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  return null;
}

// ---------------------------------------------------------------- Anthropic
let anthropicClient;
export class AnthropicPlayer {
  constructor(preset, opts = {}) {
    this.preset = preset;
    this.effort = opts.effort || process.env.CIV_EFFORT || 'medium';
    this.usage = { input: 0, output: 0, cacheRead: 0, calls: 0, failures: 0 };
    this.structured = true;
  }
  async decide(system, view) {
    anthropicClient ??= new Anthropic();
    const base = {
      model: this.preset.model,
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: { effort: this.effort },
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: view }],
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const req = structuredClone(base);
        if (this.structured) req.output_config.format = { type: 'json_schema', schema: ORDERS_SCHEMA };
        else req.messages[0].content += '\n\nRespond with ONLY the JSON object, no other text.';
        const resp = await anthropicClient.messages.create(req);
        this.usage.calls++;
        this.usage.input += resp.usage?.input_tokens || 0;
        this.usage.output += resp.usage?.output_tokens || 0;
        this.usage.cacheRead += resp.usage?.cache_read_input_tokens || 0;
        if (resp.stop_reason === 'refusal') return { ...EMPTY, thoughts: '(declined to act this turn)', _error: 'refusal' };
        const text = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
        const parsed = extractJson(text);
        if (parsed) return { ...EMPTY, ...parsed };
        throw new Error('unparseable reply');
      } catch (err) {
        if (err instanceof Anthropic.BadRequestError && this.structured && /output_config|format|schema/i.test(err.message)) {
          this.structured = false; // fall back to plain JSON prompting
          continue;
        }
        if (err instanceof Anthropic.AuthenticationError) throw err;
        if (attempt === 2) { this.usage.failures++; return { ...EMPTY, _error: String(err.message || err) }; }
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
    return { ...EMPTY };
  }
}

// -------------------------------------------------------- Claude Code (plan)
// Plays through the Claude Code CLI (`claude -p`), so the moves come out of the
// user's Claude subscription instead of API credits. Needs Claude Code installed
// and logged in with a Claude plan.
export class ClaudeCodePlayer {
  constructor(preset, opts = {}) {
    this.preset = preset;
    this.effort = opts.effort || process.env.CIV_EFFORT || 'medium';
    this.usage = { input: 0, output: 0, cacheRead: 0, calls: 0, failures: 0, equivUsd: 0 };
  }
  async ask(system, prompt, schema, effort = 'low') {
    try {
      const r = await this.run(system, prompt, schema, effort);
      this.usage.calls++;
      const u = r.usage || {};
      this.usage.input += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      this.usage.output += u.output_tokens || 0;
      this.usage.equivUsd += r.total_cost_usd || 0;
      return r.structured_output || extractJson(String(r.result || ''));
    } catch { return null; }
  }
  run(system, view, schema = ORDERS_SCHEMA, effort = this.effort) {
    return new Promise((resolve, reject) => {
      const args = ['-p', '--model', this.preset.model, '--effort', effort, '--output-format', 'json',
        '--json-schema', JSON.stringify(schema), '--tools', '', '--no-session-persistence',
        '--system-prompt', system];
      const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '', err = '';
      const timer = setTimeout(() => child.kill(), 10 * 60 * 1000);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        try { resolve(JSON.parse(out)); } catch { reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 300)}`)); }
      });
      child.stdin.end(view);
    });
  }
  async decide(system, view) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await this.run(system, view);
        this.usage.calls++;
        const u = r.usage || {};
        this.usage.input += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
        this.usage.cacheRead += u.cache_read_input_tokens || 0;
        this.usage.output += u.output_tokens || 0;
        this.usage.equivUsd += r.total_cost_usd || 0;
        if (r.is_error) throw new Error(String(r.result || r.api_error_status || 'error'));
        const parsed = r.structured_output || extractJson(String(r.result || ''));
        if (parsed) return { ...EMPTY, ...parsed };
        throw new Error('unparseable reply');
      } catch (err) {
        if (/not logged in|please run \/login|ENOENT/i.test(err.message)) throw new Error(`Claude Code CLI unavailable: ${err.message}`);
        if (/hit your .*limit|usage limit|limit reached|resets \d/i.test(err.message)) { const e2 = new Error(err.message); e2.planLimit = true; throw e2; }
        if (attempt === 2) { this.usage.failures++; return { ...EMPTY, _error: String(err.message || err).slice(0, 300) }; }
        await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      }
    }
    return { ...EMPTY };
  }
}

// Reactions for API-based players: a short, cheap call.
AnthropicPlayer.prototype.ask = async function (system, prompt, schema) {
  try {
    anthropicClient ??= new Anthropic();
    const resp = await anthropicClient.messages.create({
      model: this.preset.model, max_tokens: 4000, thinking: { type: 'adaptive' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      system, messages: [{ role: 'user', content: prompt }],
    });
    this.usage.calls++; this.usage.input += resp.usage?.input_tokens || 0; this.usage.output += resp.usage?.output_tokens || 0;
    return extractJson(resp.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  } catch { return null; }
};

// ------------------------------------------------------------------- Gemini
function toGeminiSchema(s) {
  // Gemini's responseJsonSchema accepts standard JSON Schema; descriptions are fine.
  return s;
}
export class GeminiPlayer {
  constructor(preset) {
    this.preset = preset;
    this.usage = { input: 0, output: 0, cacheRead: 0, calls: 0, failures: 0 };
  }
  async ask(system, prompt, schema) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${this.preset.model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema } }),
      });
      const j = await r.json();
      this.usage.calls++;
      return extractJson((j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join(''));
    } catch { return null; }
  }
  async decide(system, view) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is not set');
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: view }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: toGeminiSchema(ORDERS_SCHEMA), maxOutputTokens: 16000 },
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${this.preset.model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(body),
        });
        const j = await r.json();
        if (!r.ok) {
          if (r.status === 400 && body.generationConfig.responseJsonSchema && /schema/i.test(j.error?.message || '')) {
            delete body.generationConfig.responseJsonSchema; // fall back to plain JSON mode
            body.contents[0].parts[0].text += '\n\nRespond with ONLY a JSON object with the keys: thoughts, notes, civ_name, motto, policy, doctrine, city_orders, unit_orders, research, diplomacy, messages, gifts, sabotage.';
            continue;
          }
          if (r.status === 400 || r.status === 401 || r.status === 403) throw Object.assign(new Error(j.error?.message || r.statusText), { fatal: r.status !== 400 });
          throw new Error(j.error?.message || r.statusText);
        }
        this.usage.calls++;
        this.usage.input += j.usageMetadata?.promptTokenCount || 0;
        this.usage.output += (j.usageMetadata?.candidatesTokenCount || 0) + (j.usageMetadata?.thoughtsTokenCount || 0);
        this.usage.cacheRead += j.usageMetadata?.cachedContentTokenCount || 0;
        const text = (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
        const parsed = extractJson(text);
        if (parsed) return { ...EMPTY, ...parsed };
        throw new Error('unparseable reply');
      } catch (err) {
        if (err.fatal) throw err;
        if (attempt === 2) { this.usage.failures++; return { ...EMPTY, _error: String(err.message || err) }; }
        await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
      }
    }
    return { ...EMPTY };
  }
}

// ----------------------------------------------------------- Scripted bot
// A simple heuristic opponent, used for free test runs and as a sparring partner.
// How a scripted bot reads experimental war weariness. A penalty of 0 (the rule is off) leaves
// every condition and every rng call exactly as it was.
// At a 20% cut, do not open a new war. At 25%, offer peace half the time and accept peace even
// when ahead. A rival at 30% is a slightly easier target. A single war with no conquests settles
// near 20% and still uses the old strength checks; heavier cuts come from extra wars and captured
// cities. Seeking peace any earlier ended those campaigns in a couple of turns.
export const BOT_WEARINESS = {
  holdFire: 20,
  acceptPeace: 25,
  seekPeace: 25,
  seekChance: 0.5,
  softTarget: 30,
  softScale: 0.85,
};

const BOT_LINES = {
  greet: ['Greetings, neighbours. Let our borders stay quiet and our markets loud.', 'The Veil is gone. I offer friendship to any who do not test me.', 'We have watched you through the fog for a long time. Be wise.'],
  threat: ['Your cities look rich. It would be a shame if something happened to them.', 'Withdraw from our border or face the consequences.', 'You are the weakest at this table, and everyone knows it.'],
  ally: ['Join me. Together we can carve up the leader before they carve up us.', 'An alliance would serve us both. The strongest among us grows too fast.'],
  war: ['You were warned. Our armies march.', 'This ends with your capital flying our banner.'],
  peace: ['Enough blood. Let us make peace before someone else profits from our war.'],
};
export class BotPlayer {
  constructor(preset, seed = 1) {
    this.preset = preset;
    this.usage = { input: 0, output: 0, cacheRead: 0, calls: 0, failures: 0 };
    let a = seed * 9973 + 17;
    this.rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    this.aggression = 0.3 + this.rng() * 0.6;
    this.warTarget = null;
  }
  pick(list) { return list[Math.floor(this.rng() * list.length)]; }
  async ask(_system, prompt) {
    if (/captured|CAPTURED/.test(prompt)) return { line: this.pick(['This is only the beginning.', 'Your walls were paper.', 'You will pay for every stone.']) };
    if (/BETRAYAL|WAR/.test(prompt)) return { line: this.pick(['So be it. Steel answers steel.', 'Traitors die twice: once in battle, once in memory.']) };
    return { line: this.pick(['The heavens favour the bold.', 'We will remember this.', 'Let them come.']) };
  }

  decide(_system, _view, s, me) {
    const civ = s.civs[me];
    const o = structuredClone(EMPTY);
    const cities = civCities(s, me);
    const units = civUnits(s, me);
    const settlers = units.filter((u) => u.type === 'settler');
    const hero = units.find((u) => u.type === 'hero');
    const military = units.filter((u) => u.type !== 'settler' && u.type !== 'hero' && u.type !== 'rocket');
    const capital = cities.find((c) => c.isCapital && c.originalOwner === me) || cities[0];
    if (hero && capital && (hero.x !== capital.x || hero.y !== capital.y)) o.unit_orders.push({ unit_id: hero.id, action: 'move', x: capital.x, y: capital.y, name: '' });
    const open = veilOpen(s);
    const thoughts = [];
    if (!civ.named) { o.civ_name = ['The Ember Dominion', 'The Violet Concord', 'The Tidebound Realm', 'The Azure Compact'][me % 4]; o.motto = ['Ash before surrender', 'Many voices, one blade', 'The tide always returns', 'Order is eternal'][me % 4]; }
    const atWar = s.civs.some((c) => c.idx !== me && c.alive && s.rel[me < c.idx ? `${me}-${c.idx}` : `${c.idx}-${me}`] === 'war');
    const want = atWar ? 'war_economy' : (veilOpen(s) ? 'balanced' : (this.aggression > 0.5 ? 'high_tax' : 'low_tax'));
    if (civ.policy !== want) o.policy = want;
    const offer = doctrineOffer(s, civ);
    if (!civ.origin) o.doctrine = this.pick(['humans', 'orcs', 'elves', 'dwarves']);
    else if (offer === 1) o.doctrine = this.pick(['growth', 'strength', 'knowledge']);
    if (civ.origin && offer === 2) o.doctrine = this.aggression > 0.6 ? 'conquest' : this.pick(['diplomacy', 'subterfuge']);

    // crises
    const others0 = s.civs.filter((c) => c.alive && c.idx !== me);
    const leader0 = [...others0].sort((a, b) => score(s, b.idx) - score(s, a.idx))[0];
    if (leader0) {
      o.crisis_choice = this.pick(['tornadoes', 'quake', 'meteors', 'none', 'alliance', 'war', 'neutral']);
      o.crisis_target = (o.crisis_choice === 'alliance' ? this.pick(others0) : leader0).key;
    }

    // research
    if (civ.tech < MAX_TECH && civ.gold >= researchCost(civ) + 10) o.research = true;

    // city builds
    const bestMil = ['knight', 'swordsman', 'horseman', 'archer', 'warrior'].find((t) => civ.tech >= UNITS[t].tech);
    const targetCities = open ? 7 : 5;
    const wantMil = Math.ceil(cities.length * (open ? 2.2 + this.aggression : 1.2));
    for (const c of cities) {
      let build = c.build;
      const pendingSettlers = settlers.length + cities.filter((x) => x.build === 'settler').length;
      if (c.pop >= 3 && cities.length + pendingSettlers < targetCities && !c.build.startsWith('settler') && pendingSettlers < 2) build = 'settler';
      else if (military.length < wantMil) build = this.warTarget !== null && civ.tech >= 2 && this.rng() < 0.3 ? 'catapult' : bestMil;
      else build = ['granary', 'workshop', 'market', 'walls'].find((b) => canBuild(s, civ, c, b)) || bestMil;
      const buy = civ.gold > (this.warTarget !== null ? 120 : 250) && !o.research;
      if (build !== c.build || buy) o.city_orders.push({ city_id: c.id, build, buy });
    }

    // settlers
    for (const u of settlers) {
      const spot = this.bestSpot(s, me, u);
      if (!spot) continue;
      if (spot[0] === u.x && spot[1] === u.y) o.unit_orders.push({ unit_id: u.id, action: 'found_city', x: u.x, y: u.y, name: '' });
      else if (!u.target || u.target[0] !== spot[0] || u.target[1] !== spot[1]) o.unit_orders.push({ unit_id: u.id, action: 'move', x: spot[0], y: spot[1], name: '' });
    }

    // diplomacy & war
    if (open) {
      const others = s.civs.filter((c) => c.alive && c.idx !== me);
      if (!this.greeted) { this.greeted = true; o.messages.push({ to: 'all', text: this.pick(BOT_LINES.greet) }); }
      const atWar = others.filter((c) => relation(s, me, c.idx) === 'war');
      const myStr = military.reduce((a, u) => a + UNITS[u.type].str, 0) * (1 + 0.12 * civ.tech);
      const strOf = (i) => civUnits(s, i).reduce((a, u) => a + UNITS[u.type].str, 0) * (1 + 0.12 * s.civs[i].tech);
      const myPenalty = wearinessPenaltyPct(s, civ);
      if (this.warTarget !== null && (!s.civs[this.warTarget].alive || relation(s, me, this.warTarget) !== 'war')) this.warTarget = null;
      if (!atWar.length && s.turn > s.cfg.veilTurns + 3) {
        const weakest = others.filter((c) => relation(s, me, c.idx) !== 'alliance').sort((a, b) => strOf(a.idx) - strOf(b.idx))[0];
        const soft = weakest && wearinessPenaltyPct(s, weakest) >= BOT_WEARINESS.softTarget ? BOT_WEARINESS.softScale : 1;
        // myPenalty < holdFire is true whenever the rule is off, and soft is 1, so the rng call stays put.
        if (weakest && myPenalty < BOT_WEARINESS.holdFire && myStr > strOf(weakest.idx) * (1.6 - this.aggression * 0.6) * soft && this.rng() < this.aggression * 0.35) {
          o.diplomacy.push({ action: 'declare_war', target: weakest.key });
          o.messages.push({ to: weakest.key, text: this.pick(BOT_LINES.war) });
          this.warTarget = weakest.idx;
          thoughts.push(`${weakest.name} is weak. We march.`);
        } else if (weakest && this.rng() < 0.15) {
          o.messages.push({ to: weakest.key, text: this.pick(BOT_LINES.threat) });
        }
      }
      if (atWar.length && this.warTarget === null) this.warTarget = atWar[0].idx;
      for (const p of s.proposals.filter((p) => p.to === me)) {
        if (p.type === 'peace' && (myStr < strOf(p.from) || this.rng() < 0.3 || myPenalty >= BOT_WEARINESS.acceptPeace)) {
          o.diplomacy.push({ action: 'propose_peace', target: s.civs[p.from].key });
          o.messages.push({ to: s.civs[p.from].key, text: this.pick(BOT_LINES.peace) });
        }
        if (p.type === 'alliance' && this.warTarget !== p.from && this.rng() < 0.6) o.diplomacy.push({ action: 'propose_alliance', target: s.civs[p.from].key });
      }
      const tired = myPenalty >= BOT_WEARINESS.seekPeace;
      if (atWar.length && (myStr < strOf(atWar[0].idx) * 0.7 || tired) && this.rng() < (tired ? BOT_WEARINESS.seekChance : 0.3)) {
        for (const foe of (tired ? atWar : [atWar[0]])) {
          if (!o.diplomacy.some((d) => d.action === 'propose_peace' && d.target === foe.key)) {
            o.diplomacy.push({ action: 'propose_peace', target: foe.key });
          }
        }
        if (tired) thoughts.push(`Weariness is cutting our production and gold by ${myPenalty}%. We should make peace.`);
      }
      const leader = others.sort((a, b) => score(s, b.idx) - score(s, a.idx))[0];
      const friend = others.find((c) => c !== leader && relation(s, me, c.idx) === 'peace');
      if (leader && friend && score(s, leader.idx) > score(s, me) * 1.2 && this.rng() < 0.12) {
        o.diplomacy.push({ action: 'propose_alliance', target: friend.key });
        o.messages.push({ to: friend.key, text: this.pick(BOT_LINES.ally) });
      }
      if (civ.sabotageCooldown === 0 && civ.gold > 80 && leader && this.rng() < 0.2) o.sabotage = leader.tech > civ.tech && this.rng() < 0.5 ? `steal:${leader.key}` : leader.key;
    }

    // military: garrison each city, the rest attack the war target
    const garrisoned = new Set();
    for (const c of cities) {
      const g = military.filter((u) => !garrisoned.has(u)).sort((a, b) => dist(a.x, a.y, c.x, c.y) - dist(b.x, b.y, c.x, c.y))[0];
      if (!g) break;
      garrisoned.add(g);
      if (g.x !== c.x || g.y !== c.y) o.unit_orders.push({ unit_id: g.id, action: 'move', x: c.x, y: c.y, name: '' });
    }
    const free = military.filter((u) => !garrisoned.has(u));
    if (this.warTarget !== null) {
      const enemyCities = civCities(s, this.warTarget);
      for (const u of free) {
        const tgt = enemyCities.sort((a, b) => dist(a.x, a.y, u.x, u.y) - dist(b.x, b.y, u.x, u.y))[0];
        if (tgt) o.unit_orders.push({ unit_id: u.id, action: 'move', x: tgt.x, y: tgt.y, name: '' });
      }
      thoughts.push(`Our armies press on toward ${s.civs[this.warTarget].name}.`);
    } else {
      for (const u of free) {
        if (u.target) continue;
        const c = cities[Math.floor(this.rng() * cities.length)];
        const x = c.x + Math.round((this.rng() - 0.5) * 4), y = c.y + Math.round((this.rng() - 0.5) * 4);
        o.unit_orders.push({ unit_id: u.id, action: 'move', x, y, name: '' });
      }
    }
    if (!thoughts.length) thoughts.push(open ? 'We watch our neighbours and keep our blades sharp.' : 'Behind the Veil we grow, and we wait.');
    o.thoughts = thoughts.join(' ');
    o.notes = `aggression ${this.aggression.toFixed(2)}; war target ${this.warTarget ?? 'none'}`;
    if (s.cfg.warWeariness) o.notes += `; weariness ${wearinessPoints(civ)} (-${wearinessPenaltyPct(s, civ)}%)`;
    return o;
  }

  bestSpot(s, me, u) {
    let best = null, bestScore = -1;
    const open = veilOpen(s);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      if (!passable(s.map.terrain[i])) continue;
      const sec = sectorOf(x, y);
      if (sec !== me && !(open && sec === -1)) continue;
      if (s.owner[i] !== -1 && s.owner[i] !== me) continue;
      if (s.cities.some((c) => dist(c.x, c.y, x, y) < 3)) continue;
      let sc = 0;
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
        const t = s.map.terrain[idx(Math.min(N - 1, Math.max(0, x + ox)), Math.min(N - 1, Math.max(0, y + oy)))];
        const [f, p, g] = YIELD[t]; sc += f * 1.3 + p + g;
      }
      sc -= dist(x, y, u.x, u.y) * 1.5;
      if (sc > bestScore) { bestScore = sc; best = [x, y]; }
    }
    return best;
  }
}

export function makePlayer(key, seed) {
  const preset = PRESETS[key];
  if (!preset) throw new Error(`Unknown player "${key}". Use one of: ${Object.keys(PRESETS).join(', ')}`);
  if (preset.provider === 'anthropic') {
    const via = (process.env.CIV_CLAUDE_VIA || 'auto').toLowerCase();
    const hasKey = process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN;
    if (via === 'cli' || (via === 'auto' && !hasKey)) return new ClaudeCodePlayer(preset);
    return new AnthropicPlayer(preset);
  }
  if (preset.provider === 'google') return new GeminiPlayer(preset);
  return new BotPlayer(preset, seed);
}
