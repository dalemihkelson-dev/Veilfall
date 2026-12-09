#!/usr/bin/env node
// VEILFALL runner: plays a match between AI models and serves a live viewer.
//
//   node civ.js                                   # real-time match with four local bots
//   node civ.js --players opus,sonnet,haiku       # any 2-4 seats (top, right, bottom, left)
//   node civ.js --players opus,bot,bot,gemini     # mix in free scripted bots
//   node civ.js --stand-in                        # all seats played by bots (free dry run)
//   node civ.js --rulers free                     # scripted orders, distinct personality text, $0
//   node civ.js --rulers local                    # optional loopback model (Ollama / llama.cpp), $0
//   node civ.js --replay matches/<id>/replay.json # just watch a saved match
//
// Options: --bots-only (refuse any non-bot seat)  --no-save (don't write matches/)  --turns 80  --veil 25  --era1 8  --seed 42  --port 8787  --effort medium  --no-serve  --talk-during-veil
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
const opt = (name, def) => {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`) || args.some((a) => a.startsWith(`--${name}=`));

const { score, veilOpen } = await import('./src/engine.js');
const { runMatch, FatalPlayerError } = await import('./src/match.js');
const { systemPrompt, buildView, reactionPrompt, REACTION_SCHEMA, NARRATOR_SYSTEM, narratorPrompt } = await import('./src/prompt.js');
const { PRESETS, makePlayer, BotPlayer, ClaudeCodePlayer, AnthropicPlayer } = await import('./src/players.js');
const { PERSONALITIES, FreeRuler, seatForPersonality, writeChronicle } = await import('./src/free-rulers.js');
const { LocalModelPlayer, assertLoopback } = await import('./src/local-model.js');

const port = Number(opt('port', 8787));
if (opt('effort')) process.env.CIV_EFFORT = opt('effort');
if (opt('via')) process.env.CIV_CLAUDE_VIA = opt('via');
let replayPath = opt('replay', null);
let replay = replayPath ? JSON.parse(fs.readFileSync(replayPath, 'utf8')) : null;

// Optional settlement art (viewer only, no gameplay effect). Keys must match FACTION_ART in viewer/index.html.
const ART_KEYS = ['golden-sun'];
const ART_FILES = new Map(['art/settlements/sun-tier1.webp', 'art/settlements/sun-tier3.webp'].map((f) => ['/' + f, f]));

function serve() {
  const viewer = path.join(ROOT, 'viewer', 'index.html');
  http.createServer((req, res) => {
    const artFile = ART_FILES.get(req.url.split('?')[0]);
    if (artFile) {
      // fixed allow-list of local sprite files; anything else falls through to the viewer page
      fs.readFile(path.join(ROOT, 'viewer', artFile), (err, buf) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'max-age=3600' });
        res.end(buf);
      });
    } else if (req.url.startsWith('/replay.json')) {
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
  // Standard match is four local bots. Paid seats are opt-in via --players.
  const rulersMode = String(opt('rulers', 'paid') || 'paid').toLowerCase();
  if (!['paid', 'free', 'local'].includes(rulersMode)) { console.error('--rulers must be paid, free, or local.'); process.exit(1); }
  const keys = opt('players', 'bot,bot,bot,bot').split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
  const standIn = flag('stand-in');
  const seed = Number(opt('seed', Math.floor(Math.random() * 1e6)));
  let localUrl = '';
  let localModelName = '';
  if (rulersMode === 'local') {
    localUrl = opt('local-url', process.env.VEILFALL_LOCAL_URL || 'http://127.0.0.1:11434/v1');
    localModelName = opt('local-model', process.env.VEILFALL_LOCAL_MODEL || 'local');
    try { assertLoopback(localUrl); } catch (err) { console.error(err.message); process.exit(1); }
  }
  const palette = ['#E8743B', '#9B6BF2', '#1FB5A0', '#3B82F6'];
  const usedLetters = new Set();
  let seats;
  if (rulersMode === 'free' || rulersMode === 'local') {
    const n = args.some((a) => a === '--players' || a.startsWith('--players=')) ? keys.length : 4;
    if (n < 2 || n > 4) { console.error('Use 2 to 4 players.'); process.exit(1); }
    if (rulersMode === 'free') {
      seats = PERSONALITIES.slice(0, n).map((p) => seatForPersonality(p));
    } else {
      seats = Array.from({ length: n }, (_, i) => ({
        key: n > 1 && i ? `local${i + 1}` : 'local',
        letter: 'ABCD'[i], color: palette[i], label: `Local model ${i + 1}`,
        model: localModelName, provider: 'local', preset: 'local',
      }));
    }
  } else {
    if (keys.length < 2 || keys.length > 4) { console.error('Use 2 to 4 players.'); process.exit(1); }
    seats = keys.map((k, i) => {
      const p = PRESETS[k];
      if (!p) { console.error(`Unknown player "${k}". Options: ${Object.keys(PRESETS).join(', ')}`); process.exit(1); }
      let letter = p.letter;
      if (usedLetters.has(letter)) letter = 'ABCD'[i];
      usedLetters.add(letter);
      const color = keys.indexOf(k) !== i || k === 'bot' ? palette[i] : p.color;
      const key = keys.filter((x) => x === k).length > 1 ? `${k}${i + 1}` : k;
      return { key, letter, color, label: standIn ? `${p.label} (bot stand-in)` : (key !== k ? `${p.label} ${i + 1}` : p.label), model: standIn ? 'heuristic' : p.model, provider: standIn ? 'bot' : p.provider, preset: k };
    });
  }
  if (flag('bots-only')) {
    const humans = seats.filter((st) => st.provider !== 'bot').map((st) => st.label);
    if (humans.length) { console.error(`--bots-only: refusing to start, these seats are not bots: ${humans.join(', ')}. Use --players bot,bot,... or --stand-in.`); process.exit(1); }
  }
  const allBots = seats.every((st) => st.provider === 'bot');
  // --art bot2=golden-sun,opus=golden-sun : explicit per-seat art mapping by player key (stored in the replay)
  for (const pair of String(opt('art', '')).split(',').map((x) => x.trim()).filter(Boolean)) {
    const [k, art] = pair.split('=').map((x) => x.trim().toLowerCase());
    const seat = seats.find((st) => st.key === k);
    if (!seat || !ART_KEYS.includes(art)) { console.error(`--art: "${pair}" needs a player key (${seats.map((st) => st.key).join(', ')}) and an art key (${ART_KEYS.join(', ')}).`); process.exit(1); }
    seat.art = art;
  }
  const players = seats.map((st, i) => {
    if (rulersMode === 'free') return new FreeRuler(PERSONALITIES[i], seed + i * 31);
    if (rulersMode === 'local') return new LocalModelPlayer(st, { baseUrl: localUrl, model: localModelName });
    return st.provider === 'bot' ? new BotPlayer(PRESETS.bot, seed + i * 31) : makePlayer(st.preset, seed + i);
  });

  const missing = [];
  if (seats.some((s) => s.provider === 'anthropic') && process.env.CIV_CLAUDE_VIA === 'api' && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) missing.push('ANTHROPIC_API_KEY');
  if (seats.some((s) => s.provider === 'google') && !process.env.GEMINI_API_KEY) missing.push('GEMINI_API_KEY');
  if (missing.length) console.warn(`Warning: missing ${missing.join(' and ')}. Put them in .env (see .env.example).`);

  const realtime = !flag('turn-based'); // real time is the default
  const ypt = Number(opt('years-per-tick', 4));
  const cfg = realtime ? {
    seed, players: seats, realtime: true, yearsPerTick: ypt,
    maxTurns: Math.round(Number(opt('years', 1000)) / ypt),
    veilTurns: Math.round(Number(opt('veil-year', 400)) / ypt) - 1,
    era1Turn: Math.round(Number(opt('era1-year', 200)) / ypt),
    talkDuringVeil: flag('talk-during-veil'),
  } : {
    seed, players: seats,
    veilTurns: Number(opt('veil', 25)), maxTurns: Number(opt('turns', 80)), era1Turn: Number(opt('era1', 8)),
    talkDuringVeil: flag('talk-during-veil'),
  };
  const tickMs = Number(opt('tick', 3)) * 1000;
  const cooldownMs = Number(opt('cooldown', 8)) * 1000;
  const noSave = flag('no-save');

  const id = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + `-seed${seed}`;
  const outDir = path.join(ROOT, 'matches', id);
  if (!noSave) fs.mkdirSync(outDir, { recursive: true });
  replayPath = path.join(outDir, 'replay.json');
  let s, lastReact, lastNarrated = 0; // set in onStart
  const save = () => { if (noSave) return; replay.wars = s.wars; fs.writeFileSync(replayPath, JSON.stringify(replay)); };

  if (rulersMode === 'free') console.log('Free rulers: personality diplomacy and chronicle, no external model calls.');
  else if (rulersMode === 'local') console.log(`Local model at ${localUrl} model ${localModelName}: no paid API.`);
  else if (allBots) console.log('Local scripted match: no external model calls.');
  else console.log(`Claude seats play via ${players.some((p) => p.constructor.name === 'ClaudeCodePlayer') ? 'Claude Code on your plan (no API credits)' : 'the Anthropic API'}.`);

  // ---- reactions (short in-character lines after dramatic moments) and the narrator
  const pending = new Set();
  const track = (p) => { pending.add(p); p.finally(() => pending.delete(p)); return p; };
  const reactGap = realtime ? 10 : 2;
    const useReactions = (rulersMode === 'free' || rulersMode === 'local')
      ? !flag('no-reactions')
      : (!allBots && !flag('no-reactions'));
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
  const useFreeChronicle = rulersMode === 'free' && !flag('no-narrator');
  let narrator = null;
  if (rulersMode === 'local' && !flag('no-narrator')) {
    narrator = new LocalModelPlayer({ label: 'Local narrator', model: localModelName, provider: 'local' }, { baseUrl: localUrl, model: localModelName });
  } else if (rulersMode === 'paid' && !allBots && !flag('no-narrator') && !standIn) {
    const viaApi = (process.env.CIV_CLAUDE_VIA === 'api') || ((process.env.CIV_CLAUDE_VIA || 'auto') === 'auto' && (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN));
    narrator = viaApi ? new AnthropicPlayer(PRESETS.haiku) : new ClaudeCodePlayer(PRESETS.haiku, { effort: 'low' });
  }
  const narrateEvery = Number(opt('chronicle-every', realtime ? 25 : 10));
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
    if (useFreeChronicle) {
      push(writeChronicle(s, from, evs, final));
      return Promise.resolve();
    }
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


  const onFrame = (snap, ctx) => {
    const decisions = ctx.decisions;
    save();
    const line = s.civs.map((c) => `${c.letter}:${c.alive ? score(s, c.idx) : 'X'}`).join(' ');
    const acted = decisions.map((d, i) => (d ? s.civs[i].letter : '')).join('');
    process.stdout.write(`\r${realtime ? `Year ${String(s.turn * ypt).padStart(4)}` : `Turn ${String(s.turn).padStart(3)}`}  ${line}  ${veilOpen(s) ? '' : '(veil)'} ${realtime && acted ? `acted: ${acted}` : ''}      `);
    for (const e of snap.events.filter((e) => e.big)) console.log(`\n  ! ${e.text}`);
    react(snap.events);
    if (s.winner === null && (s.turn - lastNarrated >= narrateEvery || s.turn === s.cfg.veilTurns + 1)) narrate();
  };
  try {
    replay = await runMatch({ ...cfg, id, demo: standIn }, players, {
      tickMs, cooldownMs,
      onStart: (ctx) => {
        s = ctx.s; replay = ctx.replay;
        lastReact = s.civs.map(() => -99);
        replay.chronicle = [];
        console.log(realtime
          ? `Match ${id}: ${seats.map((x) => x.label).join(' vs ')}. REAL TIME: 1 tick = ${ypt} years every ${tickMs / 1000}s. Veil falls in year ${(s.cfg.veilTurns + 1) * ypt}, game ends in year ${s.cfg.maxTurns * ypt}.`
          : `Match ${id}: ${seats.map((x) => x.label).join(' vs ')}. Veil falls on turn ${s.cfg.veilTurns + 1}, max ${s.cfg.maxTurns} turns.`);
        if (!flag('no-serve')) serve();
        save();
      },
      onFrame,
      onPause: (until) => {
        save();
        console.log(`\n  || Plan usage limit reached. The world is frozen until ${new Date(until).toISOString()} (then it resumes by itself).`);
      },
      onResume: () => console.log('\n  >> Resuming the world.'),
      onPlayerError: (civ, err) => {
        console.error(`\n${civ.label}: ${err.message}`);
        const fatal = /auth|api key|permission|401|403|not reachable|does not fall back/i.test(err.message) || (realtime && /unavailable/i.test(err.message));
        if (fatal) console.error(realtime ? 'Stopping: fix access and run again.' : 'Stopping: fix the API key and run again.');
        return fatal;
      },
      onFinish: async (ctx) => {
        // closing chronicle, then let pending reactions land and save them into the last frame
        narrate(true);
        await Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, 180000))]);
        ctx.flushTail();
      },
    });
  } catch (err) {
    if (err instanceof FatalPlayerError) process.exit(1);
    throw err;
  }
  if (narrator) players.push(narrator);
  replay.narratorUsage = narrator ? { ...narrator.usage } : null;
  save();
  console.log(`\n\n${s.civs[s.winner].name} (${s.civs[s.winner].label}) wins: ${s.winReason}.`);
  console.log(noSave ? 'Replay not saved (--no-save).' : `Replay saved to ${replayPath}`);
  const usage = players.map((p, i) => `${seats[i]?.label || 'Narrator (Haiku)'}: ${p.usage.calls} calls, ${p.usage.input} in / ${p.usage.output} out tokens${p.usage.equivUsd ? ` (about $${p.usage.equivUsd.toFixed(2)} at API list prices, drawn from your plan)` : ''}${p.usage.failures ? `, ${p.usage.failures} failed turns` : ''}`);
  console.log(usage.join('\n'));
  if (flag('no-serve')) process.exit(0);
  console.log(`Viewer still running at http://localhost:${port} (Ctrl+C to quit).`);
}
