// Runs in a child process WITHOUT the no-model-calls preload. Two loopback listeners only; no external network.
import http from 'node:http';
import assert from 'node:assert/strict';
import { LocalModelPlayer } from '../../src/local-model.js';

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1', () => resolve(server));
});
const results = [];
let destHits = 0;
const dest = await listen((req, res) => { destHits++; res.end('{}'); });
const destUrl = `http://127.0.0.1:${dest.address().port}/v1/chat/completions`;
for (const status of [301, 302, 303, 307, 308]) {
  let srcHits = 0;
  const src = await listen((req, res) => { srcHits++; res.writeHead(status, { location: destUrl }); res.end(); });
  const player = new LocalModelPlayer({ label: 'Local' }, { baseUrl: `http://127.0.0.1:${src.address().port}/v1`, model: 'm', timeoutMs: 3000 });
  await assert.rejects(() => player.decide('s', 'u'), /does not fall back to a paid API/, `status ${status}`);
  assert.equal(destHits, 0, `redirect ${status} reached the destination`);
  assert.ok(srcHits >= 1 && srcHits <= 2, `source hits bounded (${srcHits})`);
  results.push(status);
  src.close();
}
dest.close();
console.log('ok ' + results.join(','));
