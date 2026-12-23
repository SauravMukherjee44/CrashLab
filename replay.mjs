import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { experiments } from './experiments.mjs';

const args = process.argv.slice(2);
const options = {};
for (let i = 0; i < args.length; i += 2) {
  if (!['--seed', '--round', '--candidate'].includes(args[i]) || args[i + 1] === undefined) throw new Error('Expected --seed, --round, --candidate');
  options[args[i].slice(2)] = args[i + 1];
}
const seed = Number(options.seed);
const round = Number(options.round);
if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(round) || round < 0 || !options.candidate) throw new Error('Invalid replay inputs');
const directory = mkdtempSync(join(tmpdir(), 'crashlab-replay-'));
const summary = experiments({ directory, candidate: resolve(options.candidate), seed, round, review: false });
console.log(JSON.stringify({ directory, seed, round, total: summary.total, passed: summary.passed, failed: summary.failed }));
