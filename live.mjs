import { lstat, open, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('.', import.meta.url));
const ps = promisify(execFile);
const cap = 4 * 1024 * 1024;
const runPattern = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;
const casePattern = /^(beforeWrite|afterCommit|none)-(baseline|candidate)-(baseline|candidate)$/;
const steps = new Set([
  'round.started',
  'resume.decision',
  'workflow.checkpointed',
  'model.response',
  'model.fallback',
  'model.offline',
  'worker.exit',
  'experiment.finished',
  'repair.verification',
  'repair.finished',
  'repair.proposal',
  'repair.failed',
  'round.finished',
]);
const numbers = ['round', 'seed', 'verifiedPassed', 'fixedCount', 'regressedCount', 'passed', 'total'];
const booleans = ['pass', 'ok', 'mergeAllowed'];
const enums = {
  role: ['explorer', 'auditor'],
  decision: ['skip-done', 'restore-finished', 'resume', 'run'],
  phase: ['after_superstep', 'finished'],
  signal: ['SIGKILL', null],
};
const timestamp = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value));
const integer = (value) => Number.isSafeInteger(value) && value >= 0;

function publicEvent(entry) {
  if (!steps.has(entry?.step) || !timestamp(entry.timestamp)) return null;
  const safe = { timestamp: entry.timestamp, step: entry.step };
  for (const key of numbers) if (integer(entry[key])) safe[key] = entry[key];
  for (const key of booleans) if (typeof entry[key] === 'boolean') safe[key] = entry[key];
  for (const [key, values] of Object.entries(enums)) if (values.includes(entry[key])) safe[key] = entry[key];
  const validCase = (id) => typeof id === 'string' && casePattern.test(id);
  if (validCase(entry.caseId)) safe.caseId = entry.caseId;
  if (Array.isArray(entry.failed) && entry.failed.length <= 12 && entry.failed.every(validCase))
    safe.failed = entry.failed;
  return safe;
}

export function parseEvents(text) {
  const events = [];
  const lines = text.split('\n');
  lines.pop(); // Wait for a newline before exposing the last record.
  for (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const safe = publicEvent(entry);
    if (safe) events.push(safe);
  }
  return events;
}

async function directory(path) {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw Error('Unavailable');
}

async function readBounded(path, limit = cap) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > limit) throw Error('Unavailable');
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const actual = await file.stat();
    if (!actual.isFile() || actual.size > limit) throw Error('Unavailable');
    const buffer = Buffer.alloc(Math.min(limit, actual.size) + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > limit) throw Error('Unavailable');
    return {
      text: buffer.subarray(0, size).toString('utf8'),
      signature: `${actual.dev}:${actual.ino}:${actual.size}:${actual.mtimeMs}:${actual.ctimeMs}`,
    };
  } finally {
    await file.close();
  }
}

async function alive(dir, cache) {
  let lock;
  try {
    lock = JSON.parse((await readBounded(join(dir, 'shift.lock'), 4096)).text);
  } catch (error) {
    return error.code === 'ENOENT' ? false : null;
  }
  if (!Number.isSafeInteger(lock?.pid) || lock.pid < 1 || lock.pid > 2147483647) return null;
  if (cache.pid === lock.pid && Date.now() < cache.nextCheck) return cache.running;
  try {
    const { stdout } = await ps('/bin/ps', ['-p', String(lock.pid), '-o', 'command='], {
      timeout: 1000,
      maxBuffer: 8192,
    });
    // Accept only a Node command whose script is shift.mjs, not a substring in arguments.
    cache.pid = lock.pid;
    cache.nextCheck = Date.now() + 5000;
    cache.running = /^\s*(?:\S*\/)?node(?:\s+)(?:\S*\/)?shift\.mjs(?:\s|$)/.test(stdout);
    return cache.running;
  } catch (error) {
    return error.code === 1 ? false : null;
  }
}

async function readLog(path, cache) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > cap) throw Error('Unavailable');
  const signature = `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
  if (cache.path === path && cache.signature === signature) return cache;
  const log = await readBounded(path);
  cache.path = path;
  cache.signature = log.signature;
  cache.events = parseEvents(log.text);
  return cache;
}

const publicRuns = join(root, 'runs');
async function configuredRun(dir, cache) {
  if (!isAbsolute(dir)) throw Error('Unavailable');
  await directory(dir);
  const manifest = JSON.parse((await readBounded(join(dir, 'shift.json'), 16384)).text);
  const { runId, started, config } = manifest;
  if (
    typeof runId !== 'string' ||
    !runPattern.test(runId) ||
    !integer(started) ||
    started > 8.64e15 - 21600000
  )
    throw Error('Unavailable');
  const { rounds, interval } = config;
  if (!(rounds === 1 && interval === 0) && !(rounds === 73 && interval === 300)) throw Error('Unavailable');
  let log;
  try {
    await directory(publicRuns);
    log = await readLog(join(publicRuns, `${runId}.jsonl`), cache);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await directory(join(dir, 'runs'));
    log = await readLog(join(dir, 'runs', `${runId}.jsonl`), cache);
  }
  return { runId, started, rounds, interval, status: await alive(dir, cache), log };
}

async function latestRun(cache) {
  await directory(publicRuns);
  const names = await readdir(publicRuns);
  const runId = names
    .filter((name) => name.endsWith('.jsonl') && runPattern.test(name.slice(0, -6)))
    .sort()
    .at(-1)
    ?.slice(0, -6);
  if (!runId) throw Error('Unavailable');
  const log = await readLog(join(publicRuns, `${runId}.jsonl`), cache);
  const first = log.events.find((event) => event.step === 'round.started');
  if (!first) throw Error('Unavailable');
  return { runId, started: Date.parse(first.timestamp), rounds: 73, interval: 300, status: null, log };
}

async function snapshot(cache) {
  const dir = process.env.CRASHLAB_LIVE_DIR;
  const run = dir === undefined ? await latestRun(cache) : await configuredRun(dir, cache);
  const { runId, started, rounds, interval, status, log } = run;
  const events = log.events;
  return {
    data: { runId, started, interval, rounds, now: Date.now(), alive: status, events },
    signature: `${runId}:${started}:${interval}:${rounds}:${status}:${log.signature}`,
  };
}

async function readSnapshot(cache) {
  try {
    return await snapshot(cache);
  } catch {
    return { data: { error: 'No active run', now: Date.now() }, signature: 'absent' };
  }
}

export function serveLive(_req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  let closed = false,
    timer,
    previous,
    lastSent = 0;
  const cache = {};
  const cleanup = () => {
    closed = true;
    clearTimeout(timer);
  };
  res.once('close', cleanup);
  res.once('error', cleanup);
  const resume = () => {
    if (!closed) poll();
  };
  async function poll() {
    try {
      const { data, signature } = await readSnapshot(cache);
      if (closed) return;
      const changed = signature !== previous;
      if (changed || Date.now() - lastSent >= 5000) {
        if (!changed) delete data.events;
        // Never queue another snapshot while a large one is draining.
        if (res.writableNeedDrain) {
          res.once('drain', resume);
          return;
        }
        res.write(`data: ${JSON.stringify(data)}\n\n`);
        previous = signature;
        lastSent = Date.now();
      }
    } catch {
      cleanup();
      res.destroy();
    }
    if (!closed) timer = setTimeout(poll, 1000);
  }
  poll();
}
