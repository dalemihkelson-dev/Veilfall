// Match engine loop: snapshots and the turn-based / real-time drivers.
// No CLI, no server, no disk access: callers (civ.js, tests) supply hooks.
import { createGame, resolveTurn, score, civCities, civUnits, veilOpen } from './engine.js';
import { systemPrompt, buildView } from './prompt.js';
import { N } from './map.js';

export function snapshot(s, thoughts, errors) {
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

const sleep = (ms, signal) => new Promise((resolve) => {
  if (signal?.aborted) return resolve();
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); signal?.removeEventListener('abort', done); resolve(); }
  signal?.addEventListener('abort', done, { once: true });
});

// Optional viewer-only settlement art key from the seat config. No effect on rules or snapshots.
function artMeta(meta, seat) {
  return typeof seat?.art === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(seat.art) ? { ...meta, art: seat.art } : meta;
}

export class FatalPlayerError extends Error {}

/**
 * Play a whole match and return the replay object.
 * cfg: createGame config (seed, players: seats, realtime, maxTurns, ...). Also cfg.id / cfg.demo are copied to the replay.
 * players: one player object per seat (decide(system, view, s, i)).
 * opts:
 *   onStart(ctx)            after the game exists and the replay has its first frame; ctx = { s, replay, flushTail }
 *   onFrame(snap, ctx)      after each resolved turn, with ctx.decisions set (replay already updated)
 *   onFinish(ctx)           after the game ends, may be async (narration etc.); then flushTail() runs if not called
 *   onPause(until, msg) / onResume()   real time only, when a player reports a plan usage limit
 *   onPlayerError(civ, err) -> true to treat as fatal (match throws FatalPlayerError)
 *   signal: AbortSignal to stop early (returns the replay so far)
 *   tickMs, cooldownMs (real time), pauseCheckMs
 */
export async function runMatch(cfg, players, opts = {}) {
  const { onStart, onFrame, onFinish, onPause, onResume, onPlayerError, signal, tickMs = 3000, cooldownMs = 8000, pauseCheckMs = 15000 } = opts;
  const { id = null, demo = false, ...gameCfg } = cfg;
  const s = createGame(gameCfg);
  const realtime = !!s.cfg.realtime;
  const opening = snapshot(s, {}, {});
  opening.wars = [];
  const replay = {
    version: 1, id, seed: s.cfg.seed, demo,
    meta: { n: N, terrain: s.map.terrain.join(''), cfg: s.cfg, civs: s.civs.map((c, i) => artMeta({ key: c.key, label: c.label, model: c.model, color: c.color, letter: c.letter }, gameCfg.players?.[i])) },
    turns: [opening], winner: null, wars: [],
  };
  const copyWars = () => {
    replay.wars = s.wars.map((w) => ({ ...w }));
    const last = replay.turns[replay.turns.length - 1];
    if (last) last.wars = replay.wars.map((w) => ({ ...w }));
  };
  let evCursor = 0, msgCursor = 0, fatal = null;
  const ctx = { s, replay, decisions: null, flushTail() {
    const last = replay.turns[replay.turns.length - 1];
    last.events.push(...s.events.slice(evCursor)); evCursor = s.events.length;
    last.messages.push(...s.messages.slice(msgCursor)); msgCursor = s.messages.length;
  } };
  const stopped = () => signal?.aborted || fatal;

  const record = (decisions) => {
    const thoughts = {}, errors = {};
    decisions.forEach((d, i) => { if (d) { thoughts[i] = String(d.thoughts || '').slice(0, 800); if (d._error) errors[i] = d._error; } });
    const snap = snapshot(s, thoughts, errors);
    snap.events = s.events.slice(evCursor); evCursor = s.events.length;
    snap.messages = s.messages.slice(msgCursor); msgCursor = s.messages.length;
    snap.orders = decisions.map((d) => (d ? { research: d.research, doctrine: d.doctrine, diplomacy: d.diplomacy, sabotage: d.sabotage, gifts: d.gifts, city_orders: d.city_orders, unit_orders: (d.unit_orders || []).length, ms: d._ms, basedOn: d._basedOn } : null));
    snap.usage = players.map((p) => ({ ...(p.usage || {}) }));
    replay.turns.push(snap);
    copyWars();
    if (s.winner !== null) replay.winner = { idx: s.winner, reason: s.winReason };
    ctx.decisions = decisions;
    onFrame?.(snap, ctx);
  };

  await onStart?.(ctx);

  if (realtime) {
    // Each leader thinks on its own clock. A decision is applied on the next tick, then that leader gets a fresh report.
    const busy = s.civs.map(() => false), ready = s.civs.map(() => null), nextAt = s.civs.map(() => 0), lastTick = s.civs.map(() => 0);
    let pausedUntil = 0;
    const planPause = (msg) => {
      if (Date.now() < pausedUntil) return;
      let until = Date.now() + 15 * 60000;
      const m = /resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(msg);
      if (m) {
        const h = Number(m[1]) % 12 + (m[3].toLowerCase() === 'pm' ? 12 : 0);
        const d = new Date(); d.setUTCHours(h, Number(m[2] || 0), 30, 0);
        if (d.getTime() < Date.now()) d.setUTCDate(d.getUTCDate() + 1);
        until = d.getTime() + 60000;
      }
      pausedUntil = until;
      replay.paused = { until: new Date(until).toISOString(), reason: 'Claude plan usage limit reached' };
      onPause?.(until, msg);
    };
    const launch = (i) => {
      busy[i] = true;
      const basedOn = s.turn, since = lastTick[i];
      lastTick[i] = s.turn;
      const t0 = Date.now();
      Promise.resolve(players[i].decide(systemPrompt(s, i), buildView(s, i, since), s, i))
        .then((d) => { d._ms = Date.now() - t0; d._basedOn = basedOn; ready[i] = d; })
        .catch((err) => {
          if (err.planLimit) { planPause(err.message); return; }
          if (onPlayerError?.(s.civs[i], err)) fatal = fatal || new FatalPlayerError(err.message);
        })
        .finally(() => { busy[i] = false; nextAt[i] = Date.now() + cooldownMs; });
    };
    let last = Date.now();
    while (s.winner === null && !stopped()) {
      if (Date.now() < pausedUntil) { await sleep(pauseCheckMs, signal); last = Date.now(); nextAt.fill(0); continue; }
      if (replay.paused) { delete replay.paused; onResume?.(); }
      for (const civ of s.civs) if (civ.alive && !busy[civ.idx] && !ready[civ.idx] && Date.now() >= nextAt[civ.idx]) launch(civ.idx);
      await sleep(Math.max(50, tickMs - (Date.now() - last)), signal);
      if (stopped()) break;
      last = Date.now();
      s.turn++;
      const decisions = ready.map((d) => d);
      ready.fill(null);
      resolveTurn(s, decisions);
      record(decisions);
    }
  } else {
    while (s.winner === null && !stopped()) {
      s.turn++;
      const decisions = await Promise.all(s.civs.map(async (civ, i) => {
        if (!civ.alive) return null;
        const t0 = Date.now();
        try {
          const d = await players[i].decide(systemPrompt(s, i), buildView(s, i), s, i);
          d._ms = Date.now() - t0;
          return d;
        } catch (err) {
          if (onPlayerError?.(civ, err)) fatal = fatal || new FatalPlayerError(err.message);
          return null;
        }
      }));
      if (fatal) break;
      resolveTurn(s, decisions);
      record(decisions);
    }
  }
  if (fatal) throw fatal;
  await onFinish?.(ctx);
  copyWars();
  return replay;
}
