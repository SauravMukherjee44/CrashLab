import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep } from '@future-agi/omega-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, existsSync, appendFileSync, openSync, closeSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { atomic, experiments } from './experiments.mjs';
const args = process.argv.slice(2);
const options = { dir: '.crashlab/demo', rounds: '73', interval: '300', seed: '20261223', candidate: './candidate.mjs' };
for (let i = 0; i < args.length; i += 2) {
  const key = args[i]?.replace(/^--/, '');
  if (!(key in options) || args[i + 1] === undefined) throw Error(`Invalid option ${args[i]}`);
  options[key] = args[i + 1];
}
const rounds = Number(options.rounds), interval = Number(options.interval), seed = Number(options.seed);
if (!Number.isInteger(rounds) || rounds < 1 || !Number.isFinite(interval) || interval < 0 || !Number.isSafeInteger(seed) || seed < 0) throw Error('Invalid rounds, interval or seed');
const dir = resolve(options.dir), candidate = resolve(options.candidate);
mkdirSync(join(dir, 'runs'), { recursive: true });
const manifestPath = join(dir, 'shift.json');
const config = { rounds, interval, seed, candidate };
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { config, started: Date.now(), runId: new Date().toISOString().replace(/[:.]/g, '-') };
if (JSON.stringify(manifest.config) !== JSON.stringify(config)) throw Error('Resume requires identical options; use a new --dir for a new run');
const lockPath = join(dir, 'shift.lock');
function lock() {
  try { const fd = openSync(lockPath, 'wx'); closeSync(fd); atomic(lockPath, { pid: process.pid }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const owner = JSON.parse(readFileSync(lockPath, 'utf8'));
    try { process.kill(owner.pid, 0); } catch (e) { if (e.code === 'ESRCH') { rmSync(lockPath); return lock(); } throw e; }
    throw Error(`Shift already locked by pid ${owner.pid}`);
  }
}
lock();
const log = (step, data = {}) => appendFileSync(join(dir, 'runs', `${manifest.runId}.jsonl`), JSON.stringify({ timestamp: new Date().toISOString(), step, ...data }) + '\n');
try {
  if (!existsSync(manifestPath)) atomic(manifestPath, manifest);
  for (let round = 0; round < rounds; round++) {
    const directory = join(dir, 'runs', manifest.runId, `round-${String(round + 1).padStart(3, '0')}`);
    mkdirSync(directory, { recursive: true });
    const donePath = join(directory, 'done.json');
    if (existsSync(donePath)) continue;
    const delay = manifest.started + round * interval * 1000 - Date.now();
    if (delay > 0) await sleep(delay);
    const roundLog = (step, data) => log(step, { round: round + 1, ...data });
    roundLog('round.started', { seed: seed + round });
    const model = { id: 'tirion-local', supports: ['text'], generate: async request => {
      const prompt = JSON.stringify(request.messages.map(m => ({ role: m.role, content: m.content })));
      if (process.env.CRASHLAB_MODEL === 'offline') {
        roundLog('model.offline', { mode: 'deterministic', authoritative: false });
        return { content: prompt.includes('AUDIT_MEASURED') ? 'Measured ledger evidence is authoritative; report failed cases, never override results.' : ['beforeWrite', 'afterCommit', 'none'][(seed + round) % 3] };
      }
      const scratch = mkdtempSync(join(tmpdir(), 'crashlab-model-'));
      try {
        const content = execFileSync('tirion', ['--mode', 'ask', '--no-subagents', '--prompt', prompt], { cwd: scratch, timeout: 65000, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', maxBuffer: 1024 * 1024 }).trim().slice(0, 600);
        if (!content) throw Error('Empty model response');
        roundLog('model.response', { content });
        return { content };
      } catch {
        roundLog('model.fallback', { reason: 'model invocation failed or returned empty output', authoritative: false });
        return { content: 'afterCommit' };
      } finally { rmSync(scratch, { recursive: true, force: true }); }
    } };
    const role = (id, instructions) => ({ id, name: id, model: model.id, instructions, tools: [] });
    const agents = [role('explorer', 'Choose exactly one risk boundary: beforeWrite, afterCommit, none. Reply only with that token.'), role('auditor', 'Interpret measured duplicate or missing reservation effects across releases in at most two short sentences. Computed evidence is authoritative.')];
    const tools = new ToolRegistry();
    tools.register(tool({ name: 'experiment', description: 'Execute isolated real SQLite crash and retry experiments for all version directions and boundaries.', inputSchema: { choice: 'string' }, execute: ({ choice }) => {
      const token = ['beforeWrite', 'afterCommit', 'none'].find(x => String(choice).includes(x)) || 'afterCommit';
      const evidence = experiments({ directory, candidate, seed: seed + round, round, choice: token, log: roundLog });
      return { summary: JSON.stringify({ total: evidence.total, passed: evidence.passed, failed: evidence.failed, anomalies: evidence.results.filter(r => !r.pass).map(r => ({ id: r.id, audit: r.audit, exitsValid: r.exits.every(e => e.ok) })) }) };
    } }));
    const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
    const graph = defineWorkflow({ id: 'crashlab', name: 'CrashLab', steps: [inputStep(), agentStep('choose', agents[0], { input: 'Choose risk boundary for seed {{input.seed}}' }), toolStep('execute', 'experiment', { arguments: { choice: '{{nodes.choose.content}}' } }), agentStep('inspect', agents[1], { input: 'AUDIT_MEASURED {{nodes.execute.content.summary}}' }), outputStep('final', { inputFrom: 'nodes.inspect.content' })] }).workflow;
    const checkpointPath = join(directory, 'checkpoint.json');
    const runner = new AgentWorkflowRunner({ runtime, agents, onEvent: event => {
      if (event.kind === 'workflow.checkpointed') { atomic(checkpointPath, event.checkpoint); roundLog('workflow.checkpointed', { phase: event.checkpoint.phase, nextNodeIds: event.checkpoint.nextNodeIds }); }
    } });
    const checkpoint = existsSync(checkpointPath) ? JSON.parse(readFileSync(checkpointPath, 'utf8')) : null;
    const result = checkpoint ? await runner.resume(graph, { input: checkpoint.state.input }, { checkpoint }) : await runner.run(graph, { input: { seed: seed + round } });
    if (result.error || !existsSync(join(directory, 'evidence.json'))) throw Error(`Workflow failed: ${JSON.stringify(result.error ?? result.status)}`);
    atomic(donePath, { status: result.status, output: result.output, completed: new Date().toISOString() });
    const evidence = JSON.parse(readFileSync(join(directory, 'evidence.json'), 'utf8'));
    roundLog('round.finished', { status: result.status, passed: evidence.passed, total: evidence.total, failed: evidence.failed });
    console.log(JSON.stringify({ round: round + 1, passed: evidence.passed, total: evidence.total, failed: evidence.failed, evidence: join(directory, 'evidence.json') }));
  }
} finally { rmSync(lockPath, { force: true }); }
