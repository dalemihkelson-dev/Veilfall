import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('../viewer/index.html', import.meta.url), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const validation = script.slice(script.indexOf('function validReplay('), script.indexOf('function load(data,'));
const validReplay = new Function(validation + '\nreturn validReplay;')();
const fixture = () => ({meta:{n:1,terrain:'.',cfg:{},civs:[{label:'Bot',color:'#123456'}]},turns:[{civs:[{name:'Bot'}],owner:'.',cities:[],units:[],rel:{}}],winner:null});
test('viewer script parses', () => assert.doesNotThrow(() => new Function(script)));
test('viewer accepts structurally valid frame', () => assert.equal(validReplay(fixture()), true));
test('viewer rejects incomplete and malformed replay structures', () => {
  const good = fixture();
  for (const bad of [null, {turns:good.turns}, {...good,turns:[]}, {...good,turns:[{...good.turns[0],owner:'9'}]}, {...good,winner:{idx:1}}, {...good,meta:{...good.meta,terrain:'X'}}, {...good,meta:{...good.meta,civs:[{label:'Bot',color:'red'}]}}]) {
    assert.equal(validReplay(bad), false);
  }
});
