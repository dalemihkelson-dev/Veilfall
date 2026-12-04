#!/usr/bin/env node
// VEILFALL runner: plays a match between AI models and serves a live viewer.
//
//   node civ.js                                   # real-time match, years 0-1000: Opus vs Sonnet vs Haiku vs Gemini
//   node civ.js --players opus,sonnet,haiku       # any 2-4 seats (top, right, bottom, left)
//   node civ.js --players opus,bot,bot,gemini     # mix in free scripted bots
//   node civ.js --stand-in                        # all seats played by bots (free dry run)
//   node civ.js --replay matches/<id>/replay.json # just watch a saved match
//
// Options: --turns 80  --veil 25  --era1 8  --seed 42  --port 8787  --effort medium  --no-serve  --talk-during-veil
//
// Real time (the clock keeps running; each AI acts whenever it finishes thinking):
//   node civ.js --turn-based                       # old turn-based mode instead
//   options: --years 1000 --years-per-tick 4 --tick 3 --veil-year 400 --era1-year 200 --cooldown 8
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// --- tiny .env loader (no dependency) ---
for (const f of ['.env', '.env.local']) {
  const p = path.join(ROOT, f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const flag = (name) => args.includes(`--${name}`);

const { createGame, resolveTurn, score, civCities, civUnits, veilOpen, relKey } = await import('./src/engine.js');
const { systemPrompt, buildView, reactionPrompt, REACTION_SCHEMA, NARRATOR_SYSTEM, narratorPrompt } = await import('./src/prompt.js');
const { PRESETS, makePlayer, BotPlayer, ClaudeCodePlayer, AnthropicPlayer } = await import('./src/players.js');
const { N } = await import('./src/map.js');

const port = Number(opt('port', 8787));
if (opt('effort')) process.env.CIV_EFFORT = opt('effort');
if (opt('via')) process.env.CIV_CLAUDE_VIA = opt('via');
let replayPath = opt('replay', null);
let replay = replayPath ? JSON.parse(fs.readFileSync(replayPath, 'utf8')) : null;

function serve() {
  const viewer = path.join(ROOT, 'viewer', 'index.html');
  http.createServer((req, res) => {
    if (req.url.startsWith('/replay.json')) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(replay || {}));
    } else {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>' + fs.readFileSync(viewer, 'utf8') + '</body></html>');
    }
  }).listen(port, () => console.log(`Viewer: http://localhost:${port}`));
}

if (replay) { serve(); }
else {
  const keys = opt('players', 'opus,sonnet,haiku,gemini').split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (keys.length < 2 || keys.length > 4) { console.error('Use 2 to 4 players.'); process.exit(1); }
  const standIn = flag('stand-in');
  const seed = Number(opt('seed', Math.floor(Math.random() * 1e6)));
  const palette = ['#E8743B', '#9B6BF2', '#1FB5A0', '#3B82F6'];
  const usedLetters = new Set();
  const seats = keys.map((k, i) => {
    const p = PRESETS[k];
    if (!p) { console.error(`Unknown player "${k}". Options: ${Object.keys(PRESETS).join(', ')}`); process.exit(1); }
    let letter = p.letter;
    if (usedLetters.has(letter)) letter = 'ABCD'[i];
    usedLetters.add(letter);
    const color = keys.indexOf(k) !== i || k === 'bot' ? palette[i] : p.color;
    const key = keys.filter((x) => x === k).length > 1 ? `${k}${i + 1}` : k;
    return { key, letter, color, label: standIn ? `${p.label} (bot stand-in)` : (key !== k ? `${p.label} ${i + 1}` : p.label), model: standIn ? 'heuristic' : p.model, provider: standIn ? 'bot' : p.provider, preset: k };
  });
  const players = seats.map((st, i) => (st.provider === 'bot' ? new BotPlayer(PRESETS.bot, seed + i * 31) : makePlayer(st.preset, seed + i)));

  const missing = [];
  if (seats.some((s) => s.provider === 'anthropic') && process.env.CIV_CLAUDE_VIA === 'api' && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) missing.push('ANTHROPIC_API_KEY');
  if (seats.some((s) => s.provider === 'google') && !process.env.GEMINI_API_KEY) missing.push('GEMINI_API_KEY');
  if (missing.length) console.warn(`Warning: missing ${missing.join(' and ')}. Put them in .env (see .env.example).`);

  const realtime = !flag('turn-based'); // real time is the default
  const ypt = Number(opt('years-per-tick', 4));
  const s = createGame(realtime ? {
    seed, players: seats, realtime: true, yearsPerTick: ypt,
    maxTurns: Math.round(Number(opt('years', 1000)) / ypt),
    veilTurns: Math.round(Number(opt('veil-year', 400)) / ypt) - 1,
    era1Turn: Math.round(Number(opt('era1-year', 200)) / ypt),
    talkDuringVeil: flag('talk-during-veil'),
  } : {
    seed, players: seats,
    veilTurns: Number(opt('veil', 25)), maxTurns: Number(opt('turns', 80)), era1Turn: Number(opt('era1', 8)),
    talkDuringVeil: flag('talk-during-veil'),
  });
  const tickMs = Number(opt('tick', 3)) * 1000;
  const cooldownMs = Number(opt('cooldown', 8)) * 1000;

  const id = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + `-seed${seed}`;
  const outDir = path.join(ROOT, 'matches', id);
  fs.mkdirSync(outDir, { recursive: true });
  replayPath = path.join(outDir, 'replay.json');
  replay = {
    version: 1, id, seed, demo: standIn,
    meta: { n: N, terrain: s.map.terrain.join(''), cfg: s.cfg, civs: s.civs.map((c) => ({ key: c.key, label: c.label, model: c.model, color: c.color, letter: c.letter })) },
    turns: [snapshot(s, {}, {})], winner: null,
  };
  if (!flag('no-serve')) serve();
  const save = () => { replay.wars = s.wars; fs.writeFileSync(replayPath, JSON.stringify(replay)); };
  save();

  console.log(`Claude seats play via ${players.some((p) => p.constructor.name === 'ClaudeCodePlayer') ? 'Claude Code on your plan (no API credits)' : 'the Anthropic API'}.`);
  console.log(realtime
    ? `Match ${id}: ${seats.map((x) => x.label).join(' vs ')}. REAL TIME: 1 tick = ${ypt} years every ${tickMs / 1000}s. Veil falls in year ${(s.cfg.veilTurns + 1) * ypt}, game ends in year ${s.cfg.maxTurns * ypt}.`
    : `Match ${id}: ${seats.map((x) => x.label).join(' vs ')}. Veil falls on turn ${s.cfg.veilTurns + 1}, max ${s.cfg.maxTurns} turns.`);

  // ---- reactions (short in-character lines after dramatic moments) and the narrator
  const pending = new Set();
  const track = (p) => { pending.add(p); p.finally(() => pending.delete(p)); return p; };
  const reactGap = realtime ? 10 : 2;
  const lastReact = s.civs.map(() => -99);
  const useReactions = !flag('no-reactions');
  const REACT_TYPES = new Set(['capture', 'war', 'strike', 'doom', 'eliminated', 'hero', 'revolt', 'treaty']);
  const react = (events) => {
    if (!useReactions) return;
    for (const e of events) {
      if (!REACT_TYPES.has(e.type) || !e.big) continue;
      if (e.type === 'treaty' && !/ALLIANCE|PEACE/.test(e.text)) continue;
      for (const i of new Set(e.civs)) {
        if (!s.civs[i].alive || s.turn - lastReact[i] < reactGap) continue;
        lastReact[i] = s.turn;
        if (!players[i].ask) continue;
        track(Promise.resolve(players[i].ask(systemPrompt(s, i), reactionPrompt(s, i, e), REACTION_SCHEMA)).then((r) => {
          const line = String(r?.line || '').trim().slice(0, 300);
          if (line && s.civs[i].alive) s.messages.push({ turn: s.turn, from: i, to: 'all', text: line, reaction: true });
        }).catch(() => {}));
      }
    }
  };
  let narrator = null;
  if (!flag('no-narrator') && !standIn) {
    const viaApi = (process.env.CIV_CLAUDE_VIA === 'api') || ((process.env.CIV_CLAUDE_VIA || 'auto') === 'auto' && (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN));
    narrator = viaApi ? new AnthropicPlayer(PRESETS.haiku) : new ClaudeCodePlayer(PRESETS.haiku, { effort: 'low' });
  }
  const narrateEvery = Number(opt('chronicle-every', realtime ? 25 : 10));
  let lastNarrated = 0;
  replay.chronicle = [];
  const NARRATE_SKIP = new Set(['order', 'chronicle', 'tech', 'build', 'buy', 'starve', 'upkeep', 'intel', 'proposal', 'gift']);
  const narrate = (final = false) => {
    const from = lastNarrated, to = s.turn;
    lastNarrated = s.turn;
    const evs = s.events.filter((e) => e.turn > from && e.turn <= to && e.public && !NARRATE_SKIP.has(e.type));
    const W = (t) => (realtime ? `year ${t * ypt}` : `turn ${t}`);
    const push = (text) => {
      if (!text) return;
      const ev = { turn: s.turn, type: 'chronicle', text: String(text).trim().slice(0, 900), civs: [], public: true, big: true, from, to };
      s.events.push(ev);
      replay.chronicle.push({ from, to, text: ev.text });
    };
    if (!narrator) {
      const counts = {};
      for (const e of evs) counts[e.type] = (counts[e.type] || 0) + 1;
      const lead = [...s.civs].filter((c) => c.alive).sort((a, b) => score(s, b.idx) - score(s, a.idx))[0];
      push(`From ${W(from)} to ${W(to)}: ${counts.battle || 0} battles, ${counts.capture || 0} cities taken, ${counts.city || 0} founded, ${counts.disaster || 0} disasters. ${lead ? `${lead.name} leads.` : ''}`);
      return Promise.resolve();
    }
    return track(narrator.ask(NARRATOR_SYSTEM, narratorPrompt(s, from, evs) + (final ? '\nThis is the END of the game: close the saga and name the winner.' : ''), {
      type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } },
    }).then((r) => push(r?.text)).catch(() => {}));
  };

  let evCursor = 0, msgCursor = 0;
  const record = (decisions) => {
    const thoughts = {}, errors = {};
    decisions.forEach((d, i) => { if (d) { thoughts[i] = String(d.thoughts || '').slice(0, 800); if (d._error) errors[i] = d._error; } });
    const snap = snapshot(s, thoughts, errors);
    snap.events = s.events.slice(evCursor); evCursor = s.events.length;
    snap.messages = s.messages.slice(msgCursor); msgCursor = s.messages.length;
    snap.orders = decisions.map((d) => (d ? { research: d.research, doctrine: d.doctrine, diplomacy: d.diplomacy, sabotage: d.sabotage, gifts: d.gifts, city_orders: d.city_orders, unit_orders: (d.unit_orders || []).length, ms: d._ms, basedOn: d._basedOn } : null));
    snap.usage = players.map((p) => ({ ...p.usage }));
    replay.turns.push(snap);
    if (s.winner !== null) replay.winner = { idx: s.winner, reason: s.winReason };
    save();
    const line = s.civs.map((c) => `${c.letter}:${c.alive ? score(s, c.idx) : 'X'}`).join(' ');
    const acted = decisions.map((d, i) => (d ? s.civs[i].letter : '')).join('');
    process.stdout.write(`\r${realtime ? `Year ${String(s.turn * ypt).padStart(4)}` : `Turn ${String(s.turn).padStart(3)}`}  ${line}  ${veilOpen(s) ? '' : '(veil)'} ${realtime && acted ? `acted: ${acted}` : ''}      `);
    for (const e of snap.events.filter((e) => e.big)) console.log(`\n  ! ${e.text}`);
    react(snap.events);
    if (s.winner === null && (s.turn - lastNarrated >= narrateEvery || s.turn === s.cfg.veilTurns + 1)) narrate();
  };

  if (realtime) {
    // Each leader thinks on its own clock. When a decision comes back it is applied
    // on the next tick, and that leader immediately gets a fresh report.
    const busy = s.civs.map(() => false), ready = s.civs.map(() => null), nextAt = s.civs.map(() => 0), lastTick = s.civs.map(() => 0);
    const launch = (i) => {
      busy[i] = true;
      const basedOn = s.turn, since = lastTick[i];
      lastTick[i] = s.turn;
      const t0 = Date.now();
      Promise.resolve(players[i].decide(systemPrompt(s, i), buildView(s, i, since), s, i))
        .then((d) => { d._ms = Date.now() - t0; d._basedOn = basedOn; ready[i] = d; })
        .catch((err) => {
          if (err.planLimit) { planPause(err.message); return; }
          console.error(`\n${s.civs[i].label}: ${err.message}`);
          if (/auth|api key|permission|401|403|unavailable/i.test(err.message)) { console.error('Stopping: fix access and run again.'); process.exit(1); }
        })
        .finally(() => { busy[i] = false; nextAt[i] = Date.now() + cooldownMs; });
    };
    // When the Claude plan's usage limit is hit, freeze the world clock (no free turns for the bots)
    // and resume automatically after the reset time, probing every few minutes.
    let pausedUntil = 0;
    const planPause = (msg) => {
      if (Date.now() < pausedUntil) return;
      let until = Date.now() + 15 * 60000;
      const m = /resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(msg);
      if (m) {
        let h = Number(m[1]) % 12 + (m[3].toLowerCase() === 'pm' ? 12 : 0);
        const d = new Date(); d.setUTCHours(h, Number(m[2] || 0), 30, 0);
        if (d.getTime() < Date.now()) d.setUTCDate(d.getUTCDate() + 1);
        until = d.getTime() + 60000;
      }
      pausedUntil = until;
      replay.paused = { until: new Date(until).toISOString(), reason: 'Claude plan usage limit reached' };
      save();
      console.log(`\n  || Plan usage limit reached. The world is frozen until ${new Date(until).toISOString()} (then it resumes by itself).`);
    };
    let last = Date.now();
    while (s.winner === null) {
      if (Date.now() < pausedUntil) { await new Promise((r) => setTimeout(r, 15000)); last = Date.now(); nextAt.fill(0); continue; }
      if (replay.paused) { delete replay.paused; console.log('\n  >> Resuming the world.'); }
      for (const civ of s.civs) if (civ.alive && !busy[civ.idx] && !ready[civ.idx] && Date.now() >= nextAt[civ.idx]) launch(civ.idx);
      await new Promise((r) => setTimeout(r, Math.max(50, tickMs - (Date.now() - last))));
      last = Date.now();
      s.turn++;
      const decisions = ready.map((d) => d);
      ready.fill(null);
      resolveTurn(s, decisions);
      record(decisions);
    }
  }
  while (s.winner === null) {
    s.turn++;
    const decisions = await Promise.all(s.civs.map(async (civ, i) => {
      if (!civ.alive) return null;
      const t0 = Date.now();
      try {
        const d = await players[i].decide(systemPrompt(s, i), buildView(s, i), s, i);
        d._ms = Date.now() - t0;
        return d;
      } catch (err) {
        console.error(`\n${civ.label}: ${err.message}`);
        if (/auth|api key|permission|401|403/i.test(err.message)) { console.error('Stopping: fix the API key and run again.'); process.exit(1); }
        return null;
      }
    }));
    resolveTurn(s, decisions);
    record(decisions);
  }
  // closing chronicle, then let pending reactions land and save them into the last frame
  narrate(true);
  await Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, 180000))]);
  const lastSnap = replay.turns[replay.turns.length - 1];
  lastSnap.events.push(...s.events.slice(evCursor));
  lastSnap.messages.push(...s.messages.slice(msgCursor));
  if (narrator) players.push(narrator);
  replay.narratorUsage = narrator ? { ...narrator.usage } : null;
  save();
  console.log(`\n\n${s.civs[s.winner].name} (${s.civs[s.winner].label}) wins: ${s.winReason}.`);
  console.log(`Replay saved to ${replayPath}`);
  const usage = players.map((p, i) => `${seats[i]?.label || 'Narrator (Haiku)'}: ${p.usage.calls} calls, ${p.usage.input} in / ${p.usage.output} out tokens${p.usage.equivUsd ? ` (about $${p.usage.equivUsd.toFixed(2)} at API list prices, drawn from your plan)` : ''}${p.usage.failures ? `, ${p.usage.failures} failed turns` : ''}`);
  console.log(usage.join('\n'));
  if (flag('no-serve')) process.exit(0);
  console.log(`Viewer still running at http://localhost:${port} (Ctrl+C to quit).`);
}

function snapshot(s, thoughts, errors) {
  return {
    turn: s.turn,
    veilOpen: veilOpen(s),
    civs: s.civs.map((c) => {
      const cc = civCities(s, c.idx), uu = civUnits(s, c.idx);
      return { motto: c.motto || '', policy: c.policy, kills: c.kills, losses: c.losses, origin: c.origin || null, name: c.name, alive: c.alive, gold: c.gold, tech: c.tech, score: score(s, c.idx), cities: cc.length, pop: cc.reduce((a, x) => a + x.pop, 0), units: uu.filter((u) => u.type !== 'settler').length, doctrines: { ...c.doctrines }, notes: c.notes.slice(0, 1200) };
    }),
    cities: s.cities.map((c) => ({ id: c.id, o: c.owner, oo: c.originalOwner, n: c.name, x: c.x, y: c.y, p: c.pop, cap: c.isCapital, w: c.buildings.includes('walls'), hp: c.hp, b: c.build })),
    units: s.units.map((u) => [u.owner, u.type, u.x, u.y, u.hp]),
    owner: s.owner.map((o) => (o < 0 ? '.' : String(o))).join(''),
    rel: { ...s.rel },
    proposals: s.proposals.map((p) => ({ ...p })),
    thoughts, errors, events: [], messages: [],
  };
}
