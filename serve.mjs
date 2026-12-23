import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { experiments } from './experiments.mjs';
import { repositoryRoute } from './repository.mjs';
import { serveLive } from './live.mjs';

const hosts = new Set(['localhost:4173', '127.0.0.1:4173']);
const files = new Map([
  ['/fix.js', ['fix.js', 'text/javascript; charset=utf-8']],
  ['/research.js', ['research.js', 'text/javascript; charset=utf-8']],
  ['/research.css', ['research.css', 'text/css; charset=utf-8']],
  ['/benchmarks.json', ['benchmarks.json', 'application/json']],
  ['/home.js', ['home.js', 'text/javascript; charset=utf-8']],
  ['/simulations.js', ['simulations.js', 'text/javascript; charset=utf-8']],
  ['/home.css', ['home.css', 'text/css; charset=utf-8']],
  ['/analysis.js', ['analysis.js', 'text/javascript; charset=utf-8']],
  ['/analysis.css', ['analysis.css', 'text/css; charset=utf-8']],
  ['/repo.css', ['repo.css', 'text/css; charset=utf-8']],
  ['/repo.js', ['repo.js', 'text/javascript; charset=utf-8']],
  ['/console.css', ['console.css', 'text/css; charset=utf-8']],
  ['/console.js', ['console.js', 'text/javascript; charset=utf-8']],
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/ui.css', ['ui.css', 'text/css; charset=utf-8']],
  ['/ui.js', ['ui.js', 'text/javascript; charset=utf-8']],
  ['/evidence.json', ['evidence.json', 'application/json']],
]);
const publicDir = new URL('./public/', import.meta.url);
const candidate = fileURLToPath(new URL('./candidate.mjs', import.meta.url));
let replaying = false;
const server = createServer(async (req, res) => {
  const send = (status, body, type = 'text/plain; charset=utf-8') => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(body);
  };
  try {
    if (!hosts.has(req.headers.host)) return send(403, 'Invalid Host');
    if (req.headers.origin !== undefined && req.headers.origin !== `http://${req.headers.host}`) return send(403, 'Forbidden');
    if (req.method === 'POST' && ['/api/repo/inspect','/api/repo/run','/api/repo/sources','/api/repo/generate','/api/repo/sandbox','/api/repo/demo','/api/repo/repair','/api/repo/publish','/api/repo/progress'].includes(req.url)) return await repositoryRoute(req, send);
    if (req.method === 'GET' && req.url === '/api/live') return serveLive(req, res);
    if (req.method === 'GET' && files.has(req.url)) {
      const [name, type] = files.get(req.url);
      return send(200, await readFile(new URL(name, publicDir)), type);
    }
    if (req.method !== 'POST' || req.url !== '/api/replay') return send(404, 'Not found');
    // Origin must be explicitly present and match the requesting loopback host.
    if (req.headers.origin !== `http://${req.headers.host}` || req.headers['x-crashlab'] !== 'replay') {
      return send(403, 'Forbidden');
    }
    if (req.headers['transfer-encoding'] || (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0')) {
      return send(400, 'Empty body required');
    }
    for await (const chunk of req) {
      if (chunk.length) return send(400, 'Empty body required');
    }
    if (replaying) return send(409, 'Replay already running');
    replaying = true;
    let directory;
    try {
      directory = await mkdtemp(join(tmpdir(), 'crashlab-ui-'));
      const start = performance.now();
      const result = experiments({ directory, candidate, seed: 20261223, round: 0 });
      const payload = { passed: result.passed, total: result.total, failed: result.failed,
        durationMs: performance.now() - start, cases: result.results.map(({ id, pass }) => ({ id, pass })) };
      await rm(directory, { recursive: true, force: true });
      directory = undefined;
      send(200, JSON.stringify(payload), 'application/json');
    } finally {
      try { if (directory) await rm(directory, { recursive: true, force: true }); }
      finally { replaying = false; }
    }
  } catch (error) {
    if (!res.headersSent) send(error.code === 'ENOENT' ? 404 : 500, error.code === 'ENOENT' ? 'Not found' : 'Replay or file read failed');
    else res.destroy();
  }
});
server.requestTimeout = 10000;
server.headersTimeout = 10000;
server.listen(4173, '127.0.0.1');
