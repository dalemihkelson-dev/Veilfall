// Offline guard for unattended runs: preload with `node --import ./tools/no-network.mjs ...`.
// Any attempt to open a network connection, resolve a host name, call fetch, or start a
// child process (e.g. `claude -p`) throws. Attempts are also counted, and the process exits
// non-zero at the end if there was any, even if the caller caught the exception.
// This is defence in depth (a monkeypatch of the common Node entry points), not proof of
// complete network isolation; native addons or other runtimes could bypass it.
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const attempts = [];
const block = (what) => function () { attempts.push(what); throw new Error(`offline guard: ${what} is blocked in this run`); };
process.on('exit', () => {
  if (attempts.length) {
    process.stderr.write(`offline guard: ${attempts.length} blocked attempt(s): ${[...new Set(attempts)].join(', ')}\n`);
    process.exitCode = 3;
  }
});
net.Socket.prototype.connect = block('net connect');
net.connect = net.createConnection = block('net connect');
tls.connect = block('tls connect');
dns.lookup = dns.resolve = block('dns');
dns.promises.lookup = dns.promises.resolve = block('dns');
for (const k of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) cp[k] = block(`child_process.${k}`);
globalThis.fetch = block('fetch');
syncBuiltinESMExports();
