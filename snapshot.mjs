import { isUtf8 } from 'node:buffer';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { extract } from 'tar-stream';
import { parseRepo, RepoError } from './github.mjs';
import { classify, maxBytes } from './source.mjs';

const MiB = 1024 * 1024;
const oversized = () =>
  new RepoError('Revision exceeds the local archive budget. Use selected files for a smaller analysis.', 413);

async function* bounded(stream, limit) {
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes > limit) throw oversized();
    yield chunk;
  }
}

function regularPath(header) {
  if (header.type !== 'file' || header.size > maxBytes || !header.name.includes('/')) return null;
  const path = header.name.slice(header.name.indexOf('/') + 1);
  return classify(path) ? path : null;
}

async function collect(archive) {
  const files = new Map();
  let entries = 0,
    total = 0,
    bytes = 0;
  for await (const entry of archive) {
    if (++entries > 50000) throw oversized();
    if (entry.header.type !== 'directory') total++;
    const path = regularPath(entry.header);
    const chunks = [];
    for await (const chunk of entry) {
      if (path) chunks.push(chunk);
    }
    if (!path) continue;
    const data = Buffer.concat(chunks);
    if (data.includes(0) || !isUtf8(data)) continue;
    bytes += data.length;
    if (bytes > 8 * MiB) throw oversized();
    if (files.has(path)) throw new RepoError('Ambiguous duplicate in GitHub archive.', 422);
    files.set(path, data.toString('utf8'));
  }
  return { files, total };
}

export async function unpack(body) {
  const archive = extract();
  const reading = collect(archive).catch((error) => {
    archive.destroy(error);
    throw error;
  });
  const loading = pipeline(
    bounded(body, 16 * MiB),
    createGunzip(),
    (stream) => bounded(stream, 64 * MiB),
    archive,
  );
  const [snapshot] = await Promise.all([reading, loading]);
  return snapshot;
}

async function archiveUrl(repo, sha, signal) {
  const configured = process.env.CRASHLAB_GITHUB_REPO?.toLowerCase() === repo.toLowerCase();
  if (!configured || !process.env.CRASHLAB_GITHUB_TOKEN)
    return 'https://codeload.github.com/' + repo + '/tar.gz/' + sha;
  const response = await fetch('https://api.github.com/repos/' + repo + '/tarball/' + sha, {
    headers: { Authorization: 'Bearer ' + process.env.CRASHLAB_GITHUB_TOKEN, 'User-Agent': 'CrashLab' },
    redirect: 'manual',
    signal,
  });
  if (response.status !== 302)
    throw new RepoError('GitHub denied archive access. Check Contents permissions.', 403);
  const url = new URL(response.headers.get('location'));
  if (url.origin !== 'https://codeload.github.com' || url.username || url.password)
    throw new RepoError('Unexpected GitHub archive location.', 502);
  return url;
}

export async function snapshot(input, sha) {
  const repo = parseRepo(input);
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new RepoError('Invalid revision.');
  const signal = AbortSignal.timeout(30000);
  try {
    const url = await archiveUrl(repo, sha, signal);
    const response = await fetch(url, { signal, redirect: 'error' });
    if (response.status !== 200)
      throw new RepoError(
        'GitHub could not supply this revision. Check the commit and repository permissions.',
        422,
      );
    return await unpack(response.body);
  } catch (error) {
    if (error instanceof RepoError) throw error;
    throw new RepoError('Could not read the pinned GitHub archive. Try again or choose specific files.', 502);
  }
}
