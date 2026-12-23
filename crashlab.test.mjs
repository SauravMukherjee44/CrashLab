import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { experiments } from './experiments.mjs';
test('real crashes expose only cross-release key divergence; persisted cases and patched replay are safe', () => {
  const directory = mkdtempSync(join(tmpdir(), 'crashlab-test-'));
  try {
    const run = (subdir, candidate, log = () => {}) => experiments({ directory: join(directory, subdir), candidate, seed: 42, round: 0, choice: 'afterCommit', log });
    const candidate = fileURLToPath(new URL('./candidate.mjs', import.meta.url));
    const measured = run('original', candidate);
    assert.equal(measured.total, 12);
    assert.equal(measured.passed, 8);
    assert.equal(measured.failed.length, 4);
    for (const result of measured.results) {
      assert.ok(result.exits.every(exit => exit.ok));
      assert.equal(result.audit.length, 2);
      assert.notEqual(result.audit[0].order.orderId, result.audit[1].order.orderId);
      if (!result.pass) for (const audit of result.audit) {
        assert.equal(audit.actual.count, 2);
        assert.equal(audit.actual.quantity, audit.expected.quantity * 2);
      }
    }
    assert.equal(run('original', candidate, () => assert.fail('Finished experiment repeated')).passed, 8);
    const patched = join(directory, 'patched.mjs');
    writeFileSync(patched, 'export const reservationKey = ({orderId}) => orderId;\n');
    assert.equal(run('patched', patched).passed, 12);
    const missing = join(directory, 'missing.mjs');
    writeFileSync(missing, 'export const reservationKey = () => "constant";\n');
    assert.ok(run('missing', missing).results.some(result => result.audit.some(audit => audit.actual.count === 0 && !audit.pass)));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
