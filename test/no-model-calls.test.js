// The suite guard is installed by `npm test` (tools/test-support/no-model-calls.cjs).
// This file checks the guard without opening a socket. If the preload is missing, it fails
// before calling fetch, so a bare `node --test` on this file still spends nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { spawnSync } from 'node:child_process';

test('npm test blocks paid and remote model calls before any socket', () => {
  assert.equal(globalThis.fetch.veilNoModel, true, 'npm test must preload tools/test-support/no-model-calls.cjs');
  for (const url of [
    'https://api.anthropic.com/v1/messages',
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent',
    'https://api.openai.com/v1/chat/completions',
  ]) {
    assert.throws(() => globalThis.fetch(url), /must not spend tokens/);
  }
  assert.throws(() => https.request('https://api.anthropic.com/v1/messages'), /must not spend tokens/);
  assert.throws(() => http.request({ hostname: 'generativelanguage.googleapis.com', path: '/' }), /must not spend tokens/);
  assert.throws(() => net.connect({ host: 'api.openai.com', port: 443 }), /must not spend tokens/);
  assert.throws(() => spawnSync('claude', ['-p', 'hello']), /must not spend tokens/);
  // A local Node process is not a model call. The guard must leave it alone.
  const local = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
  assert.equal(local.status, 0);
});
