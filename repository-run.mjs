import { parentPort, workerData } from 'node:worker_threads';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { experiments } from './experiments.mjs';

const directory = await mkdtemp(join(tmpdir(), 'crashlab-repo-'));
const start = performance.now();
let report;
try {
  const { passed, total, results } = experiments({ directory, keys: workerData, seed: 20261223, round: 0 });
  const cases = results.map(({ first, retry, boundary, pass, redeliveries, rows, audit, exits }) => {
    if (exits.some((exit) => !exit.ok)) throw new Error('Unexpected worker exit');
    return { first, retry, boundary, pass, redeliveries, rows, audit };
  });
  report = {
    passed,
    total,
    cases,
    completed: new Date().toISOString(),
    durationMs: Math.round(performance.now() - start),
  };
} finally {
  await rm(directory, { recursive: true, force: true });
}
parentPort.postMessage(report);
