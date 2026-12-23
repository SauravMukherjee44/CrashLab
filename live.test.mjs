import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { appendFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEvents, serveLive } from './live.mjs';

const base = { timestamp: '2026-12-23T12:26:23.670Z', step: 'round.started', round: 1 };
const line = (value) => `${JSON.stringify(value)}\n`;

test('only newline-committed valid JSON entries are included', () => {
  assert.deepEqual(parseEvents(line(base) + '{broken}\n' + JSON.stringify({ ...base, round: 2 })), [base]);
  assert.deepEqual(parseEvents(JSON.stringify(base)), []);
  assert.deepEqual(parseEvents(line(base) + '{"step":'), [base]);
  assert.deepEqual(parseEvents('null\n[]\n42\n'), []);
  assert.deepEqual(parseEvents(`${JSON.stringify(base)}\r\n`), [base]);
});

test('private fields and raw model, process, and repair text never survive', () => {
  const entry = {
    ...base,
    step: 'model.response',
    role: 'explorer',
    content: 'PRIVATE',
    prompt: 'PRIVATE',
    candidate: '/private/candidate',
    pid: 123,
    stderr: 'PRIVATE',
    error: 'PRIVATE',
    proposal: { secret: 'PRIVATE' },
    nextNodeIds: ['PRIVATE'],
    observed: { secret: 'PRIVATE' },
    authoritative: false,
    repairFailed: true,
  };
  assert.deepEqual(parseEvents(line(entry)), [{ ...base, step: 'model.response', role: 'explorer' }]);
});

test('values are validated rather than merely allowing property names', () => {
  const entry = {
    ...base,
    seed: -1,
    role: 'PRIVATE',
    decision: 'PRIVATE',
    phase: 'running',
    signal: 'PRIVATE',
    caseId: '../../private',
    failed: ['PRIVATE'],
    pass: 'true',
    ok: {},
    mergeAllowed: 1,
    total: 1.5,
    passed: '4',
    fixedCount: null,
    regressedCount: Infinity,
    verifiedPassed: false,
  };
  assert.deepEqual(parseEvents(line(entry)), [base]);
  for (const invalid of [
    { ...base, step: 'PRIVATE' },
    { ...base, timestamp: 'PRIVATE' },
    { ...base, timestamp: '2026-99-99T12:26:23.670Z' },
  ]) {
    assert.deepEqual(parseEvents(line(invalid)), []);
  }
});

test('known public fields retain their validated types', () => {
  const entry = {
    ...base,
    step: 'repair.verification',
    seed: 42,
    role: 'auditor',
    decision: 'resume',
    phase: 'after_superstep',
    caseId: 'afterCommit-baseline-candidate',
    pass: false,
    ok: true,
    signal: null,
    verifiedPassed: 12,
    fixedCount: 4,
    regressedCount: 0,
    passed: 12,
    total: 12,
    failed: ['beforeWrite-candidate-baseline', 'none-baseline-candidate'],
    mergeAllowed: false,
  };
  assert.deepEqual(parseEvents(line(entry)), [entry]);
  assert.equal(parseEvents(line({ ...base, signal: 'SIGKILL', phase: 'finished' }))[0].signal, 'SIGKILL');
});

async function* packets(body) {
  let pending = '';
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    const frames = (pending + chunk).split('\n\n');
    pending = frames.pop();
    for (const frame of frames) yield JSON.parse(frame.slice(6));
  }
}

test('live stream handles large logs, committed appends, idle heartbeats and a missing worker', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'crashlab-stream-'));
  const server = createServer(serveLive);
  const original = process.env.CRASHLAB_LIVE_DIR;
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    if (original === undefined) delete process.env.CRASHLAB_LIVE_DIR;
    else process.env.CRASHLAB_LIVE_DIR = original;
    await rm(dir, { recursive: true, force: true });
  });
  process.env.CRASHLAB_LIVE_DIR = dir;
  const runId = '2000-01-01T00-00-00-000Z';
  const manifest = {
    runId,
    started: Date.parse(base.timestamp),
    config: { rounds: 73, interval: 300, candidate: 'PRIVATE' },
  };
  await writeFile(join(dir, 'shift.json'), JSON.stringify(manifest));
  await mkdir(join(dir, 'runs'));
  const path = join(dir, 'runs', runId + '.jsonl');
  await writeFile(path, line(base).repeat(1100) + JSON.stringify({ ...base, round: 2, content: 'PRIVATE' }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/live`, {
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.headers.get('content-type'), 'text/event-stream');
  const stream = packets(response.body);
  const first = (await stream.next()).value;
  assert.equal(first.events.length, 1100);
  assert.equal(first.alive, false);
  assert.equal(first.runId, runId);
  await appendFile(path, '\n');
  const update = (await stream.next()).value;
  assert.equal(update.events.length, 1101);
  assert.deepEqual(update.events.at(-1), { ...base, round: 2 });
  assert.ok(!JSON.stringify(update).includes('PRIVATE'));
  const heartbeat = (await stream.next()).value;
  assert.equal(heartbeat.events, undefined);
  assert.ok(heartbeat.now > update.now);
  await stream.return();
});
