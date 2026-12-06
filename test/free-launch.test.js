import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
const cli = readFileSync(new URL('../civ.js', import.meta.url), 'utf8');
// Check the seat and provider selection alongside the executable smoke test below.
test('default lineup is entirely local', () => {
  assert.match(cli, /opt\('players', 'bot,bot,bot,bot'\)/);
});
test('all-bot matches disable model narrator and reactions', () => {
  assert.match(cli, /const allBots = seats\.every\(\(st\) => st\.provider === 'bot'\)/);
  assert.match(cli, /if \(!flag\('no-narrator'\) && !allBots\)/);
  assert.match(cli, /const useReactions = !allBots && !flag\('no-reactions'\)/);
});

test('local matches complete without external calls and list each realm in the standings', t => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  // Inherit the installed dependencies, but keep any developer .env files outside the CLI root.
  const dir = mkdtempSync(root + '.local-match-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = dir + '/civ.js';
  copyFileSync(root + 'civ.js', script);
  cpSync(root + 'src', dir + '/src', { recursive: true });
  const guard = root + 'tools/test-support/local-only.cjs';
  for (const lineup of [[], ['--players', 'opus,opus,bot,bot', '--stand-in']]) {
    const output = execFileSync(process.execPath, [
      '--require', guard, script, ...lineup, '--bots-only', '--turn-based', '--seed', '42',
      '--turns', '3', '--chronicle-every', '1', '--no-save', '--no-serve',
    ], { encoding: 'utf8', env: { PATH: '' }, timeout: 10000 });
    const scores = output.match(/Turn\s+1[^\r\n]*/)?.[0] ?? '';
    const letters = Array.from(scores.matchAll(/\b([A-Z]):/g), match => match[1]);
    assert.equal(letters.length, 4, scores);
    assert.equal(new Set(letters).size, 4, scores);
    if (lineup.length) assert.equal(letters[2], 'B');
    assert.match(output, /From turn 0 to turn 1:/);
    const standings = output.split('Final standings\n')[1].split('\nReplay')[0].split('\n');
    assert.equal(standings.length, 4);
    const finalScores = output.match(/Turn\s+3[^\r\n]*/)[0];
    const points = new Map(Array.from(finalScores.matchAll(/([A-Z]):(\d+)/g), m => [m[1], Number(m[2])]));
    for (const [i, row] of standings.entries()) {
      const match = row.match(/^  \[([A-Z])\] (.+) \((.+)\) — (\d+) points — (Winner|Survived)$/);
      assert.ok(match, row);
      assert.equal(points.get(match[1]), Number(match[4]));
      assert.equal(match[5], i === 0 ? 'Winner' : 'Survived');
      points.delete(match[1]);
    }
  }
});
