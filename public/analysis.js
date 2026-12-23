import { repairPanel } from './fix.js';
const el = (name) => document.getElementById(name);
const storage = 'crashlab:suite';
function element(tag, text) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}
function link(repo, sha, path, line) {
  const anchor = element('a', path + ' · L' + line + ' ↗');
  anchor.href = 'https://github.com/' + repo + '/blob/' + sha + '/' + path + '#L' + line;
  anchor.target = '_blank';
  anchor.rel = 'noreferrer';
  return anchor;
}
function scenario(test, suite) {
  const card = document.createElement('article');
  card.className = 'box scenario';
  const top = element('div', '');
  top.append(element('span', test.id), link(suite.repo, suite.sha, test.path, test.line));
  card.append(top, element('h3', test.title), element('p', test.impact), element('code', test.evidence));
  const details = element('dl', '');
  for (const [label, value] of [
    ['Interruption', test.fault],
    ['Expected recovery', test.expected],
  ]) {
    details.append(element('dt', label), element('dd', value));
  }
  card.append(details);
  const outcome = suite.execution?.cases.find((item) => item.id === test.id);
  if (outcome) card.append(observed(outcome));
  return card;
}
function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = element('a', '');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function observed(outcome) {
  const block = element('div', '');
  block.className = 'observed';
  block.dataset.state = outcome.status;
  const label = {
    passed: '✓ Passed',
    failed: '× Assertion failed',
    error: 'Runner error',
    skipped: 'Skipped',
    unknown: 'No result',
  };
  block.append(element('strong', label[outcome.status]));
  if (outcome.detail) {
    const summary =
      outcome.detail.split('\n').find((line) => line.includes('AssertionError')) ||
      outcome.detail.split('\n')[0];
    block.append(element('p', summary));
    const details = element('details', '');
    details.append(element('summary', 'See assertion and trace'), element('pre', outcome.detail));
    details.open = outcome.status === 'failed';
    block.append(details);
  }
  return block;
}
function coverage(suite) {
  const whole = suite.scope === 'repository';
  const count = suite.files.length;
  el('reach-title').textContent = whole
    ? count +
      ' of ' +
      suite.total +
      ' files reviewed · ' +
      suite.batches +
      ' analysis ' +
      (suite.batches === 1 ? 'batch' : 'batches')
    : count + (count === 1 ? ' selected file reviewed' : ' selected files reviewed');
  const body = el('reach-body');
  body.replaceChildren();
  if (whole)
    body.append(
      element(
        'p',
        'Only supported text files are analyzed. Sensitive patterns, blank lines and lines over 420 characters are filtered. Dependencies, build outputs, links and files over 512 KiB are excluded.',
      ),
    );
  for (const [i, map] of (suite.maps || []).entries()) {
    body.append(element('p', 'Batch ' + (i + 1) + ' · ' + map.summary));
    for (const target of map.targets) {
      const row = element('p', '');
      row.append(link(suite.repo, suite.sha, target.path, target.line), ' · Hypothesis · ' + target.reason);
      body.append(row);
    }
  }
  body.append(element('pre', suite.files.map((f) => f.path + '   ' + f.lines + ' lines').join('\n')));
}
function storeSuite(suite) {
  try {
    sessionStorage.setItem(storage, JSON.stringify(suite));
  } catch {
    /* The current result remains on screen. */
  }
}
function sandboxPanel(suite, request) {
  const result = suite.execution;
  const action = el('execute');
  const title = el('sand-title');
  const hint = el('sand-hint');
  const expired = Date.now() >= suite.expires;
  action.hidden = !suite.runner || expired;
  el('output').hidden = !result;
  el('output').open = result?.status === 'incomplete';
  el('sand-log').textContent = result?.log || 'No output received.';
  el('code-state').textContent = result
    ? 'Generated file used for this sandbox run. Review before adding it to your project.'
    : 'Unexecuted draft. Review the code and imports before running it.';
  el('sand-action').textContent = result ? 'Run again' : 'Run in sandbox';
  if (suite.fix) action.hidden = true;
  title.closest('.sandbox').dataset.state = result?.status || 'ready';
  title.textContent = suite.runner ? suite.runner + ' · Ready to test' : 'Download for local review';
  hint.textContent = suite.runner
    ? 'Runs this suite and eligible repository files in Docker. Offline · standard library only · 20s limit. Review the code below first.'
    : 'The sandbox supports node:test and Python unittest. Other suites can be downloaded. Regenerate older drafts to enable execution.';
  if (result) {
    const state = { passed: 'Passed', failed: 'Assertion failed', incomplete: 'Run incomplete' };
    title.textContent =
      (result.status === 'failed' ? 'Baseline · ' : '') +
      state[result.status] +
      ' · ' +
      result.passed +
      ' of ' +
      suite.tests.length +
      ' passed';
    hint.textContent =
      result.runner +
      ' · ' +
      (result.duration / 1000).toFixed(2) +
      's · ' +
      new Date(result.ranAt).toLocaleTimeString() +
      ' · ' +
      explain(result);
  }
  if (expired) hint.textContent += ' Generate again to renew this sandbox session.';
  action.onclick = async () => {
    el('sand-action').textContent = 'Running…';
    const { repo, sha, ticket } = suite;
    const run = await request(
      'sandbox',
      { repo, sha, ticket, execute: true },
      'Loading pinned files and starting the isolated runner…',
    );
    if (run) {
      delete suite.fix;
      suite.execution = run;
      suite.status = run.status;
      storeSuite(suite);
    }
    render(suite, request);
  };
}
function explain(result) {
  if (result.status === 'passed') return 'All named checks met their expectations.';
  if (result.status === 'failed')
    return 'Compare the trace with the recovery contract. Check the generated assumptions before filing a bug.';
  if (/MODULE_NOT_FOUND|ModuleNotFoundError|Cannot find (?:module|package)/i.test(result.log))
    return 'Missing dependency. The offline runner does not install packages.';
  if (result.exit === null) return result.log;
  return 'Some checks did not finish cleanly. Inspect the runner output.';
}
async function poll(job, repo) {
  try {
    const response = await fetch('/api/repo/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CrashLab': 'repository' },
      body: JSON.stringify({ repo, job }),
    });
    const { stage } = await response.json();
    if (stage && el('ai-progress').dataset.job === job) el('ai-stage').textContent = stage;
  } catch {
    /* The generation request owns errors. */
  }
}

function render(suite, request) {
  demoBar(suite.demo);
  coverage(suite);
  repairPanel(suite, request, storeSuite, download);
  sandboxPanel(suite, request);
  el('ai-edit').hidden = Boolean(suite.demo);
  el('analysis-setup').hidden = true;
  el('analysis-result').hidden = false;
  el('ai-meta').textContent =
    (suite.demo ? 'Simulated regression · ' : 'Tirion · ') + suite.sha.slice(0, 8) + ' · ' + suite.framework;
  el('ai-title').textContent =
    suite.tests.length === 1 ? '1 generated crash test' : suite.tests.length + ' generated crash tests';
  el('ai-overview').textContent = suite.summary;
  el('ai-cards').replaceChildren(...suite.tests.map((test) => scenario(test, suite)));
  el('ai-filename').textContent = suite.filename;
  el('ai-code').textContent = suite.code;
  el('ai-coverage').textContent =
    suite.files.length +
    (suite.files.length === 1 ? ' file · ' : ' files · ') +
    suite.files.reduce((n, f) => n + f.lines, 0) +
    ' lines reviewed · ' +
    new Date(suite.generatedAt).toLocaleString();
  el('ai-download').onclick = () =>
    download(suite.filename.split('/').at(-1), suite.code + '\n', 'text/plain');
  el('ai-export').onclick = () =>
    download(
      'crashlab-' + suite.sha.slice(0, 8) + '.json',
      JSON.stringify(suite, (key, value) => (key === 'ticket' ? undefined : value), 2),
      'application/json',
    );
  el('ai-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(suite.code);
      el('ai-copy').textContent = 'Copied';
    } catch {
      el('ai-copy').textContent = 'Select text to copy';
    }
    setTimeout(() => {
      el('ai-copy').textContent = 'Copy';
    }, 2200);
  };
}
function startTimer(job, repo) {
  el('ai-stage').textContent = 'Reading the pinned revision';
  el('ai-progress').dataset.job = job;
  const statusTimer = setInterval(() => poll(job, repo), 2500);
  const start = Date.now();
  el('ai-progress').hidden = false;
  if (!el('repository').hidden) el('ai-progress').scrollIntoView({ block: 'nearest' });
  el('ai-elapsed').textContent = '0s';
  const timer = setInterval(() => {
    el('ai-elapsed').textContent = Math.floor((Date.now() - start) / 1000) + 's';
  }, 1000);
  return () => {
    clearInterval(timer);
    clearInterval(statusTimer);
    delete el('ai-progress').dataset.job;
    el('ai-progress').hidden = true;
  };
}
function selectTool(analysis) {
  el('analysis').hidden = !analysis;
  el('reservation-tool').hidden = analysis;
  el('tirion-view').setAttribute('aria-pressed', String(analysis));
  el('replay-view').setAttribute('aria-pressed', String(!analysis));
}
function loadSaved(repo) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storage));
    if (saved?.repo === repo) return saved;
  } catch {
    /* No persistent storage in this tab. */
  }
  return null;
}
function revisions(project, sha) {
  const select = el('ai-revision');
  const options = new Map();
  for (const item of project.commits) options.set(item.sha, item.sha.slice(0, 8) + ' · ' + item.subject);
  for (const ref of project.refs) options.set(ref.sha, ref.name + ' · ' + ref.sha.slice(0, 8));
  select.replaceChildren(
    ...Array.from(options, ([value, label]) => new Option(label, value)),
    new Option('Enter a full SHA…', 'custom'),
  );
  select.value = options.has(sha) ? sha : 'custom';
  el('ai-custom').hidden = select.value !== 'custom';
  el('ai-sha').value = sha;
}
function displayFiles(chosen, list, remove) {
  const container = el('ai-files');
  el('private-ok').checked = false;
  el('ai-count').textContent = chosen.length + ' selected';
  el('ai-options').replaceChildren(
    ...list.choices.filter((path) => !chosen.includes(path)).map((path) => new Option(path, path)),
  );
  container.replaceChildren(
    ...chosen.map((path) => {
      const button = element('button', path);
      button.type = 'button';
      button.title = 'Remove ' + path;
      button.setAttribute('aria-label', 'Remove ' + path);
      button.append(element('span', '×'));
      button.onclick = () => remove(path);
      return button;
    }),
  );
  if (!chosen.length) {
    container.append(
      element(
        'p',
        'Add an implementation file below. The tree may be too large, or this revision may have no supported source files.',
      ),
    );
    el('edit-sources').open = true;
  }
}

function demoBar(active) {
  el('try-fix').textContent = active ? 'Exit demo' : 'Try repair demo';
  el('try-fix').dataset.active = active ? 'yes' : 'no';
  el('demo-status').textContent = active
    ? 'Demo · We removed the newline guard in a disposable copy of live.mjs.'
    : 'Run a known failure in Docker to try the repair flow.';
}

export function mountAnalysis(project, request, message) {
  const repo = project.repo;
  const saved = loadSaved(repo);
  el('demo-bar').hidden = repo !== 'SauravMukherjee44/CrashLab';
  let previous = saved?.demo ? null : saved;
  el('try-fix').onclick = async () => {
    if (el('try-fix').dataset.active === 'yes') {
      demoBar(false);
      if (previous) {
        storeSuite(previous);
        render(previous, request);
      } else {
        try {
          sessionStorage.removeItem(storage);
        } catch {
          /* No saved tab. */
        }
        setup();
      }
      return;
    }
    const result = await request(
      'demo',
      { repo, execute: true },
      'Running the interrupted-write demo in an isolated container…',
    );
    if (result) {
      previous = loadSaved(repo);
      render(result, request);
      storeSuite(result);
    }
  };
  let sha = saved?.sha || project.commits[0].sha;
  let list = project.analysis ?? { selected: [], choices: [] };
  let whole = !saved || saved.scope === 'repository';
  function setScope(value) {
    whole = value;
    el('scope-all').setAttribute('aria-pressed', String(value));
    el('scope-focus').setAttribute('aria-pressed', String(!value));
    el('scope-count').textContent = list.total
      ? list.total + ' eligible files in the GitHub tree'
      : 'All supported source files';
    el('picked').hidden = value;
    el('private-ok').checked = false;
    el('sharing').textContent = value
      ? 'Generate sends filtered code from all eligible files to your model in up to 8 batches, plus synthesis. Usage may incur charges. Choose selected files for sensitive projects.'
      : 'Generate sends excerpts from your selection to the model. Exclude sensitive files. Usage may incur charges.';
  }
  el('scope-all').onclick = () => setScope(true);
  el('scope-focus').onclick = () => setScope(false);
  let chosen = saved && !whole ? saved.files.map((f) => f.path) : [...list.selected];
  const refresh = () => {
    setScope(whole);
    displayFiles(chosen, list, (path) => {
      chosen = chosen.filter((file) => file !== path);
      refresh();
    });
  };
  const setup = () => {
    demoBar(false);
    el('analysis-setup').hidden = false;
    el('analysis-result').hidden = true;
    el('private-wrap').hidden = !project.private;
    el('edit-sources').open = false;
    refresh();
    revisions(project, sha);
  };
  el('tirion-view').onclick = () => {
    message();
    selectTool(true);
  };
  el('replay-view').onclick = () => {
    message();
    selectTool(false);
  };
  el('ai-edit').onclick = setup;
  el('reset-sources').onclick = () => {
    chosen = [...list.selected];
    refresh();
    message();
  };
  el('add-source').onsubmit = (event) => {
    event.preventDefault();
    const input = el('ai-path');
    const path = input.value.trim();
    if (chosen.length >= 25) return message('Use Whole repository for a larger analysis.', true);
    if (!path || chosen.includes(path)) return message('Enter a new source file path.', true);
    input.value = '';
    chosen.push(path);
    refresh();
    message();
  };
  async function changeRevision(value) {
    sha = value;
    chosen = [];
    list = { selected: [], choices: [] };
    refresh();
    if (!/^[a-f0-9]{40}$/.test(value)) return message('Enter the full 40-character commit SHA.', true);
    const data = await request('sources', { repo, sha }, 'Finding relevant files in this revision…');
    if (!data) return;
    list = data.analysis;
    chosen = [...list.selected];
    el('edit-sources').open = false;
    refresh();
  }
  el('ai-revision').onchange = (event) => {
    const custom = event.target.value === 'custom';
    el('ai-custom').hidden = !custom;
    if (custom) {
      sha = '';
      chosen = [];
      refresh();
      el('ai-sha').value = '';
      el('ai-sha').focus();
      return;
    }
    changeRevision(event.target.value).catch(() => message('Unable to load revision.', true));
  };
  el('ai-sha').onchange = () =>
    changeRevision(el('ai-sha').value.trim()).catch(() => message('Unable to read commit.', true));
  async function generate() {
    if ((!whole && !chosen.length) || !sha)
      return message('Choose a revision and at least one source file.', true);
    if (project.private && !el('private-ok').checked)
      return message('Confirm permission to share private source with Tirion.', true);
    const job = crypto.randomUUID();
    const done = startTimer(job, repo);
    try {
      const input = {
        repo,
        sha,
        job,
        scope: whole ? 'repository' : 'selected',
        paths: whole ? undefined : chosen,
        consent: true,
        privateConsent: project.private && el('private-ok').checked,
      };
      const result = await request('generate', input, '');
      if (!result) return;
      render(result, request);
      storeSuite(result);
      if (!el('repository').hidden) el('tools').scrollIntoView({ block: 'start' });
    } finally {
      done();
    }
  }
  el('generate').onclick = () =>
    generate().catch(() => message('Generation failed. Check the selected files.', true));
  if (saved) render(saved, request);
  else setup();
}
