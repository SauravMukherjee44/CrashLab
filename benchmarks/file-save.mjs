// Compare one interrupted save per strategy in private temporary directories.
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const atomic = require('write-file-atomic');
const version = require('write-file-atomic/package.json').version;
assert.equal(version, '5.0.1');
const name = 'config.json';
const config = (revision) => Buffer.from(JSON.stringify({ revision, body: 'x'.repeat(16360) }));
const old = config(1);
const next = config(2);

async function writer(strategy) {
  // Only this newly forked process is interrupted. The parent waits for its exit.
  function interrupt() {
    process.kill(process.pid, 'SIGKILL');
  }
  if (strategy === 'atomic') {
    await atomic(name, next, { tmpfileCreated: interrupt });
  } else {
    const handle = await open(name, 'w');
    interrupt();
    await handle.writeFile(next);
    await handle.close();
  }
}

async function trial(strategy) {
  const dir = await mkdtemp(join(tmpdir(), 'crashlab-save-'));
  const target = join(dir, name);
  try {
    await writeFile(target, old);
    const child = fork(fileURLToPath(import.meta.url), [strategy], { cwd: dir, timeout: 8000 });
    const [, signal] = await once(child, 'exit');
    assert.equal(signal, 'SIGKILL');
    const remaining = await readFile(target);
    const residualFiles = (await readdir(dir)).filter((entry) => entry !== name).length;
    if (strategy === 'atomic') await atomic(target, next);
    else await writeFile(target, next);
    const retried = await readFile(target);
    return {
      strategy,
      signal,
      originalBytes: old.length,
      bytesAfterStop: remaining.length,
      bytesAfterRetry: retried.length,
      originalIntact: remaining.equals(old),
      residualFiles,
      retrySaved: retried.equals(next),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (process.send && ['direct', 'atomic'].includes(process.argv[2])) {
  await writer(process.argv[2]);
} else {
  const results = [await trial('direct'), await trial('atomic')];
  console.log(
    JSON.stringify(
      {
        package: 'write-file-atomic',
        version,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        recorded: new Date().toISOString(),
        results,
      },
      null,
      2,
    ),
  );
}
