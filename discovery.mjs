import { github, parseRepo, RepoError } from './github.mjs';
import { askTirion, buildPrompt, validateSuite } from './tirion-analysis.mjs';

import { classify, maxBytes, excerpt } from './source.mjs';
export { classify } from './source.mjs';
import { snapshot } from './snapshot.mjs';
import { analyzeRevision } from './review.mjs';
function rank(path) {
  const name = path.split('/').at(-1);
  let score = 0;
  if (
    /retry|persist|store|save|queue|stream|cache|worker|upload|sync|checkpoint|transaction|runner|ledger|database|job|process|client/i.test(
      name,
    )
  )
    score += 12;
  if (
    /service|handler|dispatch|controller|api|server|index|live|main|request|batch|task|write|import|repository/i.test(
      name,
    )
  )
    score += 7;
  if (/^src\//.test(path)) score += 3;
  if (/demo|example|mock|sample|docs|config|types|constants/i.test(path)) score -= 9;
  return score - path.split('/').length;
}
export function sourceIndex(tree) {
  const files = [];
  for (const item of tree) {
    if (item.type !== 'blob' || item.mode === '120000' || item.size > maxBytes || item.size === 0) continue;
    const kind = classify(item.path);
    if (kind) files.push({ path: item.path, kind, score: rank(item.path) });
  }
  files.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const take = (kind, n) =>
    files
      .filter((f) => f.kind === kind)
      .slice(0, n)
      .map((f) => f.path);
  const sources = take('source', 160);
  const support = [...take('test', 1), ...take('manifest', 1)];
  const selected = [...sources.slice(0, 5 - support.length), ...support];
  return {
    total: files.length,
    selected,
    choices: [...sources, ...take('test', 30), ...take('manifest', 10)],
  };
}

async function readExcerpt(repo, sha, path, read) {
  const kind = classify(path);
  if (!kind) throw new RepoError('Unsupported or sensitive source path. Choose a different file.');
  const file = await read(repo, '/contents/' + path + '?ref=' + sha);
  if (
    file.type !== 'file' ||
    file.encoding !== 'base64' ||
    typeof file.content !== 'string' ||
    file.size > maxBytes
  )
    throw new RepoError('Choose UTF-8 source files of at most 512 KB.');
  const bytes = Buffer.from(file.content, 'base64');
  if (bytes.includes(0) || bytes.length > maxBytes) throw new RepoError('Binary or oversized file selected.');
  const lines = excerpt(bytes.toString('utf8'), kind);
  return { path, kind, lines };
}

export function pinnedSha(sha) {
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha))
    throw new RepoError('Choose a commit or enter its 40-character SHA.');
  return sha;
}

let generating = false;
export async function generateSuite(input, read = github, ask = askTirion, load = snapshot, update) {
  const repo = parseRepo(input.repo);
  const sha = pinnedSha(input.sha);
  const paths = input.paths;
  const whole = input.scope === 'repository';
  if (
    !whole &&
    (!Array.isArray(paths) ||
      new Set(paths).size !== paths.length ||
      !paths.some((p) => classify(p) === 'source') ||
      !paths.every(classify))
  ) {
    throw new RepoError('Select distinct supported files, including at least one implementation.');
  }
  if (input.consent !== true) throw new RepoError('Confirm sharing the selected excerpts with Tirion.', 403);
  if (generating) throw new RepoError('Tirion is already generating tests. Try again when it finishes.', 409);
  generating = true;
  try {
    const meta = await read(repo, '');
    if (meta.private !== false && input.privateConsent !== true)
      throw new RepoError('Confirm private source sharing before generating.', 403);
    const base = {
      repo,
      sha,
      branch: meta.default_branch,
      private: meta.private !== false,
      status: 'unexecuted',
    };
    if (whole) {
      const result = await analyzeRevision(await load(repo, sha), ask, update);
      return { ...base, ...result, generatedAt: new Date().toISOString() };
    }
    if (paths.length > 25) throw new RepoError('Use repository scope for larger selections.', 413);
    const files = [];
    for (const path of paths) {
      files.push(await readExcerpt(repo, sha, path, read));
    }
    const excerpts = files.filter((file) => file.lines.length);
    if (!excerpts.some((f) => f.kind === 'source'))
      throw new RepoError('No readable implementation lines. Choose a different file.', 422);
    const suite = validateSuite(await ask(buildPrompt(excerpts)), excerpts);
    return {
      ...base,
      scope: 'selected',
      generatedAt: new Date().toISOString(),
      files: excerpts.map((f) => ({ path: f.path, lines: f.lines.length })),
      ...suite,
    };
  } finally {
    generating = false;
  }
}
