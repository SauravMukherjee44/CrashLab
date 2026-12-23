import { RepoError, parseRepo } from './github.mjs';
import { withSuite } from './sandbox.mjs';

export function canPublish(repo) {
  return Boolean(
    process.env.CRASHLAB_PR_TOKEN && process.env.CRASHLAB_PR_REPO?.toLowerCase() === repo.toLowerCase(),
  );
}

export function pullRequest(suite, fix) {
  const total = suite.tests.length;
  const body = [
    '## Recovery fix',
    fix.reason,
    '',
    '## CrashLab verification',
    'Base commit `' + suite.sha + '`',
    '',
    '| Test | Before | After |',
    '| --- | --- | --- |',
    ...suite.tests.map(
      (test, i) =>
        '| ' + test.id + ' | ' + fix.before.cases[i].status + ' | ' + fix.after.cases[i].status + ' |',
    ),
    '',
    'The same ' +
      total +
      ' checks ran in fresh ' +
      fix.after.runner +
      ' containers. Test file SHA-256 `' +
      fix.after.testHash +
      '`.',
    '',
    'Tirion proposed this implementation change. The generated tests and runner logs are excluded. Review the recovery assumptions and run project CI before merging.',
  ].join('\n');
  return { title: fix.title, body, base: suite.branch, head: fix.branch, draft: true };
}

function api(repo, transport) {
  const prefix = 'https://api.github.com/repos/' + parseRepo(repo);
  return async (path, body) => {
    let response;
    try {
      response = await transport(prefix + path, {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
        headers: {
          'User-Agent': 'CrashLab',
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + process.env.CRASHLAB_PR_TOKEN,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (response.status === (body ? 201 : 200)) return await response.json();
    } catch {
      throw new RepoError('GitHub did not confirm the request. Check the repository before retrying.', 502);
    }
    if ([401, 403, 404].includes(response.status))
      throw new RepoError('Check PR access, repository permissions and the target branch.', 403);
    throw new RepoError(
      'GitHub rejected this operation. Check the branch and draft pull request settings.',
      409,
    );
  };
}

function validSha(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{40}$/.test(value))
    throw new RepoError('GitHub returned an invalid revision.', 502);
  return value;
}

async function requireTip(request, suite) {
  const target = await request('/branches/' + encodeURIComponent(suite.branch));
  if (target.name !== suite.branch || target.commit?.sha !== suite.sha)
    throw new RepoError(
      'The default branch no longer matches the tested commit. Refresh refs, regenerate and retest its latest revision.',
      409,
    );
  return validSha(target.commit.commit?.tree?.sha);
}

async function verifySource(request, item, base) {
  const { fix, files } = item;
  const result = await request('/git/trees/' + base + '?recursive=1');
  const entry = result.tree?.find((e) => e.path === fix.path);
  if (!entry || entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode))
    throw new RepoError(
      'Could not confirm a regular file at this revision. Download the patch instead.',
      409,
    );
  const blob = await request('/git/blobs/' + validSha(entry.sha));
  if (
    blob.encoding !== 'base64' ||
    !Buffer.from(blob.content, 'base64').equals(Buffer.from(files.get(fix.path)))
  )
    throw new RepoError(
      'GitHub source differs from the tested snapshot. Generate and retest this revision.',
      409,
    );
  return entry.mode;
}

async function pushBranch(request, item) {
  const { suite, fix } = item;
  const base = await requireTip(request, suite);
  const mode = await verifySource(request, item, base);
  const tree = await request('/git/trees', {
    base_tree: base,
    tree: [{ path: fix.path, type: 'blob', mode, content: fix.updated }],
  });
  const commit = await request('/git/commits', {
    message: fix.title,
    tree: validSha(tree.sha),
    parents: [suite.sha],
  });
  const sha = validSha(commit.sha);
  await requireTip(request, suite);
  const ref = 'refs/heads/' + fix.branch;
  fix.attempted = true;
  const result = await request('/git/refs', { ref, sha });
  if (result.ref !== ref || result.object?.sha !== sha)
    throw new RepoError('GitHub did not confirm the new branch.', 502);
  fix.commit = sha;
}

function checkRequest(input, item) {
  const { suite, fix } = item;
  if (suite.demo || !fix?.verified || !suite.branch || fix.id !== input.fixId || item.before !== fix.before)
    throw new RepoError('Only the latest verified repair on a real revision can be submitted.', 409);
  if (
    input.publish !== true ||
    input.reviewed !== true ||
    input.branch !== fix.branch ||
    input.base !== suite.branch
  )
    throw new RepoError('Review the exact diff and confirm the source and target branches.', 403);
  if (!canPublish(suite.repo))
    throw new RepoError(
      'Configure a repository-specific PR token on the server or use the downloaded patch.',
      403,
    );
}

export async function publishRepair(input, transport = fetch) {
  return withSuite(input, async (item) => {
    checkRequest(input, item);
    const { suite, fix } = item;
    if (fix.pull) return fix.pull;
    const request = api(suite.repo, transport);
    if (!fix.attempted) await pushBranch(request, item);
    if (!fix.commit)
      throw new RepoError(
        'An earlier branch request was not confirmed. Inspect the branch on GitHub before continuing.',
        409,
      );
    try {
      const head = await request('/git/ref/heads/' + fix.branch);
      if (head.object?.sha !== fix.commit)
        throw new RepoError('The proposed branch changed. Inspect it on GitHub.', 409);
      await requireTip(request, suite);
      const pr = await request('/pulls', pullRequest(suite, fix));
      if (
        !Number.isSafeInteger(pr.number) ||
        pr.number < 1 ||
        pr.head?.sha !== fix.commit ||
        pr.base?.ref !== suite.branch
      )
        throw new RepoError('Check the pull request on GitHub before proceeding.', 502);
      fix.pull = {
        number: pr.number,
        url: 'https://github.com/' + suite.repo + '/pull/' + pr.number,
        commit: fix.commit,
      };
      return fix.pull;
    } catch (error) {
      throw new RepoError(
        'Branch ' +
          fix.branch +
          ' exists. ' +
          error.message +
          ' Check GitHub for an existing PR before retrying.',
        409,
      );
    }
  });
}
