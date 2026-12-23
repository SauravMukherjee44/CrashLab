// Small deterministic examples for the landing page. No GitHub, model or container calls.
export const scenarios = [
  {
    name: 'Duplicate delivery',
    node: 'queue',
    label: 'Queue',
    icon: 'stack',
    x: 123,
    y: 117,
    fault: 'A queue delivers one order twice.',
    run(fixed) {
      const orders = ['A14', 'A14'];
      const saved = fixed ? new Set(orders).size : orders.length;
      return saved === 1 ? '1 reservation · retry ignored' : saved + ' reservations · stock lost';
    },
  },
  {
    name: 'API timeout',
    node: 'api',
    label: 'API',
    icon: 'clock',
    x: 497,
    y: 117,
    fault: 'A payment succeeds but the reply times out.',
    run(fixed) {
      const charges = new Set();
      for (const attempt of [1, 2]) charges.add(fixed ? 'payment-17' : 'attempt-' + attempt);
      return charges.size === 1 ? '1 charge · key reused' : charges.size + ' charges · customer billed twice';
    },
  },
  {
    name: 'Worker crash',
    node: 'worker',
    label: 'Worker',
    icon: 'cube',
    x: 497,
    y: 305,
    fault: 'A worker stops after acknowledging a job.',
    run(fixed) {
      let queued = true;
      if (!fixed) queued = false;
      const completed = queued ? 1 : 0;
      return completed ? 'Job recovered on restart' : 'Job lost before completion';
    },
  },
  {
    name: 'Partial write',
    node: 'storage',
    label: 'Storage',
    icon: 'report',
    x: 123,
    y: 305,
    fault: 'A log write stops before the final newline.',
    run(fixed) {
      const lines = 'started\nfinished'.split('\n');
      if (fixed) lines.pop();
      return lines.length === 1 ? 'Only committed events shown' : 'Unfinished event published';
    },
  },
];

export function phaseAt(elapsed) {
  if (elapsed < 1250) return 'inject';
  if (elapsed < 3250) return 'failed';
  if (elapsed < 4350) return 'repair';
  return 'passed';
}
