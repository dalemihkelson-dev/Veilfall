// Preloaded by `npm test`. Fails the process if a test reaches a paid or remote model.
// Players may still opt in at the CLI with their own key or a loopback model. Tests must not.
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const childProcess = require('node:child_process');

const MESSAGE = 'Test path attempted a model call. Tests, CI, and balance runs must not spend tokens or call a remote model.';

function deny(kind, detail) {
  const err = new Error(`${MESSAGE} (${kind}${detail ? ': ' + detail : ''})`);
  err.code = 'VEIL_NO_MODEL';
  throw err;
}

function hostOf(input) {
  if (input == null) return '';
  if (typeof input === 'string') {
    try { return new URL(input).hostname; } catch { return input.slice(0, 80); }
  }
  if (input instanceof URL) return input.hostname;
  if (typeof input === 'object') {
    if (typeof input.url === 'string') return hostOf(input.url);
    if (input.hostname) return String(input.hostname);
    if (input.host) return String(input.host).split(':')[0];
  }
  return '';
}

function mark(fn) {
  fn.veilNoModel = true;
  return fn;
}

const blockedFetch = mark((input) => deny('fetch', hostOf(input) || 'unknown host'));
globalThis.fetch = blockedFetch;

function blockRequest(kind) {
  return mark(function blocked(options, ...rest) {
    const host = hostOf(options) || hostOf(rest[0]);
    deny(kind, host || 'unknown host');
  });
}
http.request = blockRequest('http.request');
http.get = blockRequest('http.get');
https.request = blockRequest('https.request');
https.get = blockRequest('https.get');

function blockConnect(kind) {
  return mark(function blocked(...args) {
    const first = args[0];
    const host = typeof first === 'string' ? first : (first && (first.host || first.hostname)) || '';
    deny(kind, host || 'socket');
  });
}
net.connect = blockConnect('net.connect');
net.createConnection = blockConnect('net.createConnection');
if (net.Socket && net.Socket.prototype) net.Socket.prototype.connect = blockConnect('socket.connect');

function commandLine(cmd, args) {
  const file = Array.isArray(cmd) ? cmd.join(' ') : String(cmd ?? '');
  const rest = Array.isArray(args) ? args.map(String).join(' ') : '';
  return `${file} ${rest}`;
}
function baseName(cmd) {
  const file = Array.isArray(cmd) ? String(cmd[0] ?? '') : String(cmd ?? '');
  return file.split(/[\\/]/).pop();
}
function modelCommand(cmd, args) {
  const bin = baseName(cmd);
  if (/^claude$/i.test(bin)) return true;
  const line = commandLine(cmd, args);
  return /^(curl|wget)$/i.test(bin) && /anthropic|generativelanguage|api\.openai\.com|openai\.com\/v1/i.test(line);
}
function wrapChild(orig, kind) {
  return mark(function blocked(cmd, args, ...rest) {
    if (modelCommand(cmd, args)) deny(kind, commandLine(cmd, args).slice(0, 160));
    return orig.call(this, cmd, args, ...rest);
  });
}
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  childProcess[name] = wrapChild(childProcess[name], name);
}

require('node:module').syncBuiltinESMExports();
