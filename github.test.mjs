import test from 'node:test';
import assert from 'node:assert/strict';
import { github, parseRepo, RepoError } from './github.mjs';

const json = (value) => new Response(JSON.stringify(value));
const failure = (status) => (error) => error instanceof RepoError && error.status === status;

test('repository inputs are validated without URL normalization', () => {
  assert.equal(parseRepo('Owner/repo'), 'Owner/repo');
  assert.equal(parseRepo('https://github.com/Owner/repo.git/'), 'Owner/repo');
  for (const input of [
    null,
    '',
    ' owner/repo',
    'owner/repo\n',
    'owner/..',
    'owner/.',
    '-owner/repo',
    'owner-/repo',
    'owner--name/repo',
    'owner/repo/extra',
    'http://github.com/owner/repo',
    'https://other.test/owner/repo',
    'https://github.com:443/owner/repo',
    'https://user@github.com/owner/repo',
    'https://github.com/owner/../repo',
    'https://github.com/owner/%2e%2e',
    'https://github.com/owner/repo?q=1',
    'https://github.com/owner/repo#hash',
    'https://github.com/own\ter/repo',
    'owner/repo\\extra',
  ]) {
    assert.throws(() => parseRepo(input), failure(400), String(input));
  }
  const error = new RepoError('Invalid');
  assert.equal(error.status, 400);
});

test('fixed-origin GET and scoped environment authentication', async () => {
  const previousToken = process.env.CRASHLAB_GITHUB_TOKEN;
  const previousRepo = process.env.CRASHLAB_GITHUB_REPO;
  try {
    process.env.CRASHLAB_GITHUB_TOKEN = 'secret-test-token';
    process.env.CRASHLAB_GITHUB_REPO = 'OWNER/REPO';
    for (const [repo, authorized] of [
      ['owner/repo', true],
      ['other/repo', false],
    ]) {
      const result = await github(repo, '/issues?state=open', {
        fetch: async (url, init) => {
          assert.equal(url, `https://api.github.com/repos/${repo}/issues?state=open`);
          assert.equal(init.method, 'GET');
          assert.equal(init.redirect, 'error');
          assert.equal(init.headers.Accept, 'application/vnd.github+json');
          assert.equal(init.headers['User-Agent'], 'CrashLab');
          assert.equal(init.headers.Authorization, authorized ? 'Bearer secret-test-token' : undefined);
          assert.ok(init.signal instanceof AbortSignal);
          return json({ ok: true });
        },
      });
      assert.deepEqual(result, { ok: true });
    }
  } finally {
    if (previousToken === undefined) delete process.env.CRASHLAB_GITHUB_TOKEN;
    else process.env.CRASHLAB_GITHUB_TOKEN = previousToken;
    if (previousRepo === undefined) delete process.env.CRASHLAB_GITHUB_REPO;
    else process.env.CRASHLAB_GITHUB_REPO = previousRepo;
  }
});

test('invalid suffixes never fetch', async () => {
  for (const suffix of ['issues', '/../other', '/%2e%2e/other', '/bad\npath', '/bad\\path']) {
    await assert.rejects(
      github('owner/repo', suffix, {
        fetch: () => assert.fail('must not fetch'),
      }),
      failure(400),
    );
  }
});

test('HTTP failures are sanitized including private and rate-limited responses', async () => {
  for (const [upstream, expected] of [
    [301, 502],
    [401, 403],
    [403, 403],
    [404, 404],
    [429, 429],
    [500, 502],
  ]) {
    await assert.rejects(
      github('owner/repo', '', {
        fetch: async () => new Response('SECRET upstream details', { status: upstream }),
      }),
      (error) => failure(expected)(error) && !error.message.includes('SECRET'),
    );
  }
});

test('network failures and malformed JSON do not disclose upstream details', async () => {
  for (const fetch of [
    async () => {
      throw new Error('SECRET');
    },
    async () => new Response('SECRET'),
    async () => ({ status: 0 }),
  ]) {
    await assert.rejects(
      github('owner/repo', '', { fetch }),
      (error) => failure(502)(error) && !error.message.includes('SECRET'),
    );
  }
});

test('streaming byte limit applies without content-length', async () => {
  let cancelled = false;
  await assert.rejects(
    github('owner/repo', '', {
      fetch: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(3 * 1024 * 1024));
              controller.enqueue(new Uint8Array(1));
            },
            cancel() {
              cancelled = true;
            },
          }),
        ),
    }),
    failure(502),
  );
  assert.equal(cancelled, true);
  await assert.rejects(
    github('owner/repo', '', {
      fetch: async () => new Response('{}', { headers: { 'content-length': '3145729' } }),
    }),
    failure(502),
  );
});
