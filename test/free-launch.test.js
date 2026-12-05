import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
const cli = readFileSync(new URL('../civ.js', import.meta.url), 'utf8');
// Static wiring checks; executable CLI smoke still required before merge.
test('default lineup is entirely local', () => {
  assert.match(cli, /opt\('players', 'bot,bot,bot,bot'\)/);
});
test('all-bot matches disable model narrator and reactions', () => {
  assert.match(cli, /const allBots = seats\.every\(\(st\) => st\.provider === 'bot'\)/);
  assert.match(cli, /if \(!flag\('no-narrator'\) && !allBots\)/);
  assert.match(cli, /const useReactions = !allBots && !flag\('no-reactions'\)/);
});

test('local matches display one distinct score letter per seat', () => {
  const script = fileURLToPath(new URL('../civ.js', import.meta.url));
  for (const lineup of [[], ['--players', 'opus,opus,bot,bot', '--stand-in']]) {
    const output = execFileSync(process.execPath, [
      script, ...lineup, '--bots-only', '--turn-based', '--seed', '42',
      '--turns', '1', '--no-save', '--no-serve',
    ], { encoding: 'utf8' });
    const scores = output.match(/Turn\s+1[^\r\n]*/)?.[0] ?? '';
    const letters = Array.from(scores.matchAll(/\b([A-Z]):/g), match => match[1]);
    assert.equal(letters.length, 4, scores);
    assert.equal(new Set(letters).size, 4, scores);
    if (lineup.length) assert.equal(letters[2], 'B');
  }
});
