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
function render(suite) {
  el('analysis-setup').hidden = true;
  el('analysis-result').hidden = false;
  el('ai-meta').textContent = 'Tirion · ' + suite.sha.slice(0, 8) + ' · ' + suite.framework;
  el('ai-title').textContent =
    suite.tests.length === 1 ? '1 generated crash test' : suite.tests.length + ' generated crash tests';
  el('ai-overview').textContent = suite.summary;
  el('ai-cards').replaceChildren(...suite.tests.map((test) => scenario(test, suite)));
  el('ai-filename').textContent = suite.filename;
  el('ai-code').textContent = suite.code;
  el('ai-coverage').textContent =
    suite.files.length +
    ' files · ' +
    suite.files.reduce((n, f) => n + f.lines, 0) +
    ' lines reviewed · ' +
    new Date(suite.generatedAt).toLocaleString();
  el('ai-download').onclick = () =>
    download(suite.filename.split('/').at(-1), suite.code + '\n', 'text/plain');
  el('ai-export').onclick = () =>
    download(
      'crashlab-' + suite.sha.slice(0, 8) + '.json',
      JSON.stringify(suite, null, 2),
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
function startTimer() {
  const start = Date.now();
  el('ai-progress').hidden = false;
  if (!el('repository').hidden) el('ai-progress').scrollIntoView({ block: 'nearest' });
  el('ai-elapsed').textContent = '0s';
  const timer = setInterval(() => {
    el('ai-elapsed').textContent = Math.floor((Date.now() - start) / 1000) + 's';
  }, 1000);
  return () => {
    clearInterval(timer);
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
  el('ai-count').textContent = chosen.length + ' / 5 files';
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

export function mountAnalysis(project, request, message) {
  const repo = project.repo;
  const saved = loadSaved(repo);
  let sha = saved?.sha || project.commits[0].sha;
  let list = project.analysis ?? { selected: [], choices: [] };
  let chosen = saved ? saved.files.map((f) => f.path) : [...list.selected];
  const refresh = () =>
    displayFiles(chosen, list, (path) => {
      chosen = chosen.filter((file) => file !== path);
      refresh();
    });
  const setup = () => {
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
    if (chosen.length >= 5) return message('Remove a file to make room for another.', true);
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
    if (!chosen.length || !sha) return message('Choose a revision and at least one source file.', true);
    if (project.private && !el('private-ok').checked)
      return message('Confirm permission to share private source with Tirion.', true);
    const done = startTimer();
    try {
      const input = {
        repo,
        sha,
        paths: chosen,
        consent: true,
        privateConsent: project.private && el('private-ok').checked,
      };
      const result = await request('generate', input, '');
      if (!result) return;
      render(result);
      try {
        sessionStorage.setItem(storage, JSON.stringify(result));
      } catch {
        /* Keep the rendered result in memory. */
      }
      if (!el('repository').hidden) el('tools').scrollIntoView({ block: 'start' });
    } finally {
      done();
    }
  }
  el('generate').onclick = () =>
    generate().catch(() => message('Generation failed. Check the selected files.', true));
  if (saved) render(saved);
  else setup();
}
