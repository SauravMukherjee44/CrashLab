const el = (id) => document.getElementById(id);
function tag(name, text, cls) {
  const node = document.createElement(name);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function external(label, url) {
  const link = tag('a', label, 'secondary');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noreferrer';
  return link;
}
function payload(suite) {
  return { repo: suite.repo, ticket: suite.ticket, sha: suite.sha };
}

function results(suite, fix) {
  const table = tag('div', '', 'fix-grid');
  table.append(tag('strong', 'Recovery check'), tag('strong', 'Before'), tag('strong', 'After'));
  suite.tests.forEach((test, i) => {
    const title = tag('span', '');
    title.append(tag('b', test.id), document.createTextNode(test.title));
    table.append(title);
    for (const result of [fix.before, fix.after]) {
      const status = result.cases[i].status;
      table.append(tag('span', status, 'verdict ' + status));
    }
  });
  return table;
}
function showPatch(fix) {
  const diff = tag('pre', '', 'fix-diff');
  for (const line of fix.patch.trimEnd().split('\n')) {
    if (line.startsWith('===') || line.startsWith('+++ b/') || line.startsWith('--- a/')) continue;
    const color = { '+': 'addition', '-': 'removal', '@': 'range' }[line[0]];
    diff.append(tag('span', line + '\n', color));
  }
  return diff;
}

function output(fix) {
  const details = tag('details', '');
  details.append(tag('summary', 'Compare runner logs and test hashes'));
  for (const [label, r] of [
    ['Before', fix.before],
    ['After', fix.after],
  ]) {
    details.append(
      tag('p', label + ' · ' + r.runner + ' · ' + r.duration + ' ms'),
      tag('pre', 'SHA-256 ' + r.testHash + '\n' + r.log),
    );
  }
  return details;
}

function proposal(suite, request, save) {
  const fix = suite.fix;
  const pr = fix.pr;
  const details = tag('details', '', 'pr-review');
  details.append(tag('summary', 'Review GitHub pull request'));
  const compare =
    'https://github.com/' +
    suite.repo +
    '/compare/' +
    encodeURIComponent(pr.base) +
    '...' +
    pr.head +
    '?expand=1&title=' +
    encodeURIComponent(pr.title);
  details.append(
    tag('p', suite.repo + ' · ' + pr.head + ' → ' + pr.base),
    tag('h3', pr.title),
    tag('pre', pr.body),
  );
  const actions = tag('div', '', 'fix-actions');
  if (!fix.configured || Date.now() >= suite.expires) {
    details.append(
      tag(
        'p',
        'Manual submission · Download the patch and apply it in a clean checkout of this commit. Review the changes and push the branch before opening GitHub.',
      ),
      tag(
        'pre',
        'git switch -c ' +
          pr.head +
          ' ' +
          suite.sha +
          '\ngit apply --check crashlab.patch\ngit apply crashlab.patch\ngit diff\ngit add -- ' +
          fix.path +
          '\ngit commit -m "Fix recovery behavior"\ngit push -u origin ' +
          pr.head,
      ),
      tag(
        'p',
        'For in-app submission configure CRASHLAB_PR_REPO and CRASHLAB_PR_TOKEN on the server, restart and regenerate. Use a fine-grained token scoped to this repository with Contents and Pull requests write access.',
      ),
    );
    actions.append(external('Open GitHub comparison ↗', compare));
  } else {
    details.append(
      tag(
        'p',
        'This publishes one implementation file to a new branch and opens a draft PR. Repository workflows may run. No generated tests or raw logs are posted.',
      ),
    );
    const label = tag('label', '', 'private-check');
    const check = document.createElement('input');
    check.type = 'checkbox';
    label.append(check, 'I reviewed the diff, PR text and destination.');
    const submit = tag('button', 'Create draft PR', 'primary');
    submit.hidden = true;
    check.onchange = () => {
      submit.hidden = !check.checked;
    };
    submit.onclick = async () => {
      if (!check.checked) return;
      const result = await request(
        'publish',
        { ...payload(suite), fixId: fix.id, branch: pr.head, base: pr.base, publish: true, reviewed: true },
        'Checking the base revision and publishing the reviewed patch…',
      );
      if (result) {
        fix.pull = result;
        save(suite);
        details.replaceWith(external('Open draft PR #' + result.number + ' ↗', result.url));
      }
    };
    details.append(label);
    actions.append(submit);
  }
  details.append(actions);
  return details;
}

function report(suite, request, save, download) {
  const fix = suite.fix;
  const card = tag('div', '', 'fix-report');
  const top = tag('div', '', 'fix-top');
  const total = suite.tests.length;
  top.append(
    tag('h2', fix.verified ? 'Repair passed all checks' : 'Repair needs work'),
    tag(
      'b',
      fix.before.passed + '/' + total + ' → ' + fix.after.passed + '/' + total,
      fix.verified ? 'passed' : 'failed',
    ),
  );
  const diffHead = tag('div', '', 'fix-top');
  const patch = tag('button', 'Download patch', 'secondary');
  patch.onclick = () => download('crashlab.patch', fix.patch, 'text/plain');
  diffHead.append(tag('code', fix.path), patch);
  card.append(
    top,
    tag('p', fix.reason),
    results(suite, fix),
    tag(
      'p',
      'Same test file · SHA-256 ' +
        fix.after.testHash.slice(0, 12) +
        ' · Fresh ' +
        fix.after.runner +
        ' container',
      'fix-hash',
    ),
    diffHead,
    showPatch(fix),
    output(fix),
  );
  if (!fix.verified)
    card.append(
      tag('p', 'PR blocked. Inspect the new output and retry the repair against the original failure.'),
    );
  else if (suite.demo) {
    const demo = tag('details', '', 'pr-review');
    demo.append(
      tag('summary', 'Preview draft PR · Demo only'),
      tag('h3', fix.title),
      tag('pre', fix.pr.body),
    );
    card.append(
      demo,
      tag(
        'p',
        'Demo only · The original GitHub file already has a guard. Publishing this simulated change is disabled.',
      ),
    );
  } else if (fix.pull) card.append(external('Open draft PR #' + fix.pull.number + ' ↗', fix.pull.url));
  else card.append(proposal(suite, request, save));
  return card;
}

export function repairPanel(suite, request, save, download) {
  const section = el('repair-panel');
  section.replaceChildren();
  section.hidden = suite.execution?.status !== 'failed';
  if (section.hidden) return;
  const fix = suite.fix;
  if (fix) section.append(report(suite, request, save, download));
  if (fix?.verified) return;
  if (!suite.ticket || Date.now() >= suite.expires) {
    section.append(tag('p', 'Generate and run the tests again to start a new repair session.'));
    return;
  }
  const row = tag('div', '', 'sand-row');
  const copy = tag('div', '');
  copy.append(
    tag('h3', 'Repair with Tirion'),
    tag(
      'p',
      'Send filtered source, tests and assertion details to your model. Retest the change in a fresh sandbox. GitHub stays unchanged.',
    ),
  );
  const button = tag('button', fix ? 'Try another fix' : 'Fix & retest', 'primary');
  const check = document.createElement('input');
  check.type = 'checkbox';
  if (suite.private) {
    const label = tag('label', '', 'private-check');
    label.append(check, 'I can share these private repair details with the model.');
    copy.append(label);
    button.hidden = true;
    check.onchange = () => {
      button.hidden = !check.checked;
    };
  }
  row.append(copy, button);
  section.append(row);
  button.onclick = async () => {
    button.textContent = 'Repairing…';
    const result = await request(
      'repair',
      { ...payload(suite), execute: true, consent: true, privateConsent: check.checked },
      'Tirion is preparing a patch. CrashLab will run the unchanged tests on a fresh copy…',
    );
    if (result) {
      suite.fix = result;
      el('execute').hidden = true;
      save(suite);
    }
    repairPanel(suite, request, save, download);
    if (result && !el('repository').hidden) section.scrollIntoView({ block: 'start' });
  };
}
