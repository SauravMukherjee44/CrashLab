import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
const [dbPath, versionPath, encoded, boundary, mode] = process.argv.slice(2);
const order = JSON.parse(encoded);
// GitHub checks pass a validated template. Only trusted CLI runs import modules.
const reservationKey = mode === 'template'
  ? input => versionPath.replaceAll('{orderId}', input.orderId).replaceAll('{tenant}', input.tenant).replaceAll('{quantity}', String(input.quantity))
  : (await import(pathToFileURL(versionPath))).reservationKey;
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS reservations (reservation_key TEXT PRIMARY KEY, tenant TEXT NOT NULL, order_id TEXT NOT NULL, quantity INTEGER NOT NULL)');
if (boundary === 'beforeWrite') process.kill(process.pid, 'SIGKILL');
db.exec('BEGIN IMMEDIATE');
db.prepare('INSERT OR IGNORE INTO reservations VALUES (?, ?, ?, ?)').run(reservationKey(order), order.tenant, order.orderId, order.quantity);
db.exec('COMMIT');
if (boundary === 'afterCommit') process.kill(process.pid, 'SIGKILL');
db.close();
process.stdout.write('ACK');
