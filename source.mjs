const manifest =
  /^(?:package\.json|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json|mix\.exs|pubspec\.yaml|requirements\.txt|Package\.swift|.*\.csproj)$/i;
const program =
  /\.(?:[cm]?[jt]sx?|py|rs|go|java|kt|kts|scala|groovy|cs|fs|vb|cpp|cc|c|h|hpp|rb|php|swift|m|mm|dart|exs?|erl|lua|clj|hs|ml|r|jl|pl|vue|svelte|astro|sql|sh|bash|zig|elm|sol|cr|html|css)$/i;
const skip =
  /(?:^|\/)(?:vendor|node_modules|dist|build|target|out|generated|coverage|fixtures|third_party|__snapshots__)(?:\/|$)|(?:credential|password|secret|private.key|token|\.env|\.min\.|\.generated\.|\.lock\.|\.d\.ts$)/i;
export const maxBytes = 512 * 1024;

export function classify(path) {
  if (typeof path !== 'string' || path.length > 230 || skip.test(path)) return null;
  const parts = path.split('/');
  if (!parts.every((s) => /^[a-zA-Z0-9_@-][a-zA-Z0-9._@-]*$/.test(s))) return null;
  if (manifest.test(parts.at(-1))) return 'manifest';
  if (!program.test(path)) return null;
  return /(?:^|[./_-])(?:__tests__|tests?|specs?)(?:[./_-]|$)|Test\.|_test\./.test(path) ? 'test' : 'source';
}
export function excerpt(source, kind, whole = false) {
  const rows = source.split(/\r?\n/);
  const budget = kind === 'source' ? 6500 : 2800;
  const positions = new Set();
  function include(start, count) {
    for (let i = Math.max(start, 0); i < Math.min(rows.length, start + count); i++) positions.add(i);
  }
  if (whole) include(0, rows.length);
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
    if (!whole && (used + line.length > budget || lines.length >= 180)) break;
    lines.push([i + 1, line]);
    used += line.length;
  }
  return lines.sort((a, b) => a[0] - b[0]);
}
