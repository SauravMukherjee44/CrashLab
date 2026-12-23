const el = (id) => document.getElementById(id);
const show = (id, value) => {
  const node = el(id);
  if (node.textContent !== String(value)) node.textContent = value;
};
const current = { events: [], done: 0, follow: true, zone: 'IST', connected: false, offset: 0 };
const modelReply = (event) => event.step.startsWith('model.');
const isFailure = (e) =>
  e.pass === false || e.ok === false || ['repair.failed', 'model.fallback'].includes(e.step);
const hasStep = (name) => (e) => e.step === name;
const pad = (n) => String(n).padStart(2, '0');
const sixHours = 21600000;
let source;
function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(pad).join(':');
}
function clock(when, milliseconds = false) {
  const shifted = new Date(when).getTime() + (current.zone === 'IST' ? 19800000 : 0);
  return new Date(shifted).toISOString().slice(11, milliseconds ? 23 : 19);
}
function setConnection(label, healthy, message = '') {
  show('stream', label);
  el('stream').classList.toggle('online', healthy);
  el('live-link').classList.toggle('online', healthy);
  el('live-warning').hidden = !message;
  show('live-warning', message);
}
function status(now) {
  if (!current.connected) return;
  if (current.finished) return setConnection(current.qualified ? 'Six hours logged' : 'Run ended', false);
  if (current.alive === false)
    return setConnection(
      'Worker stopped',
      false,
      'The worker is no longer active. The console is showing its last recorded events.',
    );
  if (current.alive === null)
    return setConnection(
      'Log only',
      false,
      'Worker status is unavailable. Showing the latest recorded log without assuming the worker is running.',
    );
  if (now - current.lastTime > (current.interval + 120) * 1000)
    return setConnection(
      'Quiet',
      false,
      'The worker is present, but the log is overdue. Check the last checkpoint.',
    );
  setConnection(current.active ? 'Running' : 'Waiting for next round', true);
}
function nextRound(now, live) {
  if (!live) return '—';
  if (current.active) return '#' + current.active;
  const wait = current.started + current.done * current.interval * 1000 - now;
  return wait > 0 ? duration(wait + 999) : 'Due';
}
function tick() {
  if (!current.started || el('console').hidden) return;
  const now = Date.now() + current.offset;
  status(now);
  const hasClock = current.connected && current.alive === true && !current.finished;
  const time = hasClock ? now : current.lastTime;
  const elapsed = Math.max(0, time - current.started);
  show('countdown', duration(sixHours - elapsed + 999));
  show('elapsed', duration(elapsed) + (hasClock ? ' elapsed' : ' recorded'));
  show('start-clock', 'Start ' + clock(current.started) + ' ' + current.zone);
  show('end-clock', 'Target ' + clock(current.started + sixHours) + ' ' + current.zone);
  show('next-title', current.active ? 'Current round' : 'Next round in');
  show('next-round', nextRound(now, hasClock));
  const age = Math.max(0, now - current.lastTime);
  show(
    'last-seen',
    'Last event ' + clock(current.lastTime) + ' ' + current.zone + ' · ' + duration(age) + ' ago',
  );
}
function agent(name, busy, reply, message) {
  const online = current.connected && current.alive === true && !current.finished;
  const fallback = reply && ['model.fallback', 'model.offline', 'repair.failed'].includes(reply.step);
  const badge = el(name + '-status');
  let state = reply ? 'Done' : 'Waiting';
  if (fallback) state = 'Fallback';
  if (busy && online) state = 'Working';
  badge.textContent = state;
  badge.dataset.state = badge.textContent;
  show(name + '-info', reply ? message + ' · ' + clock(reply.timestamp) : 'No event this round');
}
function agents() {
  const rows = current.events.filter((e) => e.round === current.latest);
  const explorer = rows.find((e) => modelReply(e) && e.role === 'explorer');
  const repair = rows.find((e) => ['repair.proposal', 'repair.failed'].includes(e.step));
  const auditor = rows.find((e) => modelReply(e) && e.role === 'auditor');
  const measured = rows.filter(hasStep('experiment.finished')).length;
  agent(
    'explorer',
    current.active && !explorer,
    explorer,
    explorer?.step === 'model.response' ? 'Boundary selected' : 'Local priority',
  );
  const info = Number.isFinite(repair?.verifiedPassed)
    ? repair.verifiedPassed + '/12 on proposal'
    : 'No verified proposal';
  agent('tirion', current.active && measured === 12 && !repair, repair, info);
  agent(
    'auditor',
    current.active && repair && !auditor,
    auditor,
    auditor?.step === 'model.response' ? 'Audit returned' : 'Local fallback',
  );
}
function progress() {
  const rows = current.events;
  const last = rows.at(-1);
  current.lastTime = last ? Date.parse(last.timestamp) : current.started;
  current.latest = last?.round ?? 0;
  const done = new Set(rows.filter(hasStep('round.finished')).map((e) => e.round));
  current.done = done.size;
  current.active = done.has(current.latest) ? 0 : current.latest;
  current.finished = current.done === current.rounds;
  current.qualified = current.finished && current.lastTime - Date.parse(rows[0].timestamp) >= sixHours;
  show('rounds-count', current.done + ' / ' + current.rounds);
  show('case-count', rows.filter(hasStep('experiment.finished')).length);
  show('percent', ((100 * current.done) / current.rounds).toFixed(1) + '%');
  const bar = el('segments');
  bar.setAttribute('aria-valuemax', current.rounds);
  bar.setAttribute('aria-valuenow', current.done);
  bar.replaceChildren(
    ...Array.from({ length: current.rounds }, (_, i) => {
      const mark = document.createElement('i');
      if (done.has(i + 1)) mark.className = 'done';
      else if (current.active === i + 1) mark.className = 'active';
      mark.title = 'Round ' + (i + 1) + ' · ' + (mark.className || 'pending');
      return mark;
    }),
  );
  el('download-log').disabled = !rows.length;
  agents();
}
function describe(e) {
  switch (e.step) {
    case 'round.started':
      return ['Omega', 'Seed ' + e.seed];
    case 'round.finished':
      return [
        'Omega',
        e.passed + '/' + e.total + ' passed · ' + (e.total - e.passed) + ' failed on original',
      ];
    case 'repair.proposal':
      return [
        'Tirion',
        e.verifiedPassed == null
          ? 'No verified proposal'
          : e.verifiedPassed +
            '/12 passed · ' +
            e.fixedCount +
            ' fixed · ' +
            e.regressedCount +
            ' regressions',
      ];
    case 'repair.verification':
      return ['Tirion', 'Replaying proposed change'];
    case 'repair.finished':
      return ['Tirion', 'Review step complete'];
    case 'repair.failed':
      return ['Tirion', 'Proposal unavailable'];
    case 'model.response':
      return e.role === 'auditor'
        ? ['Auditor', 'Ledger assessment returned']
        : ['Explorer', 'Boundary priority returned'];
    case 'model.offline':
    case 'model.fallback':
      return [e.role === 'auditor' ? 'Auditor' : 'Explorer', 'Local fallback'];
    case 'workflow.checkpointed':
      return ['Omega', e.phase === 'finished' ? 'Workflow complete' : 'Saved progress'];
    case 'resume.decision':
      return ['Omega', e.decision ?? 'Run decision'];
    case 'worker.exit':
      return ['Worker', (e.ok ? 'Expected ' : 'Unexpected ') + (e.signal ?? 'exit') + ' · ' + e.caseId];
    case 'experiment.finished':
      return ['Worker', (e.pass ? 'PASS' : 'FAIL') + ' · ' + e.caseId];
    default:
      return ['Omega', ''];
  }
}
function category(e) {
  if (modelReply(e)) return 'agents';
  if (e.step.startsWith('repair.')) return 'repair';
  if (e.caseId) return 'cases';
  return 'omega';
}
function line(e) {
  const [name, message] = describe(e);
  const item = document.createElement('details');
  const title = document.createElement('summary');
  title.className = 'log-grid';
  title.dataset.source = name;
  if (isFailure(e)) title.dataset.type = 'failure';
  if (e.pass === true || e.verifiedPassed === 12) title.dataset.type = 'success';
  for (const value of [clock(e.timestamp, true), '#' + pad(e.round), name, e.step, message]) {
    const cell = document.createElement('span');
    cell.textContent = value;
    title.append(cell);
  }
  item.append(title);
  item.addEventListener('toggle', () => {
    if (!item.open) return;
    follow(false);
    if (item.childElementCount === 1) {
      const raw = document.createElement('pre');
      raw.textContent = JSON.stringify(e, null, 2);
      item.append(raw);
    }
    item.scrollIntoView({ block: 'nearest' });
  });
  return item;
}
function matches(e) {
  const kind = el('kind').value;
  if (kind === 'failures' && !isFailure(e)) return false;
  if (!['all', 'failures'].includes(kind) && category(e) !== kind) return false;
  const q = el('query').value.trim().toLowerCase();
  return (
    !q ||
    [clock(e.timestamp, true), '#' + pad(e.round), ...describe(e), JSON.stringify(e)]
      .join(' ')
      .toLowerCase()
      .includes(q)
  );
}
function follow(yes) {
  current.follow = yes;
  el('follow').setAttribute('aria-pressed', String(yes));
  const pane = el('log-lines');
  if (yes) pane.scrollTop = pane.scrollHeight;
  show('tail-mode', yes ? 'Following newest · Select a row for JSON' : 'Scroll held · Live updates continue');
}
function renderLines(appendFrom = 0) {
  const pane = el('log-lines');
  if (!appendFrom) pane.replaceChildren();
  pane.querySelector('.no-lines')?.remove();
  const fragment = document.createDocumentFragment();
  for (const row of current.events.slice(appendFrom)) if (matches(row)) fragment.append(line(row));
  pane.append(fragment);
  const count = pane.childElementCount;
  show('event-count', count + ' / ' + current.events.length);
  if (!count) {
    const message = document.createElement('p');
    message.className = 'no-lines';
    message.textContent = current.events.length
      ? 'No matching events. Try another filter.'
      : 'Waiting for the first recorded event…';
    pane.append(message);
  }
  follow(current.follow);
}
function receive(packet) {
  if (packet.error) {
    current.connected = false;
    agents();
    setConnection(
      'Unavailable',
      false,
      'No readable shift log. Start a run with public logging enabled or configure a live directory.',
    );
    return;
  }
  const previous = current.events.length;
  const continuing =
    packet.events &&
    current.runId === packet.runId &&
    previous <= packet.events.length &&
    current.events.every((event, i) => JSON.stringify(event) === JSON.stringify(packet.events[i]));
  const changed = current.alive !== packet.alive || !current.connected;
  Object.assign(current, packet, { offset: packet.now - Date.now(), connected: true });
  if (packet.events) {
    show('run-label-live', packet.runId + '.jsonl');
    progress();
    renderLines(continuing ? previous : 0);
  } else if (changed) agents();
  tick();
}
function route() {
  const routes = {
    live: 'Live Console',
    inspector: 'Sample report',
    research: 'Research & benchmarks',
    repo: 'GitHub repository',
    home: 'Crash testing for GitHub',
  };
  const hash = location.hash.slice(1);
  const view = Object.hasOwn(routes, hash) ? hash : 'home';
  const live = view === 'live';
  for (const [key, section, link] of [
    ['home', 'home', 'home-link'],
    ['live', 'console', 'live-link'],
    ['repo', 'repository', 'repo-link'],
    ['inspector', 'inspector', 'inspect-link'],
    ['research', 'research', 'research-link'],
  ]) {
    el(section).hidden = view !== key;
    el(link).setAttribute('aria-current', view === key ? 'page' : 'false');
  }
  document.title = 'CrashLab • ' + routes[view];
  globalThis.scrollTo(0, 0);
  if (!live) {
    el('live-link').classList.remove('online');
    source?.close();
    source = null;
    return;
  }
  if (source) return;
  current.connected = false;
  setConnection('Connecting', false);
  source = new EventSource('/api/live');
  source.onmessage = (event) => receive(JSON.parse(event.data));
  source.onerror = () => {
    current.connected = false;
    setConnection(
      'Reconnecting',
      false,
      'Connection lost. Showing the last recorded state while reconnecting.',
    );
    agents();
  };
  follow(current.follow);
}
el('query').addEventListener('input', () => renderLines());
el('kind').addEventListener('change', () => renderLines());
el('follow').addEventListener('click', () => follow(!current.follow));
el('log-lines').addEventListener(
  'scroll',
  (event) => {
    const pane = event.target;
    if (current.follow && pane.scrollHeight - pane.scrollTop - pane.clientHeight > 2) follow(false);
  },
  { passive: true },
);
el('log-lines').addEventListener(
  'wheel',
  (e) => {
    if (e.deltaY < 0) follow(false);
  },
  { passive: true },
);
el('log-lines').addEventListener('touchmove', () => follow(false), { passive: true });
el('tz-toggle').addEventListener('click', () => {
  current.zone = current.zone === 'IST' ? 'UTC' : 'IST';
  show('tz-toggle', 'Time · ' + current.zone + ' ⇄');
  agents();
  renderLines();
  tick();
});
el('download-log').addEventListener('click', () => {
  const link = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob([current.events.map((e) => JSON.stringify(e)).join('\n') + '\n'], {
      type: 'application/x-ndjson',
    }),
  );
  link.href = url;
  link.download = current.runId + '.jsonl';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.addEventListener('keydown', (event) => {
  if (
    event.key === '/' &&
    !el('console').hidden &&
    event.target !== el('query') &&
    !event.ctrlKey &&
    !event.metaKey
  ) {
    event.preventDefault();
    el('query').focus();
  }
});
globalThis.addEventListener('resize', () => {
  if (current.follow && !el('console').hidden) follow(true);
});
globalThis.addEventListener('hashchange', route);
setInterval(tick, 1000);
route();
