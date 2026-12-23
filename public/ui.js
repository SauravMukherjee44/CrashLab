const $ = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const state = {
  mode: 'original',
  boundary: 'afterCommit',
  first: 'baseline',
  retry: 'candidate',
  order: 0,
  tab: 'ledger',
};
const pairs = [
  ['baseline', 'baseline', 'Old only'],
  ['baseline', 'candidate', 'Deploy'],
  ['candidate', 'baseline', 'Rollback'],
  ['candidate', 'candidate', 'New only'],
];
const version = (value) => (value === 'baseline' ? 'v1' : 'v2');
let data;
let pending = false;
const localReplay =
  location.protocol === 'http:' &&
  ['127.0.0.1', 'localhost'].includes(location.hostname) &&
  location.port === '4173';
function text(selector, value) {
  const element = $(selector);
  if (element) element.textContent = String(value);
}
function notice(message) {
  const element = $('#notice');
  if (element) {
    element.hidden = false;
    element.setAttribute('role', 'status');
    element.setAttribute('aria-live', 'polite');
    element.textContent = message;
    if (!$('#inspector').hidden && !pending) element.scrollIntoView({ block: 'nearest' });
  }
}
function pressed(selector, key, value) {
  all(selector).forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset[key] === String(value))),
  );
}
function selectTab(tab) {
  state.tab = tab;
  pressed('button[data-tab]', 'tab', tab);
  all('[data-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.panel !== tab;
  });
}
function selectedCase() {
  return findCase(state.mode, state.boundary, state.first, state.retry);
}
const timings = [
  ['beforeWrite', 'Before save'],
  ['afterCommit', 'After save'],
  ['none', 'After confirmation'],
];
let tourTimer;
let tourIndex = -1;
function stopTour(reset = false) {
  clearInterval(tourTimer);
  tourTimer = undefined;
  if (reset) tourIndex = -1;
  $('#tour use').setAttribute('href', '#play');
  text('#tour-label', tourIndex === -1 ? 'Play all 12' : 'Resume · ' + (tourIndex + 1) + '/12');
}
function nextRecorded() {
  tourIndex++;
  if (tourIndex >= timings.length * pairs.length) {
    stopTour(true);
    return;
  }
  const [boundary] = timings[Math.floor(tourIndex / pairs.length)];
  const [first, retry] = pairs[tourIndex % pairs.length];
  Object.assign(state, { boundary, first, retry });
  render();
  text('#tour-label', 'Pause · ' + (tourIndex + 1) + '/12');
}
$('#tour').onclick = () => {
  if (tourTimer) return stopTour();
  if (tourIndex < 0) nextRecorded();
  $('#tour use').setAttribute('href', '#pause');
  text('#tour-label', 'Pause · ' + (tourIndex + 1) + '/12');
  $('.explore').scrollIntoView({ block: 'nearest' });
  tourTimer = setInterval(nextRecorded, 2700);
};
$('#inspector').addEventListener(
  'click',
  (event) => {
    if (!event.target.closest('#tour')) stopTour(true);
  },
  true,
);
globalThis.addEventListener('hashchange', () => stopTour(true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopTour();
});
function findCase(mode, boundary, first, retry) {
  return data[mode].find(
    (item) => item.boundary === boundary && item.first === first && item.retry === retry,
  );
}
function drawScores() {
  for (const mode of ['original', 'proposal']) {
    const entries = data[mode];
    const passed = entries.filter((item) => item.pass).length;
    text('#' + mode + '-score', passed + '/' + entries.length);
    const bars = timings.flatMap(([timing]) =>
      pairs.map(([first, retry]) => {
        const bar = document.createElement('i');
        bar.className = findCase(mode, timing, first, retry).pass ? 'pass' : 'fail';
        return bar;
      }),
    );
    $('#' + mode + '-bars').replaceChildren(...bars);
  }
  const failures = data.original.filter((item) => !item.pass);
  text('#fail-total', failures.length + ' failed');
  text(
    '#fixed-total',
    failures.filter((item) => findCase('proposal', item.boundary, item.first, item.retry).pass).length +
      ' fixed',
  );
}
function caseCell(boundary, timing, first, retry, label) {
  const entry = findCase(state.mode, boundary, first, retry);
  const cell = document.createElement('td');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = entry.pass ? 'pass' : 'fail';
  const name = [timing, label, entry.pass ? 'Passed' : 'Failed'].join(' · ');
  button.title = name;
  button.setAttribute('aria-label', name);
  button.setAttribute('aria-pressed', String(entry === selectedCase()));
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const mark = document.createElementNS(icon.namespaceURI, 'use');
  mark.setAttribute('href', entry.pass ? '#ok' : '#cross');
  icon.append(mark);
  button.append(icon);
  button.addEventListener('click', () => {
    Object.assign(state, { boundary, first, retry });
    render();
    revealCase();
  });
  cell.append(button);
  return cell;
}
function revealCase() {
  const panel = $('#trace');
  if (panel.getBoundingClientRect().bottom > globalThis.innerHeight)
    panel.scrollIntoView({ block: 'nearest' });
}
function renderMatrix() {
  const matrix = $('#pairs');
  const focused = matrix.contains(document.activeElement);
  matrix.replaceChildren(
    ...timings.map(([boundary, timing]) => {
      const tr = document.createElement('tr');
      const header = document.createElement('th');
      header.scope = 'row';
      header.textContent = timing;
      tr.append(
        header,
        ...pairs.map(([first, retry, label]) => caseCell(boundary, timing, first, retry, label)),
      );
      return tr;
    }),
  );
  if (focused) matrix.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
  text('#version-label', state.mode === 'original' ? 'Original code' : 'Proposed fix');
}
function renderLedger(entry, audit) {
  const { orderId, expected, actual } = audit;
  const rows = entry.rows.filter((row) => row.orderId === orderId);
  const firstUsesPrefix = state.mode === 'original' && state.first === 'candidate';
  const isFirst = (row) => (row.key !== orderId) === firstUsesPrefix;
  rows.sort((left, right) => Number(isFirst(right)) - Number(isFirst(left)));
  $('#rows').replaceChildren(
    ...rows.map((row, index) => {
      const tr = document.createElement('tr');
      if (index > 0) tr.className = 'duplicate';
      for (const value of [
        String(index + 1).padStart(2, '0'),
        row.key,
        row.quantity,
        index > 0 ? 'Duplicate' : 'Reserved',
      ]) {
        const td = document.createElement('td');
        td.textContent = String(value);
        tr.append(td);
      }
      return tr;
    }),
  );
  text('#raw', JSON.stringify(entry, null, 2));
  text('#order-id', orderId);
  text(
    '#undercount',
    expected.count + ' expected · ' + actual.count + ' stored · ' + entry.redeliveries + ' redeliveries',
  );
}
function explanation(duplicate, passed) {
  if (duplicate)
    return 'The two versions used different keys for the same order. The database accepted both reservations.';
  if (!passed) return 'The stored reservation differs from what the customer ordered.';
  if (state.boundary === 'beforeWrite')
    return 'The first worker stopped before saving. The retry made the only reservation.';
  if (state.mode === 'proposal')
    return 'Both attempts used the order ID as the key. The database recognized the retry and kept one reservation.';
  return 'Both attempts used the same key. The database recognized the retry and kept one reservation.';
}
function render() {
  const entry = selectedCase();
  const audit = entry.audit[state.order];
  const { expected, actual } = audit;
  const passed = expected.count === actual.count && expected.quantity === actual.quantity;
  const duplicate = actual.count > 1;
  pressed('button[data-mode]', 'mode', state.mode);
  pressed('button[data-order]', 'order', state.order);
  renderMatrix();
  const label = pairs.find(([first, retry]) => first === state.first && retry === state.retry)[2];
  const timing = timings.find(([boundary]) => state.boundary === boundary)[1];
  text('#path', label + ' · ' + timing.toLowerCase());
  text('#outcome', passed ? 'Passed' : 'Failed');
  $('#trace').dataset.status = passed ? 'pass' : 'fail';
  text('#from', version(state.first));
  text('#to', version(state.retry));
  text('#expected', expected.quantity);
  text('#actual', actual.quantity);
  text('#reason', explanation(duplicate, passed));
  const descriptions = {
    beforeWrite: 'Stopped before saving',
    afterCommit: 'Saved, then crashed',
    none: 'Saved and confirmed',
  };
  text('#first-state', descriptions[state.boundary]);
  let retry = 'Recognized the retry';
  if (duplicate) retry = 'Reserved the same order again';
  if (state.boundary === 'beforeWrite') retry = 'Saved the reservation';
  text('#retry-state', retry);
  renderLedger(entry, audit);
}
function validate(value) {
  if (
    !value ||
    !Number.isFinite(Date.parse(value.completed)) ||
    !value.reduction ||
    !Array.isArray(value.reduction.events)
  )
    throw new Error('Evidence is missing or malformed.');
  for (const mode of ['original', 'proposal']) {
    if (!Array.isArray(value[mode]) || value[mode].length !== 12)
      throw new Error(`Evidence must contain 12 ${mode} cases.`);
    for (const boundary of ['beforeWrite', 'afterCommit', 'none']) {
      for (const [first, retry] of pairs) {
        const matches = value[mode].filter(
          (item) => item && item.boundary === boundary && item.first === first && item.retry === retry,
        );
        const item = matches[0];
        if (
          matches.length !== 1 ||
          typeof item.pass !== 'boolean' ||
          !Number.isInteger(item.redeliveries) ||
          !Array.isArray(item.audit) ||
          item.audit.length !== 2 ||
          !Array.isArray(item.rows) ||
          !Array.isArray(item.exits)
        )
          throw new Error(`Invalid ${mode} case: ${boundary} ${first} → ${retry}.`);
        for (const audit of item.audit) {
          if (
            typeof audit.orderId !== 'string' ||
            ![
              audit.expected?.count,
              audit.expected?.quantity,
              audit.actual?.count,
              audit.actual?.quantity,
            ].every(Number.isFinite)
          )
            throw new Error('Invalid order audit.');
        }
        if (
          item.rows.some(
            (row) =>
              !row ||
              typeof row.orderId !== 'string' ||
              typeof row.key !== 'string' ||
              !Number.isFinite(row.quantity),
          )
        )
          throw new Error('Invalid committed row.');
      }
    }
  }
}
async function initialize() {
  const run = $('#run');
  run.disabled = true;
  $('#review').disabled = true;
  $('#notice').hidden = true;
  text('#run-label', localReplay ? 'Run 12 tests' : 'Export JSON');
  selectTab(state.tab);
  try {
    if (globalThis.CRASHLAB_DATA !== undefined) data = globalThis.CRASHLAB_DATA;
    else {
      const response = await fetch('./evidence.json');
      if (!response.ok) throw new Error(`Evidence request failed (${response.status}).`);
      data = await response.json();
    }
    validate(data);
    const date = new Date(data.completed);
    const parts = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'UTC',
    }).formatToParts(date);
    const part = (type) => parts.find((item) => item.type === type).value;
    text(
      '#recorded',
      `${part('day')} ${part('month')} ${part('year')} · ${part('hour')}:${part('minute')} UTC`,
    );
    drawScores();
    render();
    for (const [attribute, values] of [
      ['mode', ['original', 'proposal']],
      ['order', ['0', '1']],
    ]) {
      all(`button[data-${attribute}]`).forEach((button) =>
        button.addEventListener('click', () => {
          if (!values.includes(button.dataset[attribute])) return;
          state[attribute] =
            attribute === 'order' ? Number(button.dataset[attribute]) : button.dataset[attribute];
          render();
          if (attribute === 'mode') $('.explore').scrollIntoView({ block: 'nearest' });
        }),
      );
    }
    $('#tour').disabled = false;
    run.disabled = false;
    $('#review').disabled = false;
  } catch (error) {
    notice(`Unable to load CrashLab evidence: ${error.message}`);
  }
}
all('button[data-tab]').forEach((button) =>
  button.addEventListener('click', () => {
    if (['ledger', 'reducer', 'diff', 'json'].includes(button.dataset.tab)) selectTab(button.dataset.tab);
  }),
);
let copyTimer;
function showCopyResult(message) {
  const feedback = $('#copy-notice');
  feedback.textContent = message;
  feedback.hidden = false;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    feedback.hidden = true;
  }, 3500);
}
$('#copy')?.addEventListener('click', async () => {
  const panel = all('[data-panel]').find((element) => element.dataset.panel === state.tab && !element.hidden);
  if (!panel) return notice('No active panel to copy.');
  try {
    const content = state.tab === 'ledger' ? $('#rows').closest('table').innerText : panel.innerText;
    await navigator.clipboard.writeText(content);
    showCopyResult('Copied to clipboard.');
  } catch {
    showCopyResult('Clipboard unavailable. Select the text to copy it.');
  }
});
$('#run')?.addEventListener('click', async () => {
  if (!data || pending) return;
  if (!localReplay) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'evidence.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notice('Evidence JSON exported.');
    return;
  }
  pending = true;
  $('#tour').disabled = true;
  state.mode = 'original';
  render();
  text('#run-label', 'Replaying…');
  $('#run').disabled = true;
  notice('Replay in progress…');
  try {
    const response = await fetch('/api/replay', { method: 'POST', headers: { 'X-CrashLab': 'replay' } });
    if (!response.ok) throw new Error(`Replay request failed (${response.status}).`);
    const result = await response.json();
    if (
      ![result.passed, result.total, result.durationMs].every(Number.isFinite) ||
      !Array.isArray(result.failed) ||
      !result.failed.every((id) => typeof id === 'string')
    )
      throw new Error('Invalid replay response.');
    const expectedFailures = data.original
      .filter((c) => !c.pass)
      .map((c) => [c.boundary, c.first, c.retry].join('-'));
    const same =
      result.failed.length === expectedFailures.length &&
      expectedFailures.every((id) => result.failed.includes(id));
    notice(
      `Original worker · ${result.passed}/${result.total} passed in ${(result.durationMs / 1000).toFixed(2)}s · ${same ? 'Reproduced all four recorded failures.' : 'Results differ from the recorded sample. Review the recorded ledger below.'}`,
    );
  } catch (error) {
    notice(`Replay failed: ${error.message} Recorded snapshot unchanged.`);
  } finally {
    pending = false;
    $('#tour').disabled = false;
    text('#run-label', 'Run 12 tests');
    $('#run').disabled = false;
  }
});
$('#guide').addEventListener('click', () => $('#help').showModal());
$('#review').addEventListener('click', () => {
  state.mode = 'proposal';
  render();
  $('#detail').open = true;
  selectTab('diff');
  $('[data-tab="diff"]').focus({ preventScroll: true });
  $('#detail').scrollIntoView({ block: 'center' });
});
for (const card of all('.summary')) {
  card.addEventListener('pointermove', (event) => {
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--x', event.clientX - rect.left + 'px');
    card.style.setProperty('--y', event.clientY - rect.top + 'px');
  });
}
if (!localReplay)
  text(
    '#replay-help',
    'This offline report contains recorded results. Export JSON to inspect all 24 test records.',
  );
await initialize();
