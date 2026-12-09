// CI gates for the balance run: the offline guard really blocks, and check-balance rejects bad output.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const node = (args, env = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, ...env } });
const dir = mkdtempSync(join(tmpdir(), 'vf-ci-'));

test('offline guard blocks fetch, sockets, DNS and child processes', () => {
  for (const code of [
    "await fetch('https://example.com')",
    "(await import('node:net')).connect(443, 'example.com')",
    "await (await import('node:dns')).promises.lookup('example.com')",
    "const { spawnSync } = await import('node:child_process'); spawnSync('claude', ['-p', 'x'])",
  ]) {
    const r = node(['--import', './tools/no-network.mjs', '--input-type=module', '-e', code]);
    assert.notEqual(r.status, 0, code);
    assert.match(r.stderr, /offline guard/, code);
  }
});

test('a caught blocked attempt still fails the run', () => {
  const r = node(['--import', './tools/no-network.mjs', '--input-type=module', '-e',
    "try { await fetch('https://example.com') } catch {} console.log('carried on')"]);
  assert.match(r.stdout, /carried on/);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /1 blocked attempt\(s\): fetch/);
});

test('guarded balance run passes the gate; broken output fails it', () => {
  const out = join(dir, 'b.json');
  const run = node(['--import', './tools/no-network.mjs', 'tools/balance.js', '--matches', '3', '--seed', '1', '--json-out', out], { BALANCE_COMMIT: 'test' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(node(['tools/check-balance.mjs', out, '3', '1']).status, 0);
  const good = JSON.parse(readFileSync(out, 'utf8'));
  const bad = {
    'wrong count': [out, '4', '1'],
    'missing file': [join(dir, 'nope.json'), '3', '1'],
  };
  assert.equal(node(['tools/check-balance.mjs', out, '3', '1', 'test']).status, 0, 'expected commit matches');
  bad['wrong commit'] = [out, '3', '1', 'other'];
  for (const [name, args] of Object.entries(bad)) assert.notEqual(node(['tools/check-balance.mjs', ...args]).status, 0, name);
  const mutations = {
    'duplicate seed': (j) => { j.results[1].seed = j.results[0].seed; },
    'NaN score': (j) => { j.results[0].scores[2] = null; },
    'three scores': (j) => { j.results[0].scores.pop(); },
    'turns over limit': (j) => { j.results[0].turns = j.cfg.maxTurns + 1; },
    'summary mismatch': (j) => { j.summary.seatWins[0] += 1; },
    'same total, wrong seats': (j) => { const w = j.summary.seatWins, a = w.findIndex(x => x > 0); w[a]--; w[(a + 1) % 4]++; },
    'negative runtime': (j) => { j.meta.runtimeMs = -1; },
    'no meta': (j) => { delete j.meta; },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const j = structuredClone(good); mutate(j);
    const f = join(dir, name.replace(/\W/g, '_') + '.json'); writeFileSync(f, JSON.stringify(j));
    assert.notEqual(node(['tools/check-balance.mjs', f, '3', '1']).status, 0, name);
  }
});

test('a failing simulation fails the CI pipeline (pipefail through tee)', () => {
  const r = spawnSync('bash', ['-eo', 'pipefail', '-c', 'node tools/balance.js --matches 0 | tee /dev/null'], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
});
