const $ = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const state = { mode: 'original', boundary: 'afterCommit', first: 'baseline', retry: 'candidate', order: 0, tab: 'ledger' };
const pairs = [
  ['baseline', 'baseline', 'Baseline'],
  ['baseline', 'candidate', 'Deploy'],
  ['candidate', 'baseline', 'Rollback'],
  ['candidate', 'candidate', 'Candidate'],
];
const version = (value) => value === 'baseline' ? 'v1' : 'v2';
let data;
let pending = false;
const localReplay = location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(location.hostname) && location.port === '4173';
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
  }
}
function pressed(selector, key, value) {
  all(selector).forEach((button) => button.setAttribute('aria-pressed', String(button.dataset[key] === String(value))));
}
function selectTab(tab) {
  state.tab = tab;
  pressed('button[data-tab]', 'tab', tab);
  all('[data-panel]').forEach((panel) => { panel.hidden = panel.dataset.panel !== tab; });
}
function selectedCase() {
  return data[state.mode].find((entry) => entry.boundary === state.boundary && entry.first === state.first && entry.retry === state.retry);
}
function render() {
  const entry = selectedCase();
  const audit = entry.audit[state.order];
  const { expected, actual, orderId } = audit;
  const passed = expected.count === actual.count && expected.quantity === actual.quantity;
  const duplicate = actual.count > 1;
  const status = passed ? 'pass' : 'fail';
  pressed('button[data-mode]', 'mode', state.mode);
  pressed('button[data-boundary]', 'boundary', state.boundary);
  pressed('button[data-order]', 'order', state.order);
  const matrix = $('#pairs');
  if (matrix) {
    const buttons = pairs.map(([first, retry, label]) => {
      const item = data[state.mode].find((value) => value.boundary === state.boundary && value.first === first && value.retry === retry);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pair';
      button.dataset.status = item.pass ? 'pass' : 'fail';
      button.setAttribute('aria-pressed', String(first === state.first && retry === state.retry));
      const top = document.createElement('span');
      top.className = 'pair-top';
      top.textContent = label;
      const badge = document.createElement('i');
      badge.textContent = item.pass ? 'PASS' : 'FAIL';
      top.append(badge);
      const quantity = document.createElement('strong');
      quantity.textContent = `${item.audit[state.order].actual.quantity} `;
      const units = document.createElement('small');
      units.textContent = 'units';
      quantity.append(units);
      const info = document.createElement('span');
      info.className = 'pair-info';
      info.textContent = `${version(first)} → ${version(retry)}`;
      button.append(top, quantity, info);
      button.addEventListener('click', () => { state.first = first; state.retry = retry; render(); });
      return button;
    });
    const focusedIndex = [...matrix.children].indexOf(document.activeElement);
    matrix.replaceChildren(...buttons);
    if (focusedIndex >= 0) buttons[focusedIndex]?.focus();
  }
  const cases = data[state.mode].filter((item) => item.boundary === state.boundary);
  text('#score', `${cases.filter((item) => item.pass).length} / 4 passed`);
  text('#outcome', duplicate ? 'Duplicate write' : passed ? 'Verified' : 'Mismatch');
  $('#outcome')?.setAttribute('data-status', status);
  text('#path', pairs.find(([first, retry]) => first === state.first && retry === state.retry)[2]);
  text('#from', version(state.first));
  text('#to', version(state.retry));
  text('#quantity', expected.quantity);
  text('#expected', expected.quantity);
  text('#actual', actual.quantity);
  text('#order-id', orderId);
  text('#signal', state.boundary === 'none' ? '✓' : '×');
  const reason = duplicate
    ? 'The retry used a different reservation key. SQLite accepted a second write for the same order.'
    : state.boundary === 'beforeWrite'
      ? 'The first worker stopped before writing. The retry created one reservation.'
      : 'The retry reused the original key. SQLite ignored the repeat delivery and kept one reservation.';
  text('#reason', passed || duplicate ? reason : 'The stored quantity differs from the requested quantity.');
  text('#first-state', state.boundary === 'beforeWrite' ? 'Killed before write' : state.boundary === 'afterCommit' ? 'Committed · SIGKILL' : 'Committed · ACK');
  text('#retry-state', duplicate || state.boundary === 'beforeWrite' ? 'New key · INSERT' : 'Same key · ignored');
  text('#retry-count', `${entry.redeliveries} redeliveries`);
  text('#effect', `${actual.count} ${actual.count === 1 ? 'row' : 'rows'} · ${actual.quantity} units`);
  $('#trace')?.setAttribute('data-status', status);
  $('#trace')?.setAttribute('data-boundary', state.boundary);
  const rows = entry.rows.filter((row) => row.orderId === orderId);
  // The two sample versions differ in whether they prefix the tenant.
  if (rows.length > 1) {
    const firstUsesPrefix = state.mode === 'original' && state.first === 'candidate';
    const isFirst = row => (row.key !== orderId) === firstUsesPrefix;
    rows.sort((left, right) => Number(isFirst(right)) - Number(isFirst(left)));
  }
  const body = $('#rows');
  if (body) body.replaceChildren(...rows.map((row, index) => {
    const tr = document.createElement('tr');
    if (index > 0) tr.className = 'duplicate';
    [String(index + 1).padStart(2, '0'), row.key, row.quantity, index > 0 ? 'Duplicate' : 'Reserved'].forEach((value) => {
      const td = document.createElement('td');
      td.textContent = String(value);
      tr.append(td);
    });
    return tr;
  }));
  text('#raw', JSON.stringify(entry, null, 2));
  text('#undercount', `${expected.count} expected · ${actual.count} stored`);
}
function validate(value) {
  if (!value || !Number.isFinite(Date.parse(value.completed)) || !value.reduction || !Array.isArray(value.reduction.events)) throw new Error('Evidence is missing or malformed.');
  for (const mode of ['original', 'proposal']) {
    if (!Array.isArray(value[mode]) || value[mode].length !== 12) throw new Error(`Evidence must contain 12 ${mode} cases.`);
    for (const boundary of ['beforeWrite', 'afterCommit', 'none']) {
      for (const [first, retry] of pairs) {
        const matches = value[mode].filter((item) => item && item.boundary === boundary && item.first === first && item.retry === retry);
        const item = matches[0];
        if (matches.length !== 1 || typeof item.pass !== 'boolean' || !Number.isInteger(item.redeliveries) || !Array.isArray(item.audit) || item.audit.length !== 2 || !Array.isArray(item.rows) || !Array.isArray(item.exits)) throw new Error(`Invalid ${mode} case: ${boundary} ${first} → ${retry}.`);
        for (const audit of item.audit) {
          if (typeof audit.orderId !== 'string' || ![audit.expected?.count, audit.expected?.quantity, audit.actual?.count, audit.actual?.quantity].every(Number.isFinite)) throw new Error('Invalid order audit.');
        }
        if (item.rows.some((row) => !row || typeof row.orderId !== 'string' || typeof row.key !== 'string' || !Number.isFinite(row.quantity))) throw new Error('Invalid committed row.');
      }
    }
  }
}
async function initialize() {
  const run = $('#run');
  if (run) run.disabled = true;
  const noticeElement = $('#notice');
  if (noticeElement) noticeElement.hidden = true;
  text('#run-label', localReplay ? 'Replay 12 cases' : 'Export JSON');
  selectTab(state.tab);
  try {
    if (window.CRASHLAB_DATA !== undefined) data = window.CRASHLAB_DATA;
    else {
      const response = await fetch('./evidence.json');
      if (!response.ok) throw new Error(`Evidence request failed (${response.status}).`);
      data = await response.json();
    }
    validate(data);
    const date = new Date(data.completed);
    const parts = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).formatToParts(date);
    const part = (type) => parts.find((item) => item.type === type).value;
    text('#recorded', `${part('day')} ${part('month')} ${part('year')} · ${part('hour')}:${part('minute')} UTC`);
    render();
    for (const [attribute, values] of [['mode', ['original', 'proposal']], ['boundary', ['beforeWrite', 'afterCommit', 'none']], ['order', ['0', '1']]]) {
      all(`button[data-${attribute}]`).forEach((button) => button.addEventListener('click', () => {
        if (!values.includes(button.dataset[attribute])) return;
        state[attribute] = attribute === 'order' ? Number(button.dataset[attribute]) : button.dataset[attribute];
        render();
      }));
    }
    if (run) run.disabled = false;
  } catch (error) {
    notice(`Unable to load CrashLab evidence: ${error.message}`);
  }
}
all('button[data-tab]').forEach((button) => button.addEventListener('click', () => {
  if (['ledger', 'reducer', 'diff', 'json'].includes(button.dataset.tab)) selectTab(button.dataset.tab);
}));
$('#copy')?.addEventListener('click', async () => {
  const panel = all('[data-panel]').find((element) => element.dataset.panel === state.tab && !element.hidden);
  if (!panel) return notice('No active panel to copy.');
  try {
    await navigator.clipboard.writeText(panel.innerText);
    notice('Panel copied to clipboard.');
  } catch {
    notice('Clipboard unavailable. Select and copy the panel text manually.');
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
  $('#run').disabled = true;
  notice('Replay in progress…');
  try {
    const response = await fetch('/api/replay', { method: 'POST', headers: { 'X-CrashLab': 'replay' } });
    if (!response.ok) throw new Error(`Replay request failed (${response.status}).`);
    const result = await response.json();
    if (![result.passed, result.total, result.durationMs].every(Number.isFinite) || !Array.isArray(result.failed) || !result.failed.every((id) => typeof id === 'string')) throw new Error('Invalid replay response.');
    const expectedFailures = data.original.filter(c => !c.pass).map(c => [c.boundary, c.first, c.retry].join('-'));
    const same = result.failed.length === expectedFailures.length && expectedFailures.every(id => result.failed.includes(id));
    notice(`Original worker · ${result.passed}/${result.total} passed in ${(result.durationMs / 1000).toFixed(2)}s · ${same ? 'Reproduced all four recorded failures.' : 'Results differ from the recorded sample. Open the CLI for full evidence.'}`);
  } catch (error) {
    notice(`Replay failed: ${error.message} Recorded snapshot unchanged.`);
  } finally {
    pending = false;
    $('#run').disabled = false;
  }
});
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
else initialize();
