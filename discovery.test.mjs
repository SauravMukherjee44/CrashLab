import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, sourceIndex, generateSuite } from './discovery.mjs';
import { validateSuite } from './tirion-analysis.mjs';
import { RepoError } from './github.mjs';

const input = { repo: 'sample/project', sha: 'c'.repeat(40), paths: ['src/store.py'], consent: true };
const files = [
  {
    path: 'src/store.py',
    kind: 'source',
    lines: [
      [1, 'def save(value):'],
      [2, '    return write(value)'],
    ],
  },
];
const suite = {
  summary: 'A local store writes records.',
  framework: 'pytest',
  filename: 'tests/test_recovery.py',
  tests: [
    {
      id: 'CL01',
      path: 'src/store.py',
      line: 2,
      title: 'Interrupted save',
      fault: 'First write stops.',
      impact: 'The record can be lost.',
      expected: 'Retry stores one copy.',
    },
  ],
  code: 'def test_CL01():\n    assert retry_after_interruption() == 1',
};
const mockRead = async (repo, path) => {
  assert.equal(repo, input.repo);
  if (!path) return { private: false };
  assert.equal(path, '/contents/src/store.py?ref=' + input.sha);
  const source = 'def save(value):\n    return write(value)\npassword = "omitted-value"';
  return {
    type: 'file',
    encoding: 'base64',
    size: source.length,
    content: Buffer.from(source).toString('base64'),
  };
};

test('source discovery ranks application logic, tests and manifests across languages', () => {
  for (const path of [
    'src/Service.java',
    'store.py',
    'lib/queue.rb',
    'src/main.rs',
    'lib/calc.go',
    'src/Sync.cs',
    'client.tsx',
    'worker.php',
  ])
    assert.equal(classify(path), 'source');
  for (const path of [
    '.env',
    'private-key.js',
    '../secret.py',
    'vendor/test.go',
    'target/foo.js',
    'http://outside.net/file.py',
    'src/config.js?ref=main',
    'test%2fpath.py',
  ])
    assert.equal(classify(path), null);
  const tree = [
    'pyproject.toml',
    'README.md',
    'tests/test_main.py',
    'src/store.py',
    'src/lib.py',
    'src/queue.py',
    'main.py',
    'src/utils.py',
    'secret.py',
  ].map((path) => ({ path, type: 'blob', size: 500 }));
  tree.push({ path: 'worker.js', type: 'blob', mode: '120000', size: 12 });
  const index = sourceIndex(tree);
  assert.equal(index.selected.length, 5);
  for (const path of ['src/store.py', 'src/queue.py', 'tests/test_main.py', 'pyproject.toml'])
    assert.ok(index.selected.includes(path));
  assert.ok(!index.choices.includes('worker.js'));
});

test('generation pins the revision, filters sensitive lines and returns source-linked drafts only', async () => {
  const result = await generateSuite(input, mockRead, async (prompt) => {
    assert.ok(prompt.includes('return write(value)'));
    assert.ok(!prompt.includes('omitted-value'));
    return JSON.stringify(suite);
  });
  assert.equal(result.status, 'unexecuted');
  assert.equal(result.tests[0].evidence, 'return write(value)');
  assert.equal(result.sha, input.sha);
  assert.equal(result.files[0].lines, 2);
});

test('invalid paths, missing approval and private sources fail before provider invocation', async () => {
  const reject = () => assert.fail('Unexpected provider call');
  for (const change of [
    { sha: 'main' },
    { consent: false },
    { paths: ['secrets.js'] },
    { paths: ['package.json'] },
    { paths: ['../write.go'] },
    { paths: Array(6).fill('read.js') },
  ]) {
    await assert.rejects(generateSuite({ ...input, ...change }, mockRead, reject), RepoError);
  }
  await assert.rejects(
    generateSuite(input, async () => ({ private: true }), reject),
    /private source/,
  );
});
test('reject nonexistent evidence, unknown files, unsafe paths, missing test IDs and empty responses', () => {
  for (const patch of [
    { filename: '../bad.js' },
    { tests: [] },
    { code: 'other' },
    { tests: [{ ...suite.tests[0], line: 3 }] },
    { tests: [{ ...suite.tests[0], path: 'made-up.ts' }] },
  ]) {
    assert.throws(() => validateSuite(JSON.stringify({ ...suite, ...patch }), files), RepoError);
  }
  assert.throws(() => validateSuite('unavailable', files), RepoError);
  assert.throws(() => validateSuite('{"unavailable":"Need source"}', files), /Need source/);
});
test('concurrent generations are bounded and a failed provider never substitutes sample results', async () => {
  let fail;
  const pending = generateSuite(
    input,
    mockRead,
    () =>
      new Promise((resolve, reject) => {
        fail = reject;
      }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(generateSuite(input, mockRead), /already generating/);
  fail(new RepoError('Provider unavailable'));
  await assert.rejects(pending, /Provider unavailable/);
  const fresh = await generateSuite(input, mockRead, async () => JSON.stringify(suite));
  assert.equal(fresh.tests[0].id, 'CL01');
});
