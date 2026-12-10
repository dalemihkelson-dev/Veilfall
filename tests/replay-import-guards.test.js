import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html = readFileSync(new URL('../viewer/index.html', import.meta.url), 'utf8');
const esc = html.match(/^const esc = .*;$/m)[0];
const rel = html.match(/^const relOf = .*;$/m)[0];
const {escape, relation} = new Function(esc + '\n' + rel + '\nreturn {escape: esc, relation: relOf};')();
test('hostile replay city name escapes markup', () => {
  const name = '<img src=x onerror=alert(1)>';
  assert.equal(escape(name), '&lt;img src=x onerror=alert(1)&gt;');
  assert.ok(html.includes('esc(city.n)') || html.includes('esc(c.n)'));
});
test('unknown relation class falls back to peace', () => {
  assert.equal(relation({rel:{'0-1':'x" onclick="bad'}},0,1), 'peace');
  assert.equal(relation({rel:{'0-1':'war'}},1,0), 'war');
});
test('file cap precedes parsing and policy rendering checks type', () => {
  assert.ok(html.indexOf('f.size > MAX_IMPORT_BYTES') < html.indexOf('JSON.parse(await f.text())'));
  assert.ok(html.includes('data.turns.length > MAX_IMPORT_TURNS'));
  assert.ok(html.includes("typeof s.policy === 'string'"));
});
