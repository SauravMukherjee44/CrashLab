import { randomUUID, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { RepoError } from './github.mjs';
import { snapshot } from './snapshot.mjs';

const exec = promisify(execFile);
const node = 'node@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f';
const python = 'python@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e';
const script = (name) => readFileSync(new URL('./runners/' + name, import.meta.url), 'utf8');
const runners = {
  'Node 24': [node, 'node', '-e', script('node.cjs')],
  'Python 3.13': [python, 'python', '-I', '-B', '-c', script('python.py')],
};

export async function setupImages() {
  for (const image of [node, python]) {
    await exec('docker', ['pull', image], { timeout: 180000 });
    console.log('Ready', image);
  }
}

function runtime(suite) {
  if (/\.[cm]?[jt]s$/.test(suite.filename) && suite.code.includes('node:test')) return 'Node 24';
  if (suite.filename.endsWith('.py') && suite.code.includes('unittest')) return 'Python 3.13';
  return null;
}

const pending = new Map();
export function register(suite) {
  const runner = runtime(suite);
  if (!runner) return { ...suite, runner };
  if (suite.files.some((f) => f.path === suite.filename)) {
    const start = suite.filename.lastIndexOf('/') + 1;
    const filename = suite.filename.slice(0, start) + 'generated_' + suite.filename.slice(start);
    suite = { ...suite, filename };
  }
  const ticket = randomUUID();
  const expires = Date.now() + 30 * 60 * 1000;
  if (pending.size >= 8) pending.delete(pending.keys().next().value);
  pending.set(ticket, { suite, runner, expires });
  setTimeout(() => pending.delete(ticket), expires - Date.now()).unref();
  return { ...suite, runner, ticket, expires };
}

export function sandboxArgs(name, runner) {
  return [
    'run',
    '--rm',
    '--pull=never',
    '-i',
    '--init',
    '--name',
    name,
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user=65534:65534',
    '--pids-limit=48',
    '--cpus=1',
    '--memory=256m',
    '--memory-swap=256m',
    '--ulimit=nofile=256:256',
    '--ulimit=core=0:0',
    '--log-driver=none',
    '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777',
    '--workdir=/tmp',
    ...runners[runner],
  ];
}

async function localDocker(dir) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  try {
    const { stdout } = await exec(
      'docker',
      ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
      { timeout: 4500, env },
    );
    const address = stdout.trim();
    if (address.startsWith('unix:///'))
      return { env: { PATH: env.PATH, HOME: dir, DOCKER_CONFIG: dir, DOCKER_HOST: address }, cwd: dir };
  } catch {
    /* No local engine. */
  }
  throw new RepoError(
    'Start a local Docker engine and run npm run sandbox:setup. No host execution is available.',
    503,
  );
}

async function runContainer(runner, payload) {
  const name = 'crashlab-' + randomUUID();
  const dir = await mkdtemp(join(tmpdir(), 'crashlab-engine-'));
  try {
    const opts = await localDocker(dir);
    const task = exec('docker', sandboxArgs(name, runner), {
      ...opts,
      timeout: 20000,
      maxBuffer: 128 * 1024,
      killSignal: 'SIGKILL',
    });
    task.child.stdin.on('error', () => {
      /* Report startup errors through the process result. */
    });
    task.child.stdin.end(payload);
    try {
      const { stdout, stderr } = await task;
      return { stdout, stderr, exit: 0 };
    } catch (error) {
      await exec('docker', ['rm', '-f', name], { ...opts, timeout: 5000 }).catch(() => {
        /* --rm may have removed it. */
      });
      if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
        return { stop: 'Output limit reached (128 KiB).' };
      if (error.killed) return { stop: 'Timed out after 20 seconds.' };
      if (!Number.isInteger(error.code) || error.code === 125)
        throw new RepoError(
          'Docker could not start the sandbox. Check the local engine and run npm run sandbox:setup.',
          503,
        );
      return { stdout: error.stdout, stderr: error.stderr, exit: error.code };
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const marker = 'CRASHLAB_RESULT ';
function parseEvent(line) {
  try {
    const item = JSON.parse(line.slice(marker.length));
    if (
      typeof item.name === 'string' &&
      typeof item.detail === 'string' &&
      ['passed', 'failed', 'error', 'skipped'].includes(item.status)
    )
      return item;
  } catch {
    /* Treat unknown messages as ordinary output. */
  }
  return null;
}

function caseResult(id, events) {
  const matching = events.filter((event) => {
    const ids = event.name.match(/CL[0-9]+/g);
    return ids?.length === 1 && ids[0] === id;
  });
  if (matching.length !== 1)
    return {
      id,
      status: 'unknown',
      detail: 'Expected a single test named ' + id + '. Check the runner output.',
    };
  const { status, detail } = matching[0];
  return { id, status, detail: detail.slice(0, 5000) };
}

export function outcome(tests, result) {
  const lines = (result.stdout || '').split('\n');
  const events = lines
    .filter((line) => line.startsWith(marker))
    .map(parseEvent)
    .filter(Boolean);
  const cases = tests.map((test) => caseResult(test.id, events));
  const failed = cases.filter((c) => c.status === 'failed').length;
  const passed = cases.filter((c) => c.status === 'passed').length;
  const clean = result.exit === 0 && events.length === tests.length && passed === tests.length;
  const completeFailure =
    failed > 0 && result.exit === 1 && events.length === tests.length && passed + failed === tests.length;
  const status = clean ? 'passed' : completeFailure ? 'failed' : 'incomplete';
  const log = [
    result.stop,
    result.stderr,
    ...lines.map((line) => {
      const event = line.startsWith(marker) && parseEvent(line);
      return event ? [event.status, event.name, event.detail].join(' ') : line;
    }),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(-16000);
  return { status, cases, passed, failed, log, exit: result.exit ?? null };
}

export async function withSuite(input, operation) {
  const item = pending.get(input.ticket);
  if (!item || item.expires < Date.now() || item.suite.repo !== input.repo || item.suite.sha !== input.sha)
    throw new RepoError('Suite unavailable or expired. Generate tests again for this revision.', 410);
  if (item.busy) throw new RepoError('This suite is busy. Wait for the current operation.', 409);
  item.busy = true;
  try {
    return await operation(item);
  } finally {
    item.busy = false;
  }
}

let running = false;
export async function runVariant(item, files, run = runContainer) {
  if (running) throw new RepoError('Another sandbox is running.', 409);
  running = true;
  try {
    const { suite, runner } = item;
    if (files.has(suite.filename) || !suite.tests.every((test) => files.has(test.path)))
      throw new RepoError(
        'A source file is missing or the generated filename is already in use. Regenerate the suite.',
        422,
      );
    const payload = JSON.stringify({
      filename: suite.filename,
      files: [...files, [suite.filename, suite.code]],
    });
    const start = performance.now();
    const result = await run(runner, payload);
    const testHash = createHash('sha256').update(suite.code).digest('hex');
    return {
      ...outcome(suite.tests, result),
      testHash,
      runner,
      duration: Math.round(performance.now() - start),
      ranAt: new Date().toISOString(),
    };
  } finally {
    running = false;
  }
}

export async function executeSuite(input, load = snapshot, run = runContainer) {
  if (input.execute !== true) throw new RepoError('Confirm sandbox execution.', 403);
  return withSuite(input, async (item) => {
    if (!item.files) {
      const { files } = await load(item.suite.repo, item.suite.sha);
      if (item.suite.demo) {
        const source = files.get('live.mjs');
        if (!source?.includes('lines.pop();')) throw new RepoError('Demo source unavailable.', 422);
        files.set(
          'live.mjs',
          source.replace('lines.pop(); // Wait for a newline before exposing the last record.', ''),
        );
      }
      item.files = files;
    }
    const result = await runVariant(item, item.files, run);
    item.before = result;
    item.fix = null;
    return result;
  });
}
