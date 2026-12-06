// Preloaded only by the CLI regression test. Fail even if the provider retries or catches an error.
function rejectExternalCall() {
  process.stderr.write('Local match attempted a network or child-process call\n');
  process.exit(86);
}
globalThis.fetch = rejectExternalCall;
require('node:net').Socket.prototype.connect = rejectExternalCall;
const childProcess = require('node:child_process');
childProcess.ChildProcess.prototype.spawn = rejectExternalCall;
childProcess.spawnSync = childProcess.execSync = childProcess.execFileSync = rejectExternalCall;
require('node:module').syncBuiltinESMExports();
