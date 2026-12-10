#!/usr/bin/env node
// Balance report: plays many seeded matches with scripted bots only (no network, no model calls)
// and summarises who wins, how, and when. Use it to check a rules change before any real match.
//
//   node tools/balance.js                 # 40 matches, default rules
//   node tools/balance.js --matches 100 --veil 25 --turns 80 --era1 8 --seed 1
//   node tools/balance.js --json          # machine-readable output
//   node tools/balance.js --json-out f.json   # text report, plus JSON of the same batch to f.json
// A bot that throws fails the run (no silent empty orders), so unattended CI can trust the report.
//   node tools/balance.js --war-weariness 1   # experimental rule (off by default)
import { score, civCities } from '../src/engine.js';
import { PRESETS, BotPlayer } from '../src/players.js';
import { runMatch } from '../src/match.js';

export async function playBotMatch({ seed, veilTurns = 25, maxTurns = 80, era1Turn = 8, warWeariness = 0, makePlayer }) {
  const seats = ['A', 'B', 'C', 'D'].map((letter, i) => ({
    key: 'bot' + i, label: 'Bot ' + letter, model: 'heuristic', provider: 'bot', letter, color: '#999',
  }));
  const players = seats.map((_, i) => (makePlayer ? makePlayer(i, seed) : new BotPlayer(PRESETS.bot, seed + i * 31)));
  let s;
  const firstWar = { turn: null };
  const eliminated = [];
  await runMatch({ seed, players: seats, veilTurns, maxTurns, era1Turn, warWeariness }, players, {
    onStart: (ctx) => { s = ctx.s; },
    // Treat any bot error as fatal: runMatch then rejects instead of substituting an empty order.
    onPlayerError: (civ, err) => { err.message = `seed ${seed}, seat ${seats[civ.idx]?.letter ?? civ.idx}: ${err.message}`; return true; },
    onFrame: () => {
      if (firstWar.turn === null && s.wars.length) firstWar.turn = s.turn;
      s.civs.forEach((c) => { if (!c.alive && !eliminated.some((e) => e.idx === c.idx)) eliminated.push({ idx: c.idx, turn: s.turn }); });
    },
  });
  const reason = String(s.winReason || '');
  const kind = reason.startsWith('domination') ? 'domination' : reason.startsWith('last') ? 'last standing' : reason.startsWith('highest') ? 'score at time limit' : 'other';
  const scores = s.civs.map((c) => score(s, c.idx));
  const sorted = [...scores].sort((a, b) => b - a);
  return {
    seed, winner: s.winner, kind, turns: s.turn, firstWar: firstWar.turn, eliminated,
    scores, margin: sorted[0] - sorted[1], relMargin: sorted[0] ? (sorted[0] - sorted[1]) / sorted[0] : 0,
    cities: s.civs.map((c) => civCities(s, c.idx).length),
    // A peace is a war that ended while both realms were still alive. Length uses the end turn, or the
    // final turn when the war was still going when the match stopped.
    wars: s.wars.length,
    peaceTreaties: s.wars.filter((w) => w.end !== null && s.civs[w.a].alive && s.civs[w.b].alive).length,
    warLengths: s.wars.map((w) => (w.end ?? s.turn) - w.start),
  };
}

function median(a) { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
const pct = (n, d) => (d ? Math.round((100 * n) / d) : 0) + '%';

export function summarise(results) {
  const n = results.length;
  const seatWins = [0, 0, 0, 0];
  const kinds = {};
  for (const r of results) { seatWins[r.winner]++; kinds[r.kind] = (kinds[r.kind] || 0) + 1; }
  const wars = results.map((r) => r.firstWar).filter((t) => t !== null);
  // Chi-square against equal seat odds (3 degrees of freedom; 7.81 is the 5% critical value).
  const exp = n / 4;
  const chi2 = seatWins.reduce((acc, w) => acc + (w - exp) ** 2 / exp, 0);
  return {
    matches: n,
    seatWins, seatWinPct: seatWins.map((w) => pct(w, n)),
    seatBias: chi2 > 7.81 ? `likely (chi-square ${chi2.toFixed(1)} > 7.81)` : `not detected (chi-square ${chi2.toFixed(1)})`,
    winKinds: kinds,
    medianTurns: median(results.map((r) => r.turns)),
    medianFirstWar: median(wars), noWarMatches: n - wars.length,
    medianMargin: median(results.map((r) => r.margin)),
    medianRelMargin: pct(Math.round(100 * median(results.map((r) => r.relMargin))), 100),
    // close: runner-up within 10% of the winner's score; blowout: runner-up under 60% of it
    closeFinishes: pct(results.filter((r) => r.relMargin <= 0.10).length, n),
    blowouts: pct(results.filter((r) => r.relMargin >= 0.40).length, n),
    medianEliminations: median(results.map((r) => r.eliminated.length)),
    wars: results.reduce((a, r) => a + (r.wars || 0), 0),
    peaceTreaties: results.reduce((a, r) => a + (r.peaceTreaties || 0), 0),
    medianWarLength: median(results.flatMap((r) => r.warLengths || [])),
  };
}

function arg(name, def) { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : def; }

if (import.meta.url === `file://${process.argv[1]}`) {
  const matches = arg('matches', 40), seed0 = arg('seed', 1);
  const cfg = { veilTurns: arg('veil', 25), maxTurns: arg('turns', 80), era1Turn: arg('era1', 8), warWeariness: arg('war-weariness', 0) };
  if (!Number.isInteger(matches) || matches < 1 || !Number.isInteger(seed0)) { console.error('--matches must be a positive integer and --seed an integer'); process.exit(2); }
  const t0 = Date.now();
  const results = [];
  for (let i = 0; i < matches; i++) {
    const r = await playBotMatch({ seed: seed0 + i, ...cfg });
    if (!(Number.isInteger(r.winner) && r.winner >= 0 && r.winner < 4) || !(r.turns >= 1 && r.turns <= cfg.maxTurns) || !r.scores?.every(Number.isFinite))
      throw new Error(`invariant failed for seed ${seed0 + i}: ${JSON.stringify({ winner: r.winner, turns: r.turns, scores: r.scores })}`);
    results.push(r);
  }
  const sum = summarise(results);
  // Commit comes from the environment (CI sets BALANCE_COMMIT) so this tool needs no child process.
  const meta = { commit: process.env.BALANCE_COMMIT || 'local', node: process.version, runtimeMs: Date.now() - t0, seeds: [seed0, seed0 + matches - 1] };
  const outIdx = process.argv.indexOf('--json-out');
  if (outIdx > 0) (await import('node:fs')).writeFileSync(process.argv[outIdx + 1], JSON.stringify({ meta, cfg, summary: sum, results }, null, 2) + '\n');
  if (process.argv.includes('--json')) { console.log(JSON.stringify({ meta, cfg, summary: sum, results }, null, 2)); }
  else {
    console.log(`Veilfall balance report: ${matches} bot-only matches, seeds ${seed0}..${seed0 + matches - 1}, veil ${cfg.veilTurns}, turns ${cfg.maxTurns}, era1 ${cfg.era1Turn}${cfg.warWeariness ? `, war weariness ${cfg.warWeariness}` : ''}`);
    console.log(`Seat wins A/B/C/D: ${sum.seatWins.join(' / ')}  (${sum.seatWinPct.join(' / ')}); seat bias ${sum.seatBias}`);
    console.log(`How games end: ${Object.entries(sum.winKinds).map(([k, v]) => `${k} ${v} (${pct(v, matches)})`).join(', ')}`);
    console.log(`Median length ${sum.medianTurns} turns; median first war turn ${sum.medianFirstWar ?? 'none'}; matches with no war ${sum.noWarMatches}`);
    console.log(`Median winning margin ${sum.medianMargin} points (${sum.medianRelMargin} of the winner's score); close finishes (runner-up within 10%) ${sum.closeFinishes}; blowouts (runner-up under 60%) ${sum.blowouts}; median eliminations ${sum.medianEliminations}`);
    console.log(`Wars ${sum.wars}; peace treaties while both sides lived ${sum.peaceTreaties}; median war length ${sum.medianWarLength ?? 'none'} turns`);
  }
}
