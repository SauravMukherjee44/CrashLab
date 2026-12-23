import { setTimeout as sleep } from 'node:timers/promises';
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep } from '@future-agi/omega-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, existsSync, appendFileSync, openSync, closeSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { atomic, experiments } from './experiments.mjs';
import { repair } from './repair.mjs';
import { tirionCLI } from './tirion-cli.mjs';
const args = process.argv.slice(2);
const options = { dir: '', rounds: '1', interval: '0', seed: '20261223', candidate: './candidate.mjs' };
for (let i = 0; i < args.length; i += 2) {
  const key = args[i]?.replace(/^--/, '');
  if (!(key in options) || args[i + 1] === undefined) throw Error(`Invalid option ${args[i]}`);
  options[key] = args[i + 1];
}
const rounds = Number(options.rounds), interval = Number(options.interval), seed = Number(options.seed);
const validSchedule = (rounds === 1 && interval === 0) || (rounds === 73 && interval === 300);
if (!validSchedule || !Number.isSafeInteger(seed) || seed < 0) throw Error('Use one immediate round or the explicit 73-round schedule and a nonnegative integer seed');
if (!options.dir) mkdirSync('.crashlab', { recursive: true });
const dir = options.dir ? resolve(options.dir) : mkdtempSync(resolve('.crashlab/short-'));
const candidate = resolve(options.candidate);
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
let modelScratch;
const terminate = () => {
  try { if (modelScratch) rmSync(modelScratch, { recursive: true, force: true }); }
  finally { rmSync(lockPath, { force: true }); process.exit(143); }
};
process.once('SIGTERM', terminate);
const publicLog = process.env.CRASHLAB_PUBLIC_LOG === '1';
const logDir = publicLog ? resolve('runs') : join(dir, 'runs');
if (publicLog && !/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(manifest.runId)) throw Error('Invalid public run id');
mkdirSync(logDir, { recursive: true });
const log = (step, data = {}) => {
  if (publicLog && step === 'worker.exit' && data.ok === true && data.signal === null) return;
  // Public logs use a strict allowlist, never arbitrary model, repair or error text.
  const safe = publicLog ? Object.fromEntries(Object.entries(data).filter(([key, value]) =>
    (['round', 'seed', 'passed', 'total', 'failed', 'fixedCount', 'regressedCount', 'verifiedPassed'].includes(key) && typeof value === 'number' && Number.isFinite(value)) ||
    (key === 'caseId' && typeof value === 'string' && /^(none|afterCommit|beforeWrite)-(baseline|candidate)-(baseline|candidate)$/.test(value)) ||
    (key === 'failed' && Array.isArray(value) && value.every(id => typeof id === 'string' && /^(none|afterCommit|beforeWrite)-(baseline|candidate)-(baseline|candidate)$/.test(id))) ||
    (key === 'signal' && (value === 'SIGKILL' || value === null)) ||
    (key === 'role' && ['explorer', 'auditor'].includes(value)) ||
    (key === 'decision' && ['skip-done', 'restore-finished', 'resume', 'run'].includes(value)) ||
    (key === 'phase' && ['finished', 'running', 'pending', 'after_superstep'].includes(value)) ||
    (['authoritative', 'repairFailed', 'mergeAllowed', 'pass', 'ok'].includes(key) && typeof value === 'boolean')
  )) : data;
  appendFileSync(join(logDir, `${manifest.runId}.jsonl`), JSON.stringify({ timestamp: new Date().toISOString(), step, ...safe }) + '\n');
};
try {
  if (!existsSync(manifestPath)) atomic(manifestPath, manifest);
  for (let round = 0; round < rounds; round++) {
    const directory = join(dir, 'runs', manifest.runId, `round-${String(round + 1).padStart(3, '0')}`);
    mkdirSync(directory, { recursive: true });
    const donePath = join(directory, 'done.json');
    if (existsSync(donePath)) { log('resume.decision', { round: round + 1, decision: 'skip-done' }); continue; }
    const waitMs = manifest.started + round * interval * 1000 - Date.now();
    if (waitMs > 0) await sleep(waitMs);
    const roundLog = (step, data) => log(step, { round: round + 1, ...data });
    roundLog('round.started', { seed: seed + round });
    const makeModel = modelRole => ({ id: `tirion-local-${modelRole}`, supports: ['text'], generate: async request => {
      const text = content => typeof content === 'string' ? content : Array.isArray(content) ? content.map(part => typeof part === 'string' ? part : part.text ?? '').join('\n') : content?.text ?? '';
      const prompt = request.messages.map(m => text(m.content)).filter(Boolean).join('\n\n');
      if (process.env.CRASHLAB_MODEL === 'offline') {
        roundLog('model.offline', { role: modelRole, mode: 'deterministic', authoritative: false });
        return { content: prompt.includes('AUDIT_MEASURED') ? 'Measured ledger evidence is authoritative; report failed cases, never override results.' : ['beforeWrite', 'afterCommit', 'none'][(seed + round) % 3] };
      }
      const scratch = modelScratch = mkdtempSync(join(tmpdir(), 'crashlab-model-'));
      try {
        const content = execFileSync(tirionCLI(), ['--in-process', '--mode', 'ask', '--no-subagents', '--prompt', prompt], { cwd: scratch, timeout: 65000, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', maxBuffer: 1024 * 1024 }).trim().slice(0, 600);
        if (!content) throw Error('Empty model response');
        roundLog('model.response', { role: modelRole, content, authoritative: false });
        return { content };
      } catch {
        roundLog('model.fallback', { role: modelRole, reason: 'model invocation failed or returned empty output', authoritative: false });
        return { content: 'afterCommit' };
      } finally { rmSync(scratch, { recursive: true, force: true }); modelScratch = undefined; }
    } });
    const models = [makeModel('explorer'), makeModel('auditor')];
    const role = (id, instructions) => ({ id, name: id, model: `tirion-local-${id}`, instructions, tools: [] });
    const agents = [role('explorer', 'Prioritize exactly one boundary: beforeWrite, afterCommit, none. Start with that token, then briefly explain the choice using previous failing case ids and counts, or initial crash risk when unavailable. none means successful acknowledgment followed by duplicate delivery, not absence of risk.'), role('auditor', 'Give release advice in at most three sentences, grounded only in measured version direction, counts and proposal regression results. Explicitly label none as successful acknowledgment followed by duplicate delivery. The deterministic ledger is authoritative, never the LLM alone. Do not invent merge claims; a proposal is not a merge. Missing or failed repair results mean no merge and insufficient proposal evidence.')];
    const tools = new ToolRegistry();
    tools.register(tool({ name: 'experiment', description: 'Execute isolated real SQLite crash and retry experiments for all version directions and boundaries.', inputSchema: { choice: 'string' }, execute: ({ choice }) => {
      const token = String(choice).trim().match(/^(beforeWrite|afterCommit|none)\b/)?.[1] || 'afterCommit';
      const evidence = experiments({ directory, candidate, seed: seed + round, round, choice: token, log: roundLog });
      let proposal;
      try {
        proposal = repair({ directory, campaignDir: dir, candidate, seed: seed + round, round, log: roundLog, summary: evidence });
        // Validate transport here too: malformed proposals fail closed.
        if (!proposal || typeof proposal !== 'object' || typeof proposal.then === 'function') throw Error('Invalid synchronous repair proposal');
        JSON.stringify(proposal);
        roundLog('repair.proposal', { proposal, fixedCount: proposal.fixedCount, regressedCount: proposal.regressedCount, verifiedPassed: proposal.passed, mergeAllowed: false });
      } catch {
        proposal = { repairFailed: true, mergeAllowed: false };
        roundLog('repair.failed', proposal);
      }
      return { summary: JSON.stringify({ evidence: { total: evidence.total, passed: evidence.passed, failed: evidence.failed, example: evidence.results.find(r => !r.pass)?.audit[0] }, proposal, mergeAllowed: false, none: 'successful acknowledgment followed by duplicate delivery' }) };
    } }));
    const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(models[0]).register(models[1]) });
    const graph = defineWorkflow({ id: 'crashlab', name: 'CrashLab', steps: [inputStep(), agentStep('choose', agents[0], { input: 'Choose risk boundary for seed {{input.seed}}. Previous original ledger counts and failed ids: {{input.previous}}' }), toolStep('execute', 'experiment', { arguments: { choice: '{{nodes.choose.content}}' } }), agentStep('inspect', agents[1], { input: 'AUDIT_MEASURED {{nodes.execute.content.summary}}' }), outputStep('final', { inputFrom: 'nodes.inspect.content' })] }).workflow;
    const checkpointPath = join(directory, 'checkpoint.json');
    const runner = new AgentWorkflowRunner({ runtime, agents, onEvent: event => {
      if (event.kind === 'workflow.checkpointed') { atomic(checkpointPath, event.checkpoint); roundLog('workflow.checkpointed', { phase: event.checkpoint.phase, nextNodeIds: event.checkpoint.nextNodeIds }); }
    } });
    const checkpoint = existsSync(checkpointPath) ? JSON.parse(readFileSync(checkpointPath, 'utf8')) : null;
    const previousPath = join(dir, 'runs', manifest.runId, `round-${String(round).padStart(3, '0')}`, 'evidence.json');
    const previousEvidence = round > 0 && existsSync(previousPath) ? JSON.parse(readFileSync(previousPath, 'utf8')) : null;
    const previous = previousEvidence ? { total: previousEvidence.total, passed: previousEvidence.passed, failed: previousEvidence.failed, failedIds: previousEvidence.results.filter(r => !r.pass).map(r => r.id) } : null;
    roundLog('resume.decision', { decision: checkpoint?.phase === 'finished' ? 'restore-finished' : checkpoint ? 'resume' : 'run' });
    const result = checkpoint?.phase === 'finished'
      ? { status: 'finished', output: checkpoint.state.output }
      : checkpoint ? await runner.resume(graph, { input: checkpoint.state.input }, { checkpoint }) : await runner.run(graph, { input: { seed: seed + round, previous: JSON.stringify(previous) } });
    if (result.error || !existsSync(join(directory, 'evidence.json'))) throw Error(`Workflow failed: ${JSON.stringify(result.error ?? result.status)}`);
    atomic(donePath, { status: result.status, output: result.output, completed: new Date().toISOString() });
    const evidence = JSON.parse(readFileSync(join(directory, 'evidence.json'), 'utf8'));
    roundLog('round.finished', { status: result.status, passed: evidence.passed, total: evidence.total, failed: evidence.failed });
    console.log(JSON.stringify({ round: round + 1, passed: evidence.passed, total: evidence.total, failed: evidence.failed, evidence: join(directory, 'evidence.json') }));
  }
} finally { process.removeListener('SIGTERM', terminate); rmSync(lockPath, { force: true }); }
