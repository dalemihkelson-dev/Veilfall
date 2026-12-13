// Correctness gate for a balance JSON (separate from balance trends, which are only reported).
//   node tools/check-balance.mjs out/balance.json <matches> <seed0> [expected-commit]
import { readFileSync } from 'node:fs';
const [file, n, s0, expectCommit] = process.argv.slice(2);
const want = Number(n), seed0 = Number(s0);
const errs = [];
let j;
try { j = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`check-balance: cannot read ${file}: ${e.message}`); process.exit(1); }
const res = Array.isArray(j?.results) ? j.results : [];
if (!Number.isInteger(want) || want < 1) errs.push('expected match count must be a positive integer');
if (res.length !== want) errs.push(`expected ${want} results, got ${res.length}`);
const seeds = res.map(r => r.seed);
if (new Set(seeds).size !== res.length) errs.push('duplicate seeds');
for (let i = 0; i < want; i++) if (!seeds.includes(seed0 + i)) { errs.push(`missing seed ${seed0 + i}`); break; }
const maxTurns = j?.cfg?.maxTurns;
res.forEach(r => {
  if (!Array.isArray(r.scores) || r.scores.length !== 4 || !r.scores.every(Number.isFinite)) errs.push(`seed ${r.seed}: need 4 finite scores`);
  if (!Number.isInteger(r.winner) || r.winner < 0 || r.winner > 3) errs.push(`seed ${r.seed}: bad winner ${r.winner}`);
  if (!Number.isInteger(r.turns) || r.turns < 1 || !(r.turns <= maxTurns)) errs.push(`seed ${r.seed}: bad turns ${r.turns}`);
});
const sum = j?.summary;
if (!sum || sum.matches !== want) errs.push('summary.matches does not match');
const wins = [0, 0, 0, 0]; res.forEach(r => { if (wins[r.winner] !== undefined) wins[r.winner]++; });
if (!Array.isArray(sum?.seatWins) || sum.seatWins.length !== 4 || sum.seatWins.some((w, i) => w !== wins[i]))
  errs.push(`summary.seatWins ${JSON.stringify(sum?.seatWins)} != winners recount ${JSON.stringify(wins)}`);
const meta = j?.meta;
if (!meta?.commit || !meta?.node) errs.push('meta (commit, node) missing');
if (!(Number.isFinite(meta?.runtimeMs) && meta.runtimeMs >= 0)) errs.push(`meta.runtimeMs not a finite non-negative number: ${meta?.runtimeMs}`);
if (expectCommit && meta?.commit !== expectCommit) errs.push(`meta.commit ${meta?.commit} != expected ${expectCommit}`);
if (errs.length) { console.error('check-balance FAILED:\n- ' + errs.slice(0, 20).join('\n- ')); process.exit(1); }
console.log(`check-balance OK: ${want} matches, seeds ${seed0}..${seed0 + want - 1}`);
