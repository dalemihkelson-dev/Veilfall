import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('both match drivers resolve a cloned order list before recording original decisions', () => {
  const source = readFileSync(new URL('../src/match.js', import.meta.url), 'utf8');
  assert.equal((source.match(/const applied = structuredClone\(decisions\);\s*resolveTurn\(s, applied\);\s*record\(decisions\);/g)||[]).length, 2);
  const orders=[{sabotage:'example',city_orders:[{build:'walls'}]},null];
  const applied=structuredClone(orders);
  applied[0].sabotage='';
  applied[0].city_orders[0].build='other';
  assert.equal(orders[0].sabotage,'example');
  assert.equal(orders[0].city_orders[0].build,'walls');
});
