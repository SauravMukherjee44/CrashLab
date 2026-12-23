import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scenarios, phaseAt } from './public/simulations.js';

test('each simulation compares a distinct service with a deterministic recovery outcome', () => {
  const expectations = [
    ['queue', '2 reservations', '1 reservation'],
    ['api', '2 charges', '1 charge'],
    ['worker', 'Job lost', 'Job recovered'],
    ['storage', 'Unfinished', 'Only committed'],
  ];
  assert.equal(scenarios.length, expectations.length);
  for (const [node, before, after] of expectations) {
    const example = scenarios.find((s) => s.node === node);
    assert.ok(example.run(false).startsWith(before));
    assert.ok(example.run(true).startsWith(after));
    assert.ok(example.run(false).startsWith(before));
  }
});

test('simulation exposes fault, failure, retest and recovery in sequence', () => {
  assert.deepEqual([0, 1249, 1250, 3249, 3250, 4349, 4350, 8199].map(phaseAt), [
    'inject',
    'inject',
    'failed',
    'failed',
    'repair',
    'repair',
    'passed',
    'passed',
  ]);
});

test('home is visible by default and all page anchors and diagram symbols resolve', () => {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');
  const ids = Array.from(html.matchAll(/\sid="([^"]+)"/g), (m) => m[1]);
  const unique = new Set(ids);
  assert.equal(unique.size, ids.length);
  const aliases = new Map([
    ['live', 'console'],
    ['repo', 'repository'],
  ]);
  for (const m of html.matchAll(/href="#([^"]+)"/g)) assert.ok(unique.has(aliases.get(m[1]) ?? m[1]), m[1]);
  for (const { node, icon } of scenarios) {
    assert.ok(unique.has(node + '-glyph'));
    assert.ok(unique.has(icon));
  }
  assert.match(html, /<section id="home" aria-labelledby="home-title">/);
  for (const anchor of ['inspector', 'repository', 'console']) assert.ok(unique.has(anchor));
});
