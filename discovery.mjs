import { github, parseRepo, RepoError } from './github.mjs';
import { askTirion, buildPrompt, validateSuite } from './tirion-analysis.mjs';

const manifest =
  /^(?:package\.json|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json|mix\.exs|pubspec\.yaml|requirements\.txt|Package\.swift|.*\.csproj)$/i;
const program =
  /\.(?:[cm]?[jt]sx?|py|rs|go|java|kt|kts|scala|groovy|cs|fs|vb|cpp|cc|c|h|hpp|rb|php|swift|m|mm|dart|exs?|erl|lua|clj|hs|ml|r|jl|pl|vue|svelte|astro|sql|sh|bash|zig|elm|sol|cr|html|css)$/i;
const skip =
  /(?:^|\/)(?:vendor|node_modules|dist|build|target|out|generated|coverage|fixtures|third_party|__snapshots__)(?:\/|$)|(?:credential|password|secret|private.key|token|\.env|\.min\.|\.generated\.|\.lock\.|\.d\.ts$)/i;
const maxBytes = 128 * 1024;

export function classify(path) {
  if (typeof path !== 'string' || path.length > 230 || skip.test(path)) return null;
  const parts = path.split('/');
  if (!parts.every((s) => /^[a-zA-Z0-9_@-][a-zA-Z0-9._@-]*$/.test(s))) return null;
  if (manifest.test(parts.at(-1))) return 'manifest';
  if (!program.test(path)) return null;
  return /(?:^|[./_-])(?:__tests__|tests?|specs?)(?:[./_-]|$)|Test\.|_test\./.test(path) ? 'test' : 'source';
}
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

function excerpt(source, kind) {
  const rows = source.split(/\r?\n/);
  const budget = kind === 'source' ? 6500 : 2800;
  const positions = new Set();
  function include(start, count) {
    for (let i = Math.max(start, 0); i < Math.min(rows.length, start + count); i++) positions.add(i);
  }
  include(0, 45);
  const cue =
    /await |catch\b|commit\b|rollback|rename|\.write\b|retry|enqueue|timeout|throw |except |yield |onError|\.save\(|\.send\(|export (?:async )?function /i;
  for (let i = 0; i < rows.length && positions.size < 600; i++) if (cue.test(rows[i])) include(i - 4, 13);
  include(0, 180);
  const lines = [];
  let used = 0;
  for (const i of positions) {
    const line = rows[i];
    if (
      !line.trim() ||
      line.length > 420 ||
      /(?:password|secret|token|api[_-]?key|authorization|bearer|credentials?|BEGIN .*PRIVATE KEY|https?:\/\/[^/ ]+@|[a-z0-9_=-]{48})/i.test(
        line,
      )
    )
      continue;
    if (used + line.length > budget || lines.length >= 180) break;
    lines.push([i + 1, line]);
    used += line.length;
  }
  return lines.sort((a, b) => a[0] - b[0]);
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
    throw new RepoError('Choose UTF-8 source files of at most 128 KB.');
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
export async function generateSuite(input, read = github, ask = askTirion) {
  const repo = parseRepo(input.repo);
  const sha = pinnedSha(input.sha);
  const paths = input.paths;
  if (
    !Array.isArray(paths) ||
    paths.length > 5 ||
    !paths.some((p) => classify(p) === 'source') ||
    !paths.every(classify)
  ) {
    throw new RepoError('Select up to five supported files, including at least one implementation.');
  }
  if (input.consent !== true) throw new RepoError('Confirm sharing the selected excerpts with Tirion.', 403);
  if (generating) throw new RepoError('Tirion is already generating tests. Try again when it finishes.', 409);
  generating = true;
  try {
    const meta = await read(repo, '');
    if (meta.private !== false && input.privateConsent !== true)
      throw new RepoError('Confirm private source sharing before generating.', 403);
    const files = await Promise.all([...new Set(paths)].map((path) => readExcerpt(repo, sha, path, read)));
    const excerpts = files.filter((file) => file.lines.length);
    if (!excerpts.some((f) => f.kind === 'source'))
      throw new RepoError('No readable implementation lines. Choose a different file.', 422);
    const suite = validateSuite(await ask(buildPrompt(excerpts)), excerpts);
    return {
      repo,
      sha,
      generatedAt: new Date().toISOString(),
      status: 'unexecuted',
      files: excerpts.map((f) => ({ path: f.path, lines: f.lines.length })),
      ...suite,
    };
  } finally {
    generating = false;
  }
}
