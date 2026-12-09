// Offline guard for unattended runs: preload with `node --import ./tools/no-network.mjs ...`.
// Any attempt to open a network connection, resolve a host name, call fetch, or start a
// child process (e.g. `claude -p`) throws, so a bot-only run provably makes zero model calls.
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const block = (what) => function () { throw new Error(`offline guard: ${what} is blocked in this run`); };
net.Socket.prototype.connect = block('net connect');
net.connect = net.createConnection = block('net connect');
tls.connect = block('tls connect');
dns.lookup = dns.resolve = block('dns');
dns.promises.lookup = dns.promises.resolve = block('dns');
for (const k of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) cp[k] = block(`child_process.${k}`);
globalThis.fetch = block('fetch');
syncBuiltinESMExports();
