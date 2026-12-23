import { repairSuite } from './fix.mjs';
import { publishRepair } from './publish.mjs';
import demo from './runners/repair-demo.json' with { type: 'json' };
import { executeSuite, register } from './sandbox.mjs';
import { generateSuite, sourceIndex, pinnedSha as checkSha } from './discovery.mjs';
import { Worker } from 'node:worker_threads';
import { github, parseRepo, RepoError } from './github.mjs';

const maxFile = 16 * 1024;
function filePath(value) {
  if (typeof value !== 'string' || value.length > 240 || !/\.(?:m?js|ts|json)$/.test(value)) return false;
  return value.split('/').every((part) => /^[a-zA-Z0-9_.@-]+$/.test(part) && part !== '.' && part !== '..');
}

async function listFiles(repo, sha, read) {
  try {
    const result = await read(repo, '/git/trees/' + sha + '?recursive=1');
    const files = result.tree
      .filter(
        (item) =>
          item.type === 'blob' && item.mode !== '120000' && item.size <= maxFile && filePath(item.path),
      )
      .map((item) => item.path)
      .sort(
        (a, b) =>
          Number(/crashlab|reservation|candidate|baseline/i.test(b)) -
          Number(/crashlab|reservation|candidate|baseline/i.test(a)),
      )
      .slice(0, 200);
    return { files, analysis: sourceIndex(result.tree) };
  } catch {
    // Large trees can exceed GitHub's response limit. The path fields also accept typed paths.
    return { files: [], analysis: sourceIndex([]) };
  }
}

export async function inspectRepository(input, read = github) {
  const repo = parseRepo(input);
  const info = await read(repo, '');
  const [history, branches] = await Promise.all([
    read(repo, '/commits?per_page=12'),
    read(repo, '/branches?per_page=50'),
  ]);
  if (!history.length)
    throw new RepoError('This repository has no commits. Push a commit before connecting.');
  const commits = history.map((item) => ({
    sha: checkSha(item.sha),
    subject: item.commit.message.split('\n')[0].slice(0, 100),
  }));
  const refs = branches.map((item) => ({ name: item.name, sha: checkSha(item.commit.sha) }));
  const { files, analysis } = await listFiles(repo, commits[0].sha, read);
  return {
    repo: info.full_name,
    private: info.private,
    branch: info.default_branch,
    commits,
    refs,
    files,
    analysis,
  };
}

// Treat repository files as data. Unknown JS, imports and expressions are rejected.
export function validateKey(key) {
  if (typeof key !== 'string' || !key.length || key.length > 120)
    throw new RepoError('Enter a key format of at most 120 characters.');
  const literal = key.replaceAll('{orderId}', '').replaceAll('{tenant}', '').replaceAll('{quantity}', '');
  if (!/^[A-Za-z0-9_:/.-]*$/.test(literal))
    throw new RepoError('Use {orderId}, {tenant}, {quantity} and simple letters, numbers or separators.');
  return key;
}

function readModule(source) {
  const compact = source.trim().replace(/;$/, '').trim();
  const prefix = /^export const reservationKey\s*=\s*\(\s*\{([^}]+)\}\s*\)\s*=>/;
  const match = prefix.exec(compact);
  if (!match) return null;
  const names = match[1].split(',').map((x) => x.trim());
  const fields = ['tenant', 'orderId', 'quantity'];
  if (new Set(names).size !== names.length || !names.every((name) => fields.includes(name))) return null;
  const expr = compact.slice(match[0].length).trim();
  if (names.includes(expr) && expr !== 'quantity') return '{' + expr + '}';
  if (!expr.startsWith('`') || !expr.endsWith('`') || expr.length < 3) return null;
  const body = expr.slice(1, -1);
  const parts = body.split(/(\$\{[a-zA-Z]+\})/);
  if (
    !parts.every((part, i) => (i % 2 ? names.includes(part.slice(2, -1)) : /^[A-Za-z0-9_:/.-]*$/.test(part)))
  )
    return null;
  return body.replaceAll('$', '');
}

export function keyFromFile(path, source, side) {
  let rule;
  if (path.endsWith('.json')) {
    let config;
    try {
      config = JSON.parse(source);
    } catch {
      throw new RepoError('The key configuration is not valid JSON.');
    }
    rule = config?.[side] ?? config?.reservationKey;
  } else {
    rule = readModule(source);
  }
  if (!rule)
    throw new RepoError(
      'No supported ' +
        side +
        ' key in ' +
        path +
        '. Use a standalone reservationKey export or add crashlab.json as shown below.',
    );
  return validateKey(rule);
}

async function resolveSide(repo, side, choice, manual, read) {
  const sha = checkSha(choice?.sha);
  const revision = await read(repo, '/commits/' + sha + '?per_page=1');
  if (revision.sha !== sha)
    throw new RepoError('GitHub returned a different commit. Reconnect the repository.');
  if (manual) return { sha, key: validateKey(choice.key) };
  const path = choice.path;
  if (!filePath(path)) throw new RepoError('Enter a repository-relative .js, .mjs, .ts or .json path.');
  const file = await read(repo, '/contents/' + path + '?ref=' + sha);
  if (
    file.type !== 'file' ||
    file.encoding !== 'base64' ||
    file.size > maxFile ||
    typeof file.content !== 'string'
  ) {
    throw new RepoError('Choose a readable key file up to 16 KB.');
  }
  const source = Buffer.from(file.content, 'base64').toString('utf8');
  return { sha, path, key: keyFromFile(path, source, side) };
}

export async function resolveRequest(request, read = github) {
  const repo = parseRepo(request.repo);
  const manual = request.mode === 'manual';
  if (!manual && request.mode !== 'files') throw new RepoError('Select a key source.');
  const memo = new Map();
  const cached = (name, path) => {
    if (!memo.has(path)) memo.set(path, read(name, path));
    return memo.get(path);
  };
  const [baseline, candidate] = await Promise.all(
    ['baseline', 'candidate'].map((side) => resolveSide(repo, side, request[side], manual, cached)),
  );
  return { repo, mode: request.mode, baseline, candidate };
}

export function runCheck(spec) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./repository-run.mjs', import.meta.url), {
      workerData: { baseline: spec.baseline.key, candidate: spec.candidate.key },
      env: {},
      execArgv: [],
    });
    const fail = () =>
      reject(new RepoError('The local check could not complete. No report was produced.', 500));
    worker.once('message', resolve);
    worker.once('error', fail);
    worker.once('exit', fail);
  });
}

async function body(req) {
  if (req.headers['content-type'] !== 'application/json') throw new RepoError('JSON required.', 415);
  let content = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    content += chunk;
    if (content.length > 8192) throw new RepoError('Request too large.', 413);
  }
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    throw new RepoError('Invalid JSON.');
  }
  if (!data || typeof data.repo !== 'string') throw new RepoError('Enter a GitHub repository.');
  return data;
}

let checking = false;
async function runRepository(input) {
  if (checking) throw new RepoError('Another repository check is running. Try again shortly.', 409);
  checking = true;
  try {
    const spec = await resolveRequest(input);
    return { ...spec, ...(await runCheck(spec)) };
  } finally {
    checking = false;
  }
}

const progress = new Map();
async function generate(input) {
  const job = input.job;
  if (progress.has(job)) throw new RepoError('Analysis already running.', 409);
  const update = (label) => progress.set(job, label);
  update('Reading the pinned revision');
  try {
    return register(await generateSuite(input, github, undefined, undefined, update));
  } finally {
    progress.delete(job);
  }
}

async function runDemo(input) {
  if (input.repo !== demo.repo || input.execute !== true)
    throw new RepoError('Confirm the sandbox exercise.', 403);
  const suite = register(demo);
  const execution = await executeSuite({ ...suite, execute: true });
  return { ...suite, status: execution.status, execution };
}

async function dispatch(url, input) {
  switch (url) {
    case '/api/repo/inspect':
      return inspectRepository(input.repo);
    case '/api/repo/run':
      return runRepository(input);
    case '/api/repo/sources':
      return listFiles(parseRepo(input.repo), checkSha(input.sha), github);
    case '/api/repo/generate':
      return generate(input);
    case '/api/repo/progress':
      return { stage: progress.get(input.job) ?? '' };
    case '/api/repo/demo':
      return runDemo(input);
    case '/api/repo/repair':
      return repairSuite(input);
    case '/api/repo/publish':
      return publishRepair(input);
    case '/api/repo/sandbox':
      return executeSuite(input);
    default:
      throw new RepoError('Unknown operation.', 404);
  }
}

export async function repositoryRoute(req, send) {
  const json = (status, value) => send(status, JSON.stringify(value), 'application/json');
  // serve.mjs rejects every mismatched Origin. Also reject missing origins on these POSTs.
  if (!req.headers.origin || req.headers['x-crashlab'] !== 'repository')
    return json(403, { error: 'Forbidden' });
  try {
    const input = await body(req);
    const result = await dispatch(req.url, input);
    json(200, result);
  } catch (error) {
    if (error instanceof RepoError) return json(error.status, { error: error.message });
    json(500, { error: 'Could not read this repository. Please try again.' });
  }
}
