import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPatch } from 'diff';
import { register, executeSuite } from './sandbox.mjs';
import { repairSuite } from './fix.mjs';
import { publishRepair } from './publish.mjs';

const sha = 'a'.repeat(40),
  tree = 'b'.repeat(40),
  blob = 'c'.repeat(40),
  next = 'd'.repeat(40);
const path = 'src/store.js',
  repo = 'owner/project';
const original = 'export function read(rows){\r\n  return rows;\r\n}\r\n';
const changed = original.replace('return rows;', 'return rows.slice(0,-1);');
const proposal = {
  title: 'Defer the last row',
  reason: 'Avoid publishing incomplete rows.',
  path,
  start: 2,
  end: 2,
  replacement: '  return rows.slice(0,-1);',
};
const ask = async () => JSON.stringify(proposal);
const source = async () => ({
  files: new Map([
    [path, original],
    ['other.js', 'unrelated'],
  ]),
});
const cases = [
  { id: 'CL01', path, line: 2 },
  { id: 'CL02', path, line: 1 },
];
function outcome(status = 'failed') {
  return {
    exit: status === 'passed' ? 0 : 1,
    stdout: cases
      .map(
        ({ id }, i) =>
          'CRASHLAB_RESULT ' +
          JSON.stringify({
            name: id,
            status: i ? 'passed' : status,
            detail: 'assertion failed\nsecret=private-value',
          }),
      )
      .join('\n'),
  };
}

async function baseline(extra = {}, run = async () => outcome()) {
  const { ticket } = register({
    repo,
    sha,
    branch: 'main',
    files: [{ path }],
    tests: cases,
    filename: 'recovery.test.mjs',
    code: "import test from 'node:test';",
    ...extra,
  });
  const input = { repo, sha, ticket, execute: true, consent: true };
  await executeSuite(input, source, run);
  return input;
}
function approval(input, fix) {
  return { ...input, fixId: fix.id, base: 'main', branch: fix.branch, reviewed: true, publish: true };
}

test('fix changes only the cited source and replays the same complete test file in a fresh invocation', async () => {
  const calls = [];
  const run = async (runner, data) => {
    calls.push({ runner, files: new Map(JSON.parse(data).files) });
    return outcome(calls.length === 1 ? 'failed' : 'passed');
  };
  const input = await baseline({}, run);
  const result = await repairSuite(
    { ...input, code: 'invented', path: 'other.js' },
    async (prompt) => {
      assert.doesNotMatch(prompt, /unrelated|private-value/);
      return ask();
    },
    run,
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[0].runner, calls[1].runner);
  assert.equal(calls[0].files.get(path), original);
  assert.equal(calls[1].files.get(path), changed);
  assert.equal(calls[0].files.get('recovery.test.mjs'), calls[1].files.get('recovery.test.mjs'));
  assert.equal(result.before.testHash, result.after.testHash);
  assert.equal(result.before.failed, 1);
  assert.equal(result.after.passed, 2);
  assert.equal(result.verified, true);
  assert.equal(applyPatch(original, result.patch), changed);
  assert.equal(result.updated, undefined);
  assert.equal(result.pr.draft, true);
  assert.doesNotMatch(result.pr.body, /private-value/);
});

test('passing, incomplete and unapproved runs cannot request repairs', async () => {
  for (const status of ['passed', 'skipped', 'error']) {
    const input = await baseline({}, async () => outcome(status));
    await assert.rejects(repairSuite(input, assert.fail), /complete run/);
  }
  const input = await baseline({ private: true });
  await assert.rejects(repairSuite(input, assert.fail), /private/);
  await assert.rejects(repairSuite({ ...input, consent: false }, assert.fail), /Confirm/);
});

test('model cannot change tests, dependencies, uncited files or nonexistent lines', async () => {
  const input = await baseline();
  for (const patch of [
    { path: 'recovery.test.mjs' },
    { path: '../../other.js' },
    { path: 'other.js' },
    { path: 'package.json' },
    { end: 40 },
    { start: 0 },
    { replacement: '  return rows;' },
  ]) {
    await assert.rejects(
      repairSuite(input, async () => JSON.stringify({ ...proposal, ...patch }), assert.fail),
      /focused change/,
    );
  }
  await assert.rejects(
    repairSuite(input, async () => '{"unavailable":"Incorrect expectation"}', assert.fail),
    /Incorrect expectation/,
  );
});

test('failed replays, demo results and stale verification never reach GitHub', async () => {
  const input = await baseline();
  const fix = await repairSuite(input, ask, async () => outcome());
  assert.equal(fix.verified, false);
  await assert.rejects(publishRepair(approval(input, fix), assert.fail), /verified repair/);
  const { ticket } = register({
    repo,
    sha,
    branch: 'main',
    demo: true,
    files: [{ path }],
    tests: cases,
    filename: 'recovery.test.mjs',
    code: "import test from 'node:test';",
  });
  const demo = { ...input, ticket };
  await executeSuite(
    demo,
    async () => ({
      files: new Map([
        [path, original],
        ['live.mjs', 'lines.pop(); // Wait for a newline before exposing the last record.'],
      ]),
    }),
    async () => outcome(),
  );
  const simulated = await repairSuite(demo, ask, async () => outcome('passed'));
  assert.equal(simulated.verified, true);
  await assert.rejects(publishRepair(approval(demo, simulated), assert.fail), /verified repair/);
  const good = await repairSuite(input, ask, async () => outcome('passed'));
  await executeSuite(input, source, async () => outcome());
  await assert.rejects(publishRepair(approval(input, good), assert.fail), /verified repair/);
});

function mockGitHub(opts = {}) {
  const posts = [];
  const send = async (url, request) => {
    assert.ok(url.startsWith('https://api.github.com/repos/' + repo + '/'));
    assert.equal(request.redirect, 'error');
    const endpoint = url.split('/' + repo)[1];
    const body = request.body && JSON.parse(request.body);
    if (body) posts.push({ endpoint, body });
    const json = (data) => new Response(JSON.stringify(data), { status: body ? 201 : 200 });
    if (endpoint === '/branches/main')
      return json({ name: 'main', commit: { sha: opts.sha || sha, commit: { tree: { sha: tree } } } });
    if (endpoint === '/git/trees/' + tree + '?recursive=1')
      return json({ tree: [{ path, type: 'blob', mode: '100755', sha: blob }] });
    if (endpoint === '/git/blobs/' + blob)
      return json({ encoding: 'base64', content: Buffer.from(opts.source || original).toString('base64') });
    if (endpoint === '/git/trees' || endpoint === '/git/commits') return json({ sha: next });
    if (endpoint === '/git/refs') return json({ ref: body.ref, object: { sha: next } });
    if (endpoint.startsWith('/git/ref/heads/')) return json({ object: { sha: next } });
    if (endpoint === '/pulls') return json({ number: 17, base: { ref: 'main' }, head: { sha: next } });
    assert.fail(endpoint);
  };
  return { send, posts };
}

test('publishing requires the exact repository, explicit review, matching source and unchanged branch', async () => {
  process.env.CRASHLAB_PR_TOKEN = 'fake-test-only';
  process.env.CRASHLAB_PR_REPO = 'different/project';
  const input = await baseline();
  const fix = await repairSuite(input, ask, async () => outcome('passed'));
  const request = approval(input, fix);
  await assert.rejects(publishRepair(request, assert.fail), /repository-specific/);
  process.env.CRASHLAB_PR_REPO = repo;
  for (const patch of [
    { reviewed: false },
    { publish: false },
    { branch: 'main' },
    { base: 'other' },
    { fixId: 'old' },
  ])
    await assert.rejects(publishRepair({ ...request, ...patch }, assert.fail), /Review|verified repair/);
  for (const opts of [{ sha: next }, { source: 'changed' }]) {
    const api = mockGitHub(opts);
    await assert.rejects(publishRepair(request, api.send), /matches|differs/);
    assert.equal(api.posts.length, 0);
  }
  const api = mockGitHub();
  const pr = await publishRepair({ ...request, updated: 'forged', title: 'unexpected' }, api.send);
  assert.equal(pr.url, 'https://github.com/owner/project/pull/17');
  assert.deepEqual(await publishRepair(request, assert.fail), pr);
  assert.deepEqual(
    api.posts.map((x) => x.endpoint),
    ['/git/trees', '/git/commits', '/git/refs', '/pulls'],
  );
  assert.deepEqual(api.posts[0].body, {
    base_tree: tree,
    tree: [{ mode: '100755', content: changed, path, type: 'blob' }],
  });
  assert.deepEqual(api.posts[1].body.parents, [sha]);
  assert.equal(api.posts[2].body.ref, 'refs/heads/' + fix.branch);
  assert.deepEqual(api.posts[3].body, fix.pr);
});
