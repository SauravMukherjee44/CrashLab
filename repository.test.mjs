import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { keyFromFile, resolveRequest, runCheck, validateKey, inspectRepository } from './repository.mjs';
import { RepoError } from './github.mjs';

const repo = 'team/orders';
const sha = 'a'.repeat(40);
const fixture = {
  repo,
  mode: 'files',
  baseline: { sha, path: 'crashlab.json' },
  candidate: { sha, path: 'crashlab.json' },
};
const testRule = '{tenant}:{orderId}';
const config = { baseline: '{orderId}', candidate: testRule };

test('accept only standalone key expressions and supported placeholders', async () => {
  for (const side of ['baseline', 'candidate']) {
    const path = side + '.mjs';
    const code = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.equal(keyFromFile(path, code, side), config[side]);
    assert.throws(() => keyFromFile(path, code + '\nconsole.log(42)', side), RepoError);
    assert.equal(
      keyFromFile('key.json', JSON.stringify({ reservationKey: config[side] }), side),
      config[side],
    );
  }
  for (const key of [null, '', '{nested}', '123\n', '{orderId}{foo}', '${tenant}', 'a'.repeat(121)])
    assert.throws(() => validateKey(key), RepoError);
  for (const value of ['orderId.toString()', '`arg${orderId + 1}`', '`${tenant}`', '`{orderId}`']) {
    assert.throws(
      () => keyFromFile('test.js', 'export const reservationKey = ({ orderId }) => ' + value, 'baseline'),
      RepoError,
    );
  }
});
test('inspection returns only commit metadata and eligible file names', async () => {
  const replies = [
    { full_name: repo, default_branch: 'main', private: false },
    [{ sha, commit: { message: 'Title\nbody' } }],
    [{ name: 'main', commit: { sha } }],
    {
      tree: [
        { type: 'blob', size: 60, path: 'keys.mjs' },
        { type: 'blob', size: 10, path: 'README.md' },
      ],
    },
  ];
  const project = await inspectRepository(repo, async () => replies.shift());
  assert.deepEqual(project.files, ['keys.mjs']);
  assert.equal(project.commits[0].subject, 'Title');
});
test('one pinned revision and one shared file produce independent baseline and candidate checks', async () => {
  const calls = [];
  const spec = await resolveRequest(fixture, async (name, path) => {
    assert.equal(name, repo);
    calls.push(path);
    if (path.startsWith('/commits/')) return { sha };
    return {
      type: 'file',
      encoding: 'base64',
      content: Buffer.from(JSON.stringify(config)).toString('base64'),
      size: 90,
    };
  });
  assert.deepEqual(calls, ['/commits/' + sha + '?per_page=1', '/contents/crashlab.json?ref=' + sha]);
  assert.equal(spec.candidate.key, testRule);
  const result = await runCheck(spec);
  assert.equal(result.total, 12);
  assert.equal(result.passed, 8);
  assert.ok(
    result.cases
      .filter((entry) => !entry.pass)
      .every((entry) => entry.first !== entry.retry && entry.audit[0].actual.quantity === 8),
  );
  assert.ok(!JSON.stringify(result).includes('sqlite'));
});
test('manual rules use real commits without reading files and never fall back to sample data', async () => {
  const choice = { sha, key: '{orderId}' };
  const spec = await resolveRequest(
    { repo, mode: 'manual', baseline: choice, candidate: choice },
    async (_repo, path) => {
      assert.equal(path, '/commits/' + sha + '?per_page=1');
      return { sha };
    },
  );
  assert.equal(spec.mode, 'manual');
  const result = await runCheck(spec);
  assert.equal(result.passed, 12);
  assert.equal(result.cases.length, 12);
});
test('missing rules, mismatched revisions and unsafe paths are rejected', async () => {
  await assert.rejects(
    resolveRequest(fixture, async () => ({ sha: 'b'.repeat(40) })),
    RepoError,
  );
  for (const path of ['../bad.json', 'bad.json?ref=main', 'url#bad.js', '/bad.js', '%2e%2e/a.js']) {
    await assert.rejects(
      resolveRequest({ ...fixture, baseline: { sha, path }, candidate: { sha, path } }, async () => ({
        sha,
      })),
      RepoError,
    );
  }
  assert.throws(() => keyFromFile('key.json', '{}', 'baseline'), RepoError);
});
