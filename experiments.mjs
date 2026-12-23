import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
export function atomic(path, value) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2));
  renameSync(`${path}.tmp`, path);
}
export function experiments({ directory, candidate, keys, seed, round, choice, log = () => {} }) {
  if (!keys) candidate = resolve(candidate);
  const trial = Math.abs(Number(seed) + round * 16);
  const quantity = 1 + trial % 7;
  const redeliveries = 1 + trial % 4;
  const orders = [1, 2].map(n => ({ tenant: `tenant-${trial % 3}`, orderId: `${seed}-${round}-purchase-${n}`, quantity }));
  const retryOrders = Math.floor(trial/4)%2 ? [...orders].reverse() : orders;
  const versions = keys ?? { baseline: join(root, 'baseline.mjs'), candidate };
  const results = [];
  const boundaries = ['beforeWrite', 'afterCommit', 'none'];
  // Advice selects execution order only; every risk is always measured.
  if (boundaries.includes(choice)) boundaries.unshift(...boundaries.splice(boundaries.indexOf(choice), 1));
  for (const boundary of boundaries) for (const first of Object.keys(versions)) for (const retry of Object.keys(versions)) {
    const id = `${boundary}-${first}-${retry}`;
    const dir = join(directory, id);
    mkdirSync(dir, { recursive: true });
    const output = join(dir, 'result.json');
    if (existsSync(output)) { results.push(JSON.parse(readFileSync(output, 'utf8'))); continue; }
    // An unfinished case starts from a clean isolated ledger, never a partial replay.
    const dbPath = join(dir, 'ledger.sqlite');
    for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath + suffix, { force: true });
    const exits = [];
    function invoke(version, order, point) {
      const args = [join(root, 'worker.mjs'), dbPath, versions[version], JSON.stringify(order), point];
      if (keys) args.push('template');
      const p = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 10000 });
      const expectedSignal = point === 'none' ? null : 'SIGKILL';
      const ok = !p.error && p.signal === expectedSignal && (expectedSignal ? p.status === null : p.status === 0 && p.stdout === 'ACK');
      const exit = { version, orderId: order.orderId, boundary: point, status: p.status, signal: p.signal, expectedSignal, acknowledged: p.stdout === 'ACK', ok, error: p.error?.message, stderr: p.stderr };
      exits.push(exit);
      log('worker.exit', { caseId: id, ...exit });
    }
    for (const order of orders) invoke(first, order, boundary);
    // Acknowledged deliveries ('none') are intentionally redelivered too.
    for (let n = 0; n < redeliveries; n++) for (const order of retryOrders) invoke(retry, order, 'none');
    const db = new DatabaseSync(dbPath);
    const rows = db.prepare('SELECT * FROM reservations ORDER BY order_id, reservation_key').all();
    db.close();
    const audit = orders.map(order => {
      const effects = rows.filter(row => row.tenant === order.tenant && row.order_id === order.orderId);
      const actual = { count: effects.length, quantity: effects.reduce((n, row) => n + row.quantity, 0) };
      return { order, expected: { count: 1, quantity }, actual, pass: actual.count === 1 && actual.quantity === quantity };
    });
    const pass = exits.every(e => e.ok) && audit.every(a => a.pass) && rows.length === orders.length;
    const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`;
    const result = { id, first, retry, boundary, pass, redeliveries, audit, rows, exits, replay: keys ? undefined : `CRASHLAB_MODEL=offline ${quote(process.execPath)} ${quote(join(root, 'replay.mjs'))} --seed ${seed} --round ${round} --candidate ${quote(candidate)}` };
    atomic(output, result);
    log('experiment.finished', { caseId: id, pass, observed: { count: rows.length, quantity: rows.reduce((n, row) => n + row.quantity, 0) }, expected: { count: orders.length, quantity: orders.length * quantity }, evidence: `${id}/result.json` });
    results.push(result);
  }
  const summary = { total: results.length, passed: results.filter(r => r.pass).length, failed: results.filter(r => !r.pass).map(r => r.id), results };
  atomic(join(directory, 'evidence.json'), summary);
  return summary;
}
