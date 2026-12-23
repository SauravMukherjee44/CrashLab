import { scenarios, phaseAt } from './simulations.js';
const get = (id) => document.getElementById(id);
const space = 'http://www.w3.org/2000/svg';
function draw(parent, tag, attrs) {
  const node = document.createElementNS(space, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

function buildChip() {
  const sprite = [
    '0100000010',
    '0010000100',
    '0111111110',
    '1111111111',
    '1010110011',
    '1101110011',
    '1010110011',
    '1111111111',
    '0111111110',
    '0011001100',
  ];
  const raised = get('voxel');
  // Orthographic projection of a stepped chip with two recessed eyes.
  sprite.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] !== '1') continue;
      const x = 310 + (i - j) * 11;
      const y = 143 + (i + j - 9) * 6.2;
      const unit = draw(raised, 'g', { transform: 'translate(' + x + ' ' + y + ')' });
      if (sprite[j + 1]?.[i] !== '1')
        draw(unit, 'path', {
          d: 'M-11 0 0 6.2V30L-11 23.8Z',
          fill: 'url(#depth)',
          stroke: '#ff7a32',
          'stroke-width': 0.7,
        });
      if (row[i + 1] !== '1')
        draw(unit, 'path', {
          d: 'M11 0 0 6.2V30L11 23.8Z',
          fill: '#bd390e',
          stroke: '#ee5517',
          'stroke-width': 0.7,
        });
      draw(unit, 'path', {
        d: 'M0 -6.3 11.2 0 0 6.3 -11.2 0Z',
        fill: 'hsl(' + (31 - j) + ',100%,' + (72 - i * 0.95 - j * 0.8) + '%)',
        stroke: '#ffb16b',
        'stroke-width': 0.65,
      });
    }
  });
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const x = 310 + sign * (9 + i * 9);
      const y = 273 - (9 + i * 9) * 0.56;
      draw(get('core-pins'), 'path', { d: 'M' + x + ' ' + (y + 4) + 'v9' });
    }
  }
}
function buildNode(item) {
  const { x, y, node, label } = item;
  const rx = x < 310 ? 1 : -1;
  const ry = y < 210 ? 1 : -1;
  const wire = draw(get('lab-wires'), 'g', {
    'data-wire': node,
    transform: 'translate(' + x + ' ' + y + ') scale(' + rx + ' ' + ry + ')',
  });
  const path = 'M0 0 57 32H93L187 85';
  for (const offset of [-8, 8]) {
    draw(wire, 'path', {
      d: path,
      transform: 'translate(0 ' + offset + ')',
      stroke: '#9b5739',
      'stroke-width': 1,
    });
  }
  draw(wire, 'path', { d: path, stroke: 'currentColor', 'stroke-width': 7, opacity: 0.15 });
  draw(wire, 'path', { d: path, stroke: 'currentColor', 'stroke-width': 2 });
  draw(wire, 'path', {
    d: path,
    stroke: '#ffdcad',
    'stroke-width': 3,
    'stroke-dasharray': '9 64',
    class: 'lab-packet',
  });
  const group = draw(get('lab-nodes'), 'g', {
    'data-node': node,
    transform: 'translate(' + x + ' ' + y + ')',
  });
  draw(group, 'ellipse', { cy: 12, rx: 92, ry: 60, fill: 'url(#heat)', class: 'lab-flare' });
  draw(group, 'use', { href: '#lab-tile', y: 12 });
  draw(group, 'use', { href: '#lab-tile', y: -1 });
  draw(group, 'path', {
    d: 'M-55 0 0-31 55 0 0 31Z',
    stroke: 'currentColor',
    'stroke-width': 1.6,
    class: 'lab-rim',
  });
  draw(group, 'use', { href: '#' + node + '-glyph', transform: 'matrix(.89 .5 -.89 .5 0 0)' });
  const textY = ry > 0 ? -58 : 87;
  const caption = draw(group, 'text', { x: 0, y: textY, 'text-anchor': 'middle', fill: 'currentColor' });
  caption.textContent = label;
  const flag = draw(group, 'g', { class: 'lab-flag', transform: 'translate(48 -29)' });
  draw(flag, 'circle', { r: 14, fill: '#120f10', stroke: 'currentColor', 'stroke-width': 2 });
  draw(flag, 'path', {
    stroke: 'currentColor',
    'stroke-width': 2.4,
    'stroke-linecap': 'round',
    class: 'lab-symbol',
  });
}

const stage = get('home');
const media = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
const duration = 8200;
const buttons = [];
let selected = 0;
let elapsed = 0;
let previousTime = 0;
let paused = media.matches;
let lastPhase = '';
let frame;
function showPhase(phase) {
  const item = scenarios[selected];
  const node = get('board');
  node.dataset.phase = phase;
  const labels = {
    inject: 'Injecting fault',
    failed: 'Failure detected',
    repair: 'Retesting fix',
    passed: 'Retest complete',
  };
  get('sim-phase').textContent = labels[phase];
  get('sim-before').textContent = phase === 'inject' ? 'Running check…' : item.run(false);
  get('sim-after').textContent =
    phase === 'passed' ? item.run(true) : phase === 'repair' ? 'Running same check…' : 'Waiting for retest';
  stage.dataset.phase = phase;
  const mark = node.querySelector('.is-hot .lab-symbol');
  mark.setAttribute('d', phase === 'passed' ? 'M-6 0 -2 4 6-5' : 'M-4-4 4 4M-4 4 4-4');
  lastPhase = phase;
}
function display() {
  const item = scenarios[selected];
  get('sim-fault').textContent = item.fault;
  get('sim-count').textContent = '0' + (selected + 1) + ' / 0' + scenarios.length;
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === selected)));
  for (const element of get('board').querySelectorAll('[data-wire],[data-node]')) {
    element.classList.toggle('is-hot', (element.dataset.node || element.dataset.wire) === item.node);
  }
  showPhase(paused ? 'passed' : phaseAt(elapsed));
}
function tick(now) {
  if (previousTime) elapsed += Math.min(now - previousTime, 250);
  previousTime = now;
  if (elapsed >= duration) {
    elapsed = 0;
    selected = (selected + 1) % scenarios.length;
    display();
  }
  if (phaseAt(elapsed) !== lastPhase) showPhase(phaseAt(elapsed));
  get('scenario-options').style.setProperty('--elapsed', String(elapsed / duration));
  frame = requestAnimationFrame(tick);
}
function schedule() {
  cancelAnimationFrame(frame);
  previousTime = 0;
  const stopped = paused || document.hidden || stage.hidden;
  stage.classList.toggle('stopped', stopped);
  if (!stopped) frame = requestAnimationFrame(tick);
  const action = paused ? 'Play simulation' : 'Pause simulation';
  get('sim-pause').setAttribute('aria-label', action);
  get('sim-pause').title = action;
  get('sim-pause')
    .querySelector('use')
    .setAttribute('href', paused ? '#play' : '#pause');
}
function choose(index) {
  selected = (index + scenarios.length) % scenarios.length;
  elapsed = paused ? duration * 0.75 : 0;
  get('scenario-options').style.setProperty('--elapsed', String(elapsed / duration));
  display();
  schedule();
}
function init() {
  buildChip();
  scenarios.forEach((item, i) => {
    buildNode(item);
    const button = document.createElement('button');
    const icon = draw(button, 'svg', { 'aria-hidden': 'true' });
    draw(icon, 'use', { href: '#' + item.icon });
    button.append(document.createTextNode(item.name));
    button.onclick = () => choose(i);
    buttons.push(button);
    get('scenario-options').append(button);
  });
  get('sim-prev').onclick = () => choose(selected - 1);
  get('sim-next').onclick = () => choose(selected + 1);
  get('sim-pause').onclick = () => {
    paused = !paused;
    schedule();
  };
  get('start-home').onclick = () => {
    get('home-url').scrollIntoView({ block: 'center' });
    get('home-url').focus({ preventScroll: true });
  };
  media.addEventListener('change', () => {
    paused = media.matches;
    choose(selected);
  });
  globalThis.addEventListener('hashchange', schedule);
  document.addEventListener('visibilitychange', schedule);
  choose(0);
}
init();
