import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../civ.js', import.meta.url));
const shortTurns = ['--turn-based', '--turns', '12', '--veil', '3', '--era1', '2'];
const guard = `
const fs = require('node:fs');
const deny = (kind) => () => {
  fs.appendFileSync(process.env.VEIL_TEST_ATTEMPTS, kind + '\\n');
  throw new Error('external call blocked by free-launch test: ' + kind);
};
globalThis.fetch = deny('fetch');
for (const [name, keys] of Object.entries({
  'node:http': ['request', 'get'],
  'node:https': ['request', 'get'],
  'node:net': ['connect', 'createConnection'],
  'node:child_process': ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'],
})) {
  for (const k of keys) require(name)[k] = deny(name + '.' + k);
}
require('node:module').syncBuiltinESMExports();
`;

function run(args, hasDummyKeys = false) {
  const dir = mkdtempSync(join(tmpdir(), 'veilfall-local-'));
  try {
    const preload = join(dir, 'guard.cjs');
    const attempts = join(dir, 'attempts.log');
    writeFileSync(preload, guard);
    writeFileSync(attempts, '');
    const env = {
      PATH: process.env.PATH || '', HOME: dir, USERPROFILE: dir,
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      VEIL_TEST_ATTEMPTS: attempts,
      ...(hasDummyKeys ? { ANTHROPIC_API_KEY: 'test-not-a-key', GEMINI_API_KEY: 'test-not-a-key' } : {}),
    };
    const result = spawnSync(process.execPath, [
      '--require', preload, cli, '--no-save', '--no-serve', '--seed', '42', ...args,
    ], { cwd: dir, env, encoding: 'utf8', timeout: 15000 });
    assert.ifError(result.error);
    assert.equal(readFileSync(attempts, 'utf8'), '', 'free launch attempted an external call');
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function assertFree(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Local scripted match/);
  assert.match(result.stdout, /wins:/);
  assert.equal((result.stdout.match(/0 calls, 0 in \/ 0 out tokens/g) || []).length, 4);
  assert.doesNotMatch(result.stdout, /Narrator \(Haiku\)/);
}

test('default turn-based game is free without keys', () => assertFree(run(shortTurns)));
test('free live game remains local even if credentials are configured', () => {
  assertFree(run(['--years', '24', '--veil-year', '12', '--era1-year', '4', '--tick', '.001', '--cooldown', '0'], true));
});
test('explicit all-bot game preserves existing art selection and is free', () => {
  assertFree(run([...shortTurns, '--players', 'bot,bot,bot,bot', '--art', 'bot2=golden-sun']));
});
test('legacy stand-ins stay free and bots-only refuses unknown-cost seats', () => {
  assertFree(run([...shortTurns, '--stand-in', '--bots-only', '--players', 'opus,sonnet,haiku,gemini']));
  const refusal = run([...shortTurns, '--bots-only', '--players', 'opus,bot'], true);
  assert.equal(refusal.status, 1);
  assert.match(refusal.stderr, /--bots-only: refusing to start/);
});
