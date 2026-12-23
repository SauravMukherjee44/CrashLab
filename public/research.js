const get = (id) => document.getElementById(id);
function label(tag, text, cls) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  element.textContent = text;
  return element;
}
function compareSaves(save) {
  const direct = save.results.find((r) => r.strategy === 'direct');
  const atomic = save.results.find((r) => r.strategy === 'atomic');
  function draw(retry) {
    get('at-stop').setAttribute('aria-pressed', String(!retry));
    get('at-retry').setAttribute('aria-pressed', String(retry));
    for (const row of [direct, atomic]) {
      const size = retry ? row.bytesAfterRetry : row.bytesAfterStop;
      get(row.strategy + '-size').textContent = size.toLocaleString('en-US') + ' B';
      const bar = get(row.strategy + '-bar');
      bar.style.width = (size / row.originalBytes) * 100 + '%';
      bar.parentNode.dataset.intact = String(retry ? row.retrySaved : row.originalIntact);
    }
    get('save-finding').textContent = retry
      ? 'Both retries saved the complete replacement.'
      : 'Only the atomic write preserved the original config.';
  }
  get('at-retry').onclick = () => draw(true);
  get('at-stop').onclick = () => draw(false);
  draw(false);
}
function retryChecks(retry) {
  const rows = [
    ['Temporary failure', '2 calls · recovered'],
    ['Retry limit', '3 calls · raised error'],
    ['Retry limit', '3 calls · returned None'],
    ['Cancellation', '1 call · stopped'],
  ];
  get('retry-score').textContent =
    retry.cases.filter((c) => c.passed).length + ' / ' + retry.cases.length + ' passed';
  get('retry-cases').replaceChildren(
    ...retry.cases.map((test, i) => {
      const row = label('div', '', 'study-row');
      const [name, outcome] = rows[i];
      row.append(
        label('b', test.passed ? '✓' : '×', test.passed ? 'hit' : 'miss'),
        label('span', name),
        label('code', outcome),
      );
      return row;
    }),
  );
}
function comparison(id, before, after, total) {
  const score = get(id);
  score.replaceChildren(
    label('span', before + '/' + total),
    label('i', '→'),
    label('span', after + '/' + total),
    label('small', 'passed'),
  );
}
function controls({ inventory, repair }) {
  const cases = inventory.cases;
  const same = cases.filter((c) => c.first === c.retry);
  const mixed = cases.filter((c) => c.first !== c.retry);
  const failures = (rows) => rows.filter((c) => !c.original).length;
  comparison(
    'inventory-score',
    cases.length - failures(cases),
    cases.filter((c) => c.proposal).length,
    cases.length,
  );
  get('inventory-finding').textContent =
    'Before the fix, ' +
    failures(mixed) +
    ' of ' +
    mixed.length +
    ' version switches failed. All ' +
    same.length +
    ' same-version retries passed. Keeping the order key stable removed the duplicates.';
  get('reduction-finding').textContent =
    'CrashLab reduced the reproduction from ' +
    inventory.initialEvents +
    ' deliveries to ' +
    inventory.minimalEvents +
    ' in ' +
    inventory.replays +
    ' replays.';
  const passed = (run) => run.cases.filter((c) => c.status === 'passed').length;
  comparison('repair-score', passed(repair.before), passed(repair.after), repair.before.cases.length);
  get('hash-match').textContent =
    repair.before.testHash === repair.after.testHash
      ? 'Identical test file verified by SHA-256.'
      : 'Test file changed between runs.';
  get('study-patch').textContent =
    'Base ' + repair.sha + '\n' + repair.patch + '\nTest SHA-256\n' + repair.after.testHash;
}
async function loadStudy() {
  const status = get('study-loading');
  try {
    const response = await fetch('./benchmarks.json');
    if (!response.ok) throw new Error('Data unavailable');
    const report = await response.json();
    compareSaves(report.save);
    retryChecks(report.retry);
    controls(report);
    get('study-stamp').textContent =
      'Package runs · ' +
      new Date(report.save.recorded).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }) +
      ' · Node.js ' +
      report.save.node;
    status.hidden = true;
    get('study-results').hidden = false;
  } catch {
    status.textContent = 'Measurements unavailable. Reload this page to try again.';
  }
}
await loadStudy();
