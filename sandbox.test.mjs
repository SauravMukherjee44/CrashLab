import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { pack } from 'tar-stream';
import { unpack } from './snapshot.mjs';
import { register, executeSuite, sandboxArgs, outcome } from './sandbox.mjs';
import { analyzeRevision } from './review.mjs';
import { generateSuite } from './discovery.mjs';

const base = { repo: 'sample/example', sha: 'a'.repeat(40), scope: 'repository', consent: true };
const suite = {
  ...base,
  files: [{ path: 'queue.js' }],
  filename: 'recover.test.mjs',
  framework: 'node:test',
  summary: 'Queue persists updates.',
  tests: [
    {
      id: 'CL01',
      title: 'retry',
      path: 'queue.js',
      line: 1,
      impact: 'loss',
      expected: 'one update',
      fault: 'failure',
    },
  ],
  code: "import test from 'node:test'; test('CL01',()=>{})",
};
const load = async () => ({ files: new Map([['queue.js', 'export const count=1;']]), total: 1 });
const event = (status, name = 'CL01') => 'CRASHLAB_RESULT ' + JSON.stringify({ name, status, detail: 'log' });

test('GitHub archive accepts only regular supported paths and never follows links', async () => {
  const archive = pack();
  for (const name of ['src/queue.js', '../outside.py', 'vendor/main.js', 'secret.js', 'notes.md'])
    archive.entry({ name: 'project/' + name }, 'ok');
  archive.entry({ name: 'project/link.js', type: 'symlink', linkname: 'src/queue.js' });
  archive.entry({ name: 'project/raw.js' }, Buffer.from([0, 1]));
  archive.finalize();
  const chunks = [];
  for await (const chunk of archive) chunks.push(chunk);
  const { files, total } = await unpack([gzipSync(Buffer.concat(chunks))]);
  assert.equal(total, 7);
  assert.deepEqual([...files], [['src/queue.js', 'ok']]);
});

test('repository scope passes every eligible file beyond five, with filtered source', async () => {
  const data = await load();
  for (let i = 0; i < 12; i++)
    data.files.set('file' + i + '.js', 'const id=' + i + ';\nconst token="omit_me"');
  data.total = 15;
  const result = await generateSuite(
    base,
    async () => ({ private: false }),
    async (prompt) => {
      assert.ok(prompt.includes('file11.js'));
      assert.ok(!prompt.includes('omit_me'));
      return JSON.stringify(suite);
    },
    async () => data,
  );
  assert.equal(result.files.length, 13);
  assert.equal(result.total, 15);
  await assert.rejects(
    generateSuite(base, async () => ({ private: true }), assert.fail, assert.fail),
    /private source/,
  );
});

test('multi-pass synthesis keeps original line numbers and rejects invented map targets', async () => {
  const data = await load();
  data.files.set('other.js', 'const n = 123;\n'.repeat(6500));
  const phases = [];
  const result = await analyzeRevision(
    data,
    async (prompt) => {
      if (prompt.startsWith('Map this'))
        return JSON.stringify({
          summary: 'queue operation',
          targets: [
            { path: 'queue.js', line: 1, reason: 'interrupted' },
            { path: 'imaginary.js', line: 200, reason: 'ignore' },
          ],
        });
      assert.ok(prompt.includes('interrupted'));
      assert.ok(!prompt.includes('imaginary.js'));
      return JSON.stringify(suite);
    },
    (label) => phases.push(label),
  );
  assert.ok(result.batches >= 2);
  assert.equal(phases.length, result.batches + 1);
  assert.equal(result.files[1].lines, 6500);
  assert.equal(result.tests[0].evidence, 'export const count=1;');
});

test('sandbox accepts only a server-issued suite with matching repo, revision and explicit execution', async () => {
  const { ticket } = register(suite);
  const input = { ...base, ticket, execute: true };
  for (const patch of [
    { ticket: 'missing' },
    { repo: 'other/name' },
    { sha: 'b'.repeat(40) },
    { execute: false },
  ]) {
    await assert.rejects(executeSuite({ ...input, ...patch }, assert.fail, assert.fail), /expired|Confirm/);
  }
  const r = await executeSuite(
    { ...input, code: 'client code', filename: 'outside.js' },
    load,
    async (runtime, payload) => {
      assert.equal(runtime, 'Node 24');
      assert.equal(JSON.parse(payload).filename, suite.filename);
      assert.ok(!payload.includes('client code'));
      return { exit: 0, stdout: event('passed') };
    },
  );
  assert.equal(r.status, 'passed');
  assert.equal(register({ ...suite, filename: 'test.go' }).runner, null);
});

test('runtime configuration is offline, non-root, resource-limited and has no host mounts', () => {
  for (const runner of ['Node 24', 'Python 3.13']) {
    const args = sandboxArgs('crashlab-example', runner);
    for (const flag of [
      '--network=none',
      '--cap-drop=ALL',
      '--read-only',
      '--user=65534:65534',
      '--pids-limit=48',
      '--memory=256m',
      '--pull=never',
      '--rm',
    ])
      assert.ok(args.includes(flag));
    assert.ok(!args.some((a) => /^(-v|--mount|--volume|--privileged)/.test(a)));
  }
});

test('timeouts, missing dependencies, duplicate results and nonzero exits cannot pass', () => {
  for (const result of [
    { stop: 'timeout' },
    { exit: 1, stderr: 'ModuleNotFoundError' },
    { exit: 0, stdout: event('passed') + '\n' + event('passed') },
    { exit: 1, stdout: event('passed') },
    { exit: 0, stdout: event('skipped') },
  ]) {
    assert.equal(outcome(suite.tests, result).status, 'incomplete');
  }
  assert.equal(outcome(suite.tests, { exit: 1, stdout: event('failed') }).failed, 1);
});

if (process.env.CRASHLAB_DOCKER_TESTS === '1') {
  test('real containers return assertion evidence for both native runners', async () => {
    const examples = [
      [
        'crash.test.mjs',
        "import test from 'node:test';import assert from 'node:assert/strict';test('CL01',()=>assert.equal(3,4))",
      ],
      [
        'test_crash.py',
        'import unittest\nclass Test(unittest.TestCase):\n    def test_CL01(self): self.assertEqual(3,4)',
      ],
    ];
    for (const [filename, code] of examples) {
      const { ticket } = register({ ...suite, filename, code });
      const result = await executeSuite({ ...base, execute: true, ticket }, load);
      assert.equal(result.status, 'failed');
      assert.match(result.cases[0].detail, /AssertionError/);
    }
  });
}
