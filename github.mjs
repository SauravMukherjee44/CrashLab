const MAX_BYTES = 3 * 1024 * 1024;

export class RepoError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'RepoError';
    this.status = status;
  }
}

export function parseRepo(input) {
  if (typeof input !== 'string' || input.length > 180) {
    throw new RepoError('Invalid GitHub repository.');
  }
  const match = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)\/?$/i.exec(input);
  if (!match) throw new RepoError('Invalid GitHub repository.');
  const [, owner, rawRepo] = match;
  const repo = rawRepo.replace(/\.git$/i, '');
  if (
    owner.length > 39 ||
    !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(owner) ||
    owner.includes('--') ||
    !repo ||
    repo.length > 100 ||
    repo === '.' ||
    repo === '..'
  ) {
    throw new RepoError('Invalid GitHub repository.');
  }
  return `${owner}/${repo}`;
}

function safeSuffix(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || !value.startsWith('/') || /[^a-zA-Z0-9./@_?=&-]/.test(value)) return false;
  return value
    .split('?')[0]
    .split('/')
    .every((part) => part !== '.' && part !== '..');
}
function checkResponse(response) {
  if (response?.redirected || !Number.isInteger(response?.status))
    throw new RepoError('Invalid GitHub response.', 502);
  switch (response.status) {
    case 200:
      return;
    case 401:
    case 403:
      throw new RepoError('GitHub denied access. Check repository permissions or the API rate limit.', 403);
    case 404:
      throw new RepoError(
        'GitHub could not find this repository, commit or path. Check the spelling and private access.',
        404,
      );
    case 409:
      throw new RepoError('The repository has no readable commit. Push your first commit and retry.', 409);
    case 429:
      throw new RepoError('GitHub rate limit exceeded. Try again later.', 429);
    default:
      throw new RepoError('GitHub request failed.', 502);
  }
}
async function readJson(response) {
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES))
    throw new RepoError('Invalid or oversized GitHub response.', 502);
  const chunks = [];
  let size = 0;
  for await (const value of response.body) {
    size += value.byteLength;
    if (size > MAX_BYTES) throw new RepoError('GitHub response too large.', 502);
    chunks.push(value);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

// Only server-generated endpoints on the fixed GitHub host are accepted.
export async function github(repoInput, suffix, options = {}) {
  const repo = parseRepo(repoInput);
  if (!safeSuffix(suffix)) throw new RepoError('Invalid GitHub request.');
  const headers = { 'User-Agent': 'CrashLab', Accept: 'application/vnd.github+json' };
  if (
    process.env.CRASHLAB_GITHUB_TOKEN &&
    process.env.CRASHLAB_GITHUB_REPO?.toLowerCase() === repo.toLowerCase()
  ) {
    headers.Authorization = 'Bearer ' + process.env.CRASHLAB_GITHUB_TOKEN;
  }
  const signal = AbortSignal.timeout(12000);
  try {
    const response = await (options.fetch ?? globalThis.fetch)(
      'https://api.github.com/repos/' + repo + suffix,
      { method: 'GET', redirect: 'error', headers, signal },
    );
    checkResponse(response);
    return await readJson(response);
  } catch (error) {
    if (error instanceof RepoError) throw error;
    if (signal.aborted) throw new RepoError('GitHub request timed out.', 504);
    throw new RepoError('GitHub request failed.', 502);
  }
}
