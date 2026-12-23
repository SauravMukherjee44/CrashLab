import { mountAnalysis } from './analysis.js';
const id = (name) => document.getElementById(name);
const sides = ['baseline', 'candidate'];
const storage = 'crashlab:github:1';
const modes = [...document.querySelectorAll('[data-key-mode]')];
const paths = [
  ['baseline', 'baseline', 'Old only'],
  ['baseline', 'candidate', 'Deploy'],
  ['candidate', 'baseline', 'Rollback'],
  ['candidate', 'candidate', 'New only'],
];
const times = [
  ['beforeWrite', 'Before save'],
  ['afterCommit', 'After save'],
  ['none', 'After confirmation'],
];
let project;
let mode = 'files';
let report;
let busy = false;
function node(tag, content, cls) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (cls) element.className = cls;
  return element;
}
function githubUrl() {
  return 'https://github.com/' + project.repo;
}
function message(text = '', problem = false) {
  const status = id('repo-status');
  status.textContent = text;
  status.hidden = !text;
  status.classList.toggle('problem', problem);
  status.classList.toggle('pending', busy && !problem);
  if (text && !id('repository').hidden) status.scrollIntoView({ block: 'nearest' });
}
async function request(action, input, progress) {
  if (busy) return;
  busy = true;
  const homeButtons = document.querySelectorAll('#home-connect button,#home-example');
  homeButtons.forEach((button) => {
    button.disabled = true;
  });
  const controls = id('repository').querySelectorAll('input, select, button');
  controls.forEach((e) => {
    e.disabled = true;
  });
  const target = project ? id('repo-info') : id('connect-form');
  target.after(id('repo-status'));
  message(progress);
  try {
    const response = await fetch('/api/repo/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CrashLab': 'repository' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(action === 'generate' ? 1050000 : 165000),
    });
    const result = await response.json();
    if (!response.ok) {
      if (action === 'run' && mode === 'files') id('adapter-help').open = true;
      message(result.error || 'Request failed.', true);
      return;
    }
    message();
    return result;
  } catch {
    message('Could not reach the local CrashLab server. Check npm start and try again.', true);
  } finally {
    busy = false;
    homeButtons.forEach((button) => {
      button.disabled = false;
    });
    controls.forEach((e) => {
      e.disabled = false;
    });
  }
}
function save() {
  try {
    if (project) sessionStorage.setItem(storage, JSON.stringify({ project, report }));
    else sessionStorage.removeItem(storage);
  } catch {
    /* A tab without session storage still works in memory. */
  }
}
function changeMode(next) {
  mode = next;
  const manual = mode === 'manual';
  modes.forEach((b) => b.setAttribute('aria-pressed', String(mode === b.dataset.keyMode)));
  id('mode-tip').textContent = manual
    ? 'Manual model. Enter the formats used at these commits. CrashLab verifies the commits, but cannot verify that the keys match your code.'
    : 'Select the old and new key files. Use the same path at two commits, or different files at a single commit.';
  for (const panel of id('version-fields').children) {
    const path = panel.querySelector('.r-path');
    const key = panel.querySelector('.r-pattern');
    path.parentElement.hidden = manual;
    path.required = !manual;
    key.parentElement.hidden = !manual;
    key.required = manual;
  }
  message();
}
function sourceFor(side) {
  const files = project.files;
  const names = [
    'crashlab.json',
    '.crashlab.json',
    'crashlab/' + side + '.mjs',
    side + '.mjs',
    'reservationKey.mjs',
    'reservationKey.js',
  ];
  return names.find((name) => files.includes(name)) || '';
}
function revision(side) {
  const panel = id('version-template').content.firstElementChild.cloneNode(true);
  panel.id = 'rev-' + side;
  const base = side === 'baseline';
  panel.querySelector('h3 span').textContent = base ? 'v1 · Old version' : 'v2 · New version';
  const select = panel.querySelector('select');
  const custom = panel.querySelector('.r-sha');
  const path = panel.querySelector('.r-path');
  const key = panel.querySelector('.r-pattern');
  path.value = report?.[side].path ?? sourceFor(side);
  key.placeholder = base ? '{orderId}' : '{tenant}:{orderId}';
  key.value = report?.[side].key || '';
  const group = node('optgroup');
  group.label = 'Branches at connection time';
  for (const ref of project.refs) group.append(new Option(ref.name + ' · ' + ref.sha.slice(0, 8), ref.sha));
  const history = node('optgroup');
  history.label = 'Recent commits';
  for (const commit of project.commits)
    history.append(new Option(commit.sha.slice(0, 8) + ' · ' + commit.subject, commit.sha));
  select.append(group, history, new Option('Enter a full SHA…', 'custom'));
  const isPair =
    sourceFor('baseline') && sourceFor('candidate') && sourceFor('baseline') !== sourceFor('candidate');
  const usePrevious = base && !isPair && !sourceFor(side)?.endsWith('.json') && project.commits.length > 1;
  const initial = report?.[side].sha || project.commits[usePrevious ? 1 : 0].sha;
  select.value = initial;
  if (!select.value) {
    select.value = 'custom';
    custom.value = initial;
  }
  const link = panel.querySelector('a');
  function update() {
    const typed = select.value === 'custom';
    custom.parentElement.hidden = !typed;
    custom.required = typed;
    const sha = typed ? custom.value.trim() : select.value;
    link.hidden = !/^[a-f0-9]{40}$/.test(sha);
    link.href = githubUrl() + '/commit/' + sha;
    link.textContent = 'View commit ' + sha.slice(0, 8) + ' ↗';
  }
  select.addEventListener('change', update);
  custom.addEventListener('input', update);
  update();
  return panel;
}
function configure() {
  id('configure').hidden = false;
  id('back-result').hidden = !report;
  id('repo-result').hidden = true;
  id('repo-files').replaceChildren(...project.files.map((file) => new Option(file, file)));
  id('version-fields').replaceChildren(...sides.map(revision));
  id('adapter-help').open = !sourceFor('baseline') && !report;
  changeMode(report?.mode || 'files');
}
function updateView() {
  const connected = Boolean(project);
  id('start-repo').hidden = connected;
  id('connected').hidden = !connected;
  id('disconnect').hidden = !connected;
  id('refresh-refs').hidden = !connected;
  id('repo-crumb').textContent = connected ? 'Connected' : 'New connection';
  id('repo-label').textContent = connected ? 'My repo' : 'Connect repo';
  if (!connected) return;
  id('repo-name').textContent = project.repo;
  id('open-repo').href = githubUrl();
  id('repo-info').textContent =
    (project.private ? 'Private' : 'Public') +
    ' · ' +
    project.branch +
    ' · ' +
    project.commits[0].sha.slice(0, 8);
  mountAnalysis(project, request, message);
  if (report) renderReport();
  else configure();
}
async function connect() {
  const meta = await request(
    'inspect',
    { repo: id('repo-url').value.trim() },
    'Reading branches, recent commits and file names from GitHub…',
  );
  if (!meta) return;
  project = meta;
  report = null;
  save();
  updateView();
  if (!id('repository').hidden) globalThis.scrollTo(0, 0);
}
function selection(side) {
  const panel = id('rev-' + side);
  const selected = panel.querySelector('select').value;
  const sha = selected === 'custom' ? panel.querySelector('.r-sha').value.trim() : selected;
  if (mode === 'manual') return { sha, key: panel.querySelector('.r-pattern').value.trim() };
  return { sha, path: panel.querySelector('.r-path').value.trim() };
}
async function run(input) {
  const result = await request('run', input, 'Checking GitHub commits and running 12 SQLite tests locally…');
  if (!result) return;
  report = result;
  save();
  renderReport();
  if (!id('repository').hidden) globalThis.scrollTo(0, 0);
}
function orderText(audit) {
  if (!audit.actual.count) return 'Order lost';
  if (audit.actual.count > 1) return 'Reserved twice';
  return audit.pass ? 'Reserved once' : 'Quantity mismatch';
}
function showCase(test, button) {
  for (const item of id('repo-tests').querySelectorAll('button'))
    item.setAttribute('aria-pressed', String(item === button));
  const panel = id('repo-case');
  const title = button.getAttribute('aria-label').split(' · ').slice(0, 2).join(' · ');
  panel.replaceChildren(node('h3', title));
  test.audit.forEach((audit, index) => {
    const line = node('div', undefined, audit.pass ? 'pass' : 'fail');
    line.append(
      node('b', 'Order ' + (index + 1) + ' · ' + orderText(audit)),
      node('span', audit.expected.quantity + ' requested / ' + audit.actual.quantity + ' reserved'),
    );
    const rows = test.rows.filter((row) => row.order_id === audit.order.orderId);
    for (const row of rows) line.append(node('code', row.reservation_key));
    panel.append(line);
  });
}
function grid() {
  let initial;
  const body = id('repo-tests');
  body.replaceChildren();
  for (const [boundary, name] of times) {
    const row = body.insertRow();
    const title = node('th', name);
    title.scope = 'row';
    row.append(title);
    for (const [first, retry, label] of paths) {
      const entry = report.cases.find(
        (c) => c.boundary === boundary && c.first === first && c.retry === retry,
      );
      const button = node('button', entry.pass ? '✓' : '×', entry.pass ? 'pass' : 'fail');
      const description = [label, name, entry.pass ? 'Passed' : 'Failed'].join(' · ');
      button.setAttribute('aria-label', description);
      button.title = description;
      button.addEventListener('click', () => {
        showCase(entry, button);
        id('repo-case').scrollIntoView({ block: 'nearest' });
      });
      row.insertCell().append(button);
      if (!entry.pass && !initial) initial = [entry, button];
    }
  }
  if (initial) showCase(...initial);
  else showCase(report.cases[0], body.querySelector('button'));
}
function reference(side) {
  const ref = report[side];
  const box = node('div');
  const version = side === 'baseline' ? 'v1' : 'v2';
  const link = node('a', version + ' · ' + ref.sha.slice(0, 8) + ' ↗');
  link.href = githubUrl() + (ref.path ? '/blob/' + ref.sha + '/' + ref.path : '/commit/' + ref.sha);
  link.target = '_blank';
  link.rel = 'noreferrer';
  box.append(link, node('small', ref.path || 'Manual input'), node('code', ref.key));
  return box;
}
function renderReport() {
  id('configure').hidden = true;
  id('repo-result').hidden = false;
  const failed = report.cases.filter((test) => !test.pass);
  const lost = failed.some((test) => test.audit.some((a) => a.actual.count === 0));
  const doubled = failed.some((test) => test.audit.some((a) => a.actual.count > 1));
  let verdict = 'Both orders survived all 12 tests';
  if (doubled) verdict = 'Retries reserved stock twice';
  if (lost) verdict = 'Some orders lost their reservation';
  if (lost && doubled) verdict = 'Missing and duplicate reservations';
  const cross = failed.filter((test) => test.first !== test.retry).length;
  id('repo-verdict').textContent = verdict;
  id('evidence-mode').textContent =
    report.mode === 'manual'
      ? 'Manual model · keys supplied by you'
      : 'Repository check · keys read from GitHub';
  id('repo-score').textContent = report.passed + '/' + report.total + ' passed';
  id('repo-score').className = failed.length ? 'fail' : 'pass';
  id('repo-summary').textContent = failed.length
    ? cross +
      ' of 6 version switches failed. ' +
      (failed.length - cross) +
      ' of 6 same-version retries failed.'
    : 'All six version switches and all six same-version retries kept exactly one reservation per order.';
  id('repo-time').textContent =
    new Date(report.completed).toLocaleString() + ' · ' + (report.durationMs / 1000).toFixed(1) + 's';
  id('repo-result')
    .querySelector('.r-refs')
    .replaceChildren(...sides.map(reference));
  grid();
}
id('home-connect').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const field = id('home-url');
  const value = field.value.trim().replace(/^github[.]com\//i, 'https://github.com/');
  field.setCustomValidity('');
  if (!/^(?:https:\/\/github[.]com\/)?[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+\/?$/i.test(value)) {
    field.setCustomValidity('Enter a GitHub repository URL or owner/repo.');
    field.reportValidity();
    return;
  }
  id('repo-url').value = value;
  location.hash = '#repo';
  if (
    project?.repo.toLowerCase() ===
    value
      .replace(/^https:\/\/github[.]com\//i, '')
      .replace(/\/$/, '')
      .toLowerCase()
  )
    return;
  await connect();
});
id('home-url').oninput = (event) => event.target.setCustomValidity('');
id('home-example').onclick = () => {
  const field = id('home-url');
  field.value = 'SauravMukherjee44/CrashLab';
  field.setCustomValidity('');
  id('home-connect').requestSubmit();
};
id('connect-form').addEventListener('submit', (e) => {
  e.preventDefault();
  connect().catch(() => message('Failed to open repository.', true));
});
id('try-repo').addEventListener('click', () => {
  id('repo-url').value = 'SauravMukherjee44/CrashLab';
  id('connect-form').requestSubmit();
});
async function refreshRefs() {
  const meta = await request('inspect', { repo: project.repo }, 'Refreshing branch and commit choices…');
  if (!meta) return;
  project = meta;
  save();
  updateView();
  configure();
  if (report && !id('reservation-tool').hidden)
    message(
      'Branch list refreshed. Your previous revisions are still selected. Pick the new branch tip to compare it.',
    );
}
id('refresh-refs').addEventListener('click', () =>
  refreshRefs().catch(() => message('Unable to refresh refs.', true)),
);
id('back-result').addEventListener('click', () => {
  message();
  renderReport();
});
id('disconnect').addEventListener('click', () => {
  project = null;
  report = null;
  save();
  try {
    sessionStorage.removeItem('crashlab:suite');
  } catch {
    /* Memory-only tab. */
  }
  location.reload();
});
for (const button of modes) button.addEventListener('click', () => changeMode(button.dataset.keyMode));
function check(spec) {
  run(spec).catch(() => message('Unable to display the result. Reconnect and try again.', true));
}
id('run-form').addEventListener('submit', (e) => {
  e.preventDefault();
  check({ repo: project.repo, mode, baseline: selection('baseline'), candidate: selection('candidate') });
});
id('edit-check').addEventListener('click', configure);
id('rerun').addEventListener('click', () => {
  const { repo, mode, baseline, candidate } = report;
  check({ repo, mode, baseline, candidate });
});
id('save-check').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = node('a');
  link.href = url;
  link.download = project.repo.split('/')[1] + '-' + report.candidate.sha.slice(0, 8) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
try {
  const saved = JSON.parse(sessionStorage.getItem(storage));
  if (saved) {
    ({ project, report } = saved);
    updateView();
  }
} catch {
  project = null;
  report = null;
  save();
  updateView();
}
