import { test } from 'node:test';
import assert from 'node:assert/strict';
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
