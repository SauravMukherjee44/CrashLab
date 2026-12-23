import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const versions = { baseline: join(root, 'baseline.mjs'), candidate: resolve(process.argv[3] || './candidate.mjs') };
const validVersion = v => v === 'baseline' || v === 'candidate';
const validBoundary = b => ['beforeWrite', 'afterCommit', 'none'].includes(b);
const integer = n => Number.isSafeInteger(n) && n >= 0;
const id = s => typeof s === 'string' && s.length > 0 && s.length <= 4096 && !/[\u0000-\u001f\u007f]/u.test(s);
function requireValue(ok) { if (!ok) throw new Error('Invalid evidence'); }
let replayCount = 0;

function parseEvidence(path) {
  const e = JSON.parse(readFileSync(path, 'utf8'));
  requireValue(e && Array.isArray(e.audit) && e.audit.length > 0 && Array.isArray(e.exits) && e.exits.length > 0);
  requireValue(validVersion(e.first) && validVersion(e.retry) && e.first !== e.retry && e.boundary === 'afterCommit');
  const orders = new Map();
  for (const a of e.audit) {
    const o = a?.order;
    requireValue(o && id(o.tenant) && id(o.orderId) && integer(o.quantity) && o.quantity > 0);
    requireValue(!orders.has(o.orderId) && a.expected?.count === 1 && a.expected?.quantity === o.quantity);
    requireValue(integer(a.actual?.count) && integer(a.actual?.quantity));
    orders.set(o.orderId, { tenant: o.tenant, orderId: o.orderId, quantity: o.quantity });
  }
  const events = e.exits.map(x => {
    requireValue(x && validVersion(x.version) && validBoundary(x.boundary) && id(x.orderId) && orders.has(x.orderId));
    const killed = x.boundary !== 'none';
    requireValue(x.ok === true && x.signal === (killed ? 'SIGKILL' : null) && x.status === (killed ? null : 0));
    requireValue(x.expectedSignal === x.signal && x.acknowledged === !killed);
    return { version: x.version, orderId: x.orderId, boundary: x.boundary };
  });
  requireValue(events.some(x => x.boundary === 'afterCommit') && events.some(x => x.version === 'baseline') && events.some(x => x.version === 'candidate'));
  return { events, orders, target: orders.values().next().value };
}

function replay(events, orders, target) {
  replayCount++;
  const directory = mkdtempSync(join(tmpdir(), 'crashlab-reduce-'));
  const ledger = join(directory, 'ledger.sqlite');
  let db;
  try {
    // Initialize even an empty trace: missing effects are never the predicate.
    db = new DatabaseSync(ledger);
    db.exec('CREATE TABLE reservations (reservation_key TEXT PRIMARY KEY, tenant TEXT NOT NULL, order_id TEXT NOT NULL, quantity INTEGER NOT NULL)');
    db.close(); db = undefined;
    for (const event of events) {
      const p = spawnSync(process.execPath, [join(root, 'worker.mjs'), ledger, versions[event.version], JSON.stringify(orders.get(event.orderId)), event.boundary], { encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 });
      const killed = event.boundary !== 'none';
      if (p.error || p.signal !== (killed ? 'SIGKILL' : null) || p.status !== (killed ? null : 0) || (!killed && p.stdout !== 'ACK')) {
        return { defect: false, valid: false, reason: 'worker-exit', status: p.status, signal: p.signal };
      }
    }
    db = new DatabaseSync(ledger);
    const rows = db.prepare('SELECT quantity FROM reservations WHERE tenant = ? AND order_id = ?').all(target.tenant, target.orderId);
    if (!rows.every(r => integer(r.quantity) && r.quantity > 0)) return { defect: false, valid: false, reason: 'invalid-ledger' };
    const units = rows.reduce((sum, row) => sum + row.quantity, 0);
    if (!integer(units)) return { defect: false, valid: false, reason: 'invalid-ledger' };
    return { defect: rows.length > 1, valid: true, count: rows.length, units, expectedUnits: target.quantity };
  } catch {
    return { defect: false, valid: false, reason: 'replay-error' };
  } finally {
    try { db?.close(); } finally { rmSync(directory, { recursive: true, force: true }); }
  }
}

function main() {
  if (process.argv.length < 3 || process.argv.length > 4) return { error: 'Usage: node reduce.mjs <result.json> [candidate.mjs]' };
  const { events: original, orders, target } = parseEvidence(process.argv[2]);
  const run = events => replay(events, orders, target);
  const initial = run(original);
  if (!initial.defect) return { reproduced: false, originalEventCount: original.length, observed: initial, reductionReplayCount: replayCount };
  let events = original.slice();
  let observed = initial;
  let changed;
  do {
    changed = false;
    for (let i = 0; i < events.length;) {
      const trial = events.filter((_, n) => n !== i);
      const result = run(trial);
      if (result.defect) { events = trial; observed = result; changed = true; }
      else i++;
    }
    for (let i = 0; i < events.length; i++) {
      if (events[i].boundary !== 'afterCommit') continue;
      const trial = events.map((event, n) => n === i ? { ...event, boundary: 'none' } : event);
      const result = run(trial);
      if (result.defect) { events = trial; observed = result; changed = true; }
    }
  } while (changed);
  const deletions = events.map((_, i) => run(events.filter((_, n) => n !== i)));
  const withoutCrash = run(events.map(event => ({ ...event, boundary: event.boundary === 'afterCommit' ? 'none' : event.boundary })));
  const sameVersion = Object.fromEntries(['baseline', 'candidate'].map(version => [version, run(events.map(event => ({ ...event, version })))]));
  return {
    reproduced: true, events, observed, expectedUnits: target.quantity,
    crashNeeded: withoutCrash.valid ? !withoutCrash.defect : null,
    withoutCrash, originalEventCount: original.length, reductionReplayCount: replayCount,
    minimality: { oneEventDeletionMinimal: deletions.every(r => r.valid && !r.defect), deletions },
    sameVersion,
  };
}

try { console.log(JSON.stringify(main())); }
catch { console.log(JSON.stringify({ error: 'Invalid or unreadable evidence, or local replay setup failed', reductionReplayCount: replayCount })); process.exitCode = 1; }
