# CrashLab

[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=SauravMukherjee44_CrashLab&metric=alert_status)](https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab)

**Turn a GitHub revision into recovery tests.**

Connect a GitHub repository and pick a commit. CrashLab suggests implementation files, an existing test and a manifest. Tirion uses excerpts to propose realistic interruptions and write tests in the project's own language. Each scenario links to evidence in the pinned commit and names the behavior the test should check.

## Generate tests with Tirion

1. Use Node.js 22.18+ and npm on macOS or Linux. Install [Tirion](https://www.tirioncode.com/reference/getting-started/install/) and configure a model that works in headless ask mode. Set `CRASHLAB_TIRION` to the absolute executable path if it is outside the supported installation directories.
2. Run `npm ci` and `npm start`. Open [Connect repo](http://127.0.0.1:4173/#repo). Enter a GitHub URL or `owner/repo`. Reading public GitHub metadata needs no sign-in.
3. Select a revision under **Tirion analysis**. Review the proposed files. **Customize files** lets you remove irrelevant files or add a specific repository path. Include the code that owns the operation and, if available, a test showing how to invoke it.
4. **Generate crash tests** sends selected excerpts to the configured model. Review the scenarios, linked lines and assertions. Download the test file or export the JSON report with commit, source references and generated code.
5. Review the proposed path, imports, dependencies, side effects and assertions before placing the file in an isolated checkout of the pinned revision. Run your usual test runner there. The UI labels drafts as unexecuted. A proposed failure mode is a hypothesis until tested.

For example, on CrashLab's own repo, select `live.mjs`, `live.test.mjs` and `package.json` to target recovery after interrupted event-log writes. On a retry library, select its sync and async implementations and tests to target timeout, retry exhaustion and cancellation.

### Scope and data handling

- The reader recognizes many common source formats including JavaScript, TypeScript, Python, Go, Java, Rust, Ruby, PHP, Swift and C#. Repositories without supported application code or with insufficient context may need different files. There is no guarantee of a runnable suite for every repository.
- Selection uses file names and paths. The model sees numbered excerpts from up to five files of at most 128 KB each. Implementation excerpts are limited to 6,500 characters each, supporting files to 2,800. A large or truncated directory listing can require manual path entry. No full-repository coverage is implied.
- Requests use the existing local Tirion configuration. CrashLab starts a short-lived ask-mode session in a temporary directory, disables tools and subagents, and passes source as data on standard input. GitHub credentials are excluded from the CLI environment. No repository code or generated test is executed by this flow. Model calls may consume quota. Tirion or the configured provider may retain request data.
- Common sensitive paths and lines are filtered heuristically. This cannot guarantee secret removal. Choose only files you are authorized to share and avoid sensitive code. Private repositories require an additional explicit confirmation before generation. No generation happens just by connecting.
- CrashLab validates the response shape, test IDs and source line references. It displays code as text and keeps the latest draft in browser session storage. Disconnect clears this tab's saved results. Invalid or unavailable responses produce an error instead of a sample.
- The reservation replay and the Night Shift worker remain separate. No run is scheduled by analyzing a GitHub repository.

## Optional reservation replay

Can we deploy or roll back while a job is in flight? This adapter checks that every order reserves its requested quantity once and that a second valid purchase still succeeds. It measures SQLite rows after each experiment.

The local sample uses globally unique order IDs and synthetic inventory. A candidate refactor changes the reservation key from the order ID to a tenant-prefixed ID. Each version recognizes its own retries. When the worker changes between deliveries, the keys disagree. The experiment uses separate Node processes and real SIGKILL failures. It never calls a commerce API.

Select **Reservation replay** after connecting. This deterministic check needs no model.

1. Pick the old and new commits. Branches are pinned at connection time. You can choose a recent commit, paste a full SHA, or refresh the branch list.
2. Select **Read files** and enter a repository-relative key file for each side. Compare one file at two commits, or point to separate implementations in the same commit.
3. Select **Run 12 tests**. Choose any result to see the SQLite rows for both synthetic orders. **Change versions** starts another comparison. **Run again** uses the same pinned revisions. **Export JSON** saves the report, including the selected SHA values, key formats and measured cases.

To try a live GitHub read, use **Try with SauravMukherjee44/CrashLab**. Compare `baseline.mjs` and `candidate.mjs` to see four failures. Compare `baseline.mjs` with itself for a passing control. The sample report is a separate recorded view.

### How to describe your keys

CrashLab checks reservation keys for duplicate and missing inventory reservations. GitHub files are treated as data. Reservation replay never checks out the repo, runs install scripts, imports remote code or sends it to a model. The test worker simulates the selected key formats in fresh local SQLite databases. Application behavior outside this contract needs separate testing.

For any language, commit a `crashlab.json` representing the key formats in your actual implementation. For example, to test an order ID against a tenant-prefixed key, use this file at the same commit on both sides.

```json
{
  "baseline": "{orderId}",
  "candidate": "{tenant}:{orderId}"
}
```

Alternatively, keep `{"reservationKey":"{orderId}"}` in one file and change it with each revision. Pick each SHA explicitly. Rules support `{tenant}`, `{orderId}`, `{quantity}`, letters, digits, and `_ : / . -` without spaces. Limit the format to 120 characters. Use synthetic identifiers and no secrets.

The reader also recognizes a standalone named export in a JS, MJS or TS file. It accepts a destructured arrow function returning one string field or a simple template literal, as in [baseline.mjs](./baseline.mjs) and [candidate.mjs](./candidate.mjs). No imports, helper calls or extra statements. Files are limited to 16 KB. For unsupported code, **Enter keys** models formats you supply. The report labels this as manual input. Only the commit identities are checked against GitHub in that mode.

### Private access and storage

The local server supports one optional private repository. Set `CRASHLAB_GITHUB_REPO` to the exact `owner/repo` and supply `CRASHLAB_GITHUB_TOKEN` through the server environment before starting it. Use a fine-grained token restricted to that repository with [read-only Contents permission](https://docs.github.com/en/rest/repos/contents#get-repository-content). Keep the token out of browser inputs, shell history and committed files. The server makes GET requests to api.github.com and only sends credentials for the configured name. Keep this loopback service on a trusted single-user machine. Other local processes can make requests to a loopback service.

The browser keeps repository metadata and the latest check in session storage for this tab. **Disconnect** clears them. It does not revoke any server credential. Unset the variables and restart the web server to remove private access. Temporary databases are removed after each check. No GitHub writes, webhooks, background runs or pull request comments are created.

## Read the release report

Run `npm ci` and `npm start` with Node.js 22.18+ and open the [sample report](http://127.0.0.1:4173/#inspector). The **Release report** opens with an order that reserved twice as much stock as requested. Select **Original code** or **Tirion’s proposed fix**, then pick a result in the grid. Each row changes when the order is interrupted and each column changes which version retries it. **How it works** explains the experiment.

Open **Developer evidence** for the order ledger, minimal reproduction, patch diff and raw JSON. **Replay 12 tests** reruns the original code with fresh SQLite databases. The recorded report stays separate from the [Live Console](http://127.0.0.1:4173/#live). No model or account is needed for the browser demo.

The included snapshot records a sample run. The original passed 8 of 12 cases. The proposed change passed all 12. A reducer shortened a ten-delivery trace to two deliveries. Each version kept one reservation when paired with itself. With the release changed, the same order reserved eight units instead of four even without a crash.

## Try it locally

Use macOS or Linux with Node.js 22.18+ and npm. Run from the repository root. Install [Tirion](https://www.tirioncode.com/reference/getting-started/install/) and configure a model for live runs. Set `CRASHLAB_TIRION` to the absolute path of the trusted Tirion executable if it is outside the supported installation directories. The CLI must work noninteractively. This can consume provider quota. Only use trusted local candidate modules. They execute as your user. Live diagnosis sends bounded sample module text and synthetic audit data to your configured model.

```sh
npm ci
npm test
node shift.mjs --dir .crashlab/my-review --rounds 1 --interval 0
```

For a diagnostic without model calls, prefix the shift command with `CRASHLAB_MODEL=offline` and use a new directory. Offline mode exercises the same worker and ledger. It skips model-generated proposals and uses deterministic role responses. The test suite covers a compatible key, duplicate effects, lost purchases, and case reuse.

For a trusted replacement implementation, pass `--candidate ./my-version.mjs`. Export a synchronous `reservationKey({ tenant, orderId, quantity })` that returns a string. Preserve the exact input files for a resumed run. Use a fresh directory for a changed candidate. The current adapter is specific to this order-reservation interface.

## What the agents do

1. Omega's Explorer uses Tirion to prioritize a boundary for the selected seed. Every round still covers all three boundaries and all four version pairs.
2. An Omega tool invokes the worker, records the process exits and audits both purchases. Each case has a fresh database. The three cases are termination before a write, termination after commit before acknowledgement, and an acknowledged message redelivered anyway.
3. The repair step asks Tirion for a proposal once per run. Only a narrowly recognized stable order-ID key can be materialized from a trusted template. No arbitrary generated code is executed. The proposed module is replayed in a separate directory against the same inputs. This repair assumes global order-ID uniqueness. Tenant-local IDs would require a different migration.
4. The Auditor receives measured counts and the proposal outcome. If a model call fails, the run logs a fallback. The ledger decides whether each experiment passed. No automated merge is implemented. A proposal still needs review and an external SonarQube check.

## Reproduce, interrupt and resume

```sh
node replay.mjs --seed 20261223 --round 0 --candidate ./candidate.mjs
```

The replay seed is the round's recorded seed. The round argument is zero-based. Each run uses fresh temporary storage. A reproduced defect is an experiment result, so check the returned failed IDs.

For a separate recovery test, run the one-round command with a fresh directory. Stop the coordinator while workers are executing and repeat that exact command. Omega persists each superstep using atomic rename. A partially completed tool step can re-enter, which is why Omega warns about its tool journal. A separate result file per case prevents finished experiments being run again. An interrupted case may start over with a clean ledger. A completed round is skipped. A crash during the one-time model proposal can leave it pending for manual review.

## Inspect the evidence

The default invocation runs one round and exits. Use `--dir` to resume the same input. Use `CRASHLAB_PUBLIC_LOG=1` for a filtered timestamped log under `runs/`. The first sample log records one completed round from an interrupted session. Independent runs have distinct identifiers and must never be combined.

For the optional Night Shift run, use a separate directory and leave the coordinator alone until round 73 finishes. The first and last rounds are scheduled six hours apart. Inputs vary across rounds. The run needs network access for Tirion and a machine that stays awake. The 23 December unattended run started from commit `415d050`, which uses the same experiment and repair logic.

```sh
CRASHLAB_PUBLIC_LOG=1 node shift.mjs --dir .crashlab/night --rounds 73 --interval 300
```

Each run stores evidence under `<dir>/runs/<run-id>/round-001/`. Inspect `evidence.json`, `repair.json`, `repair-verification/evidence.json`, and `done.json`. Keep session exports and local databases out of version control.

To isolate the smallest reproducer for a specific order, replace ROUND below with that round directory. The reducer removes individual deliveries and checks whether the error survives removing the crash.

```sh
node reduce.mjs < ROUND/afterCommit-baseline-candidate/result.json
```

## Watch the live console

With the shift already running, start the **web server** in a second terminal from the repository root. Point it at the same directory you passed to `--dir`.

```sh
CRASHLAB_LIVE_DIR="$PWD/.crashlab/night" npm start
```

Open [Live Console](http://127.0.0.1:4173/#live). The server reads completed JSONL lines once a second and sends updates over a local event stream. It checks the coordinator process using the shift lock. Without a configured directory it displays the newest timestamped log in `runs/` with unknown worker status and the default Night Shift schedule.

The countdown targets six hours from the recorded start. The bar counts completed rounds. Check the first and last event timestamps to verify the recorded duration. Agent badges reflect the latest round's milestones. The repair step can recheck a proposal from an earlier round.

Press `/` to search, choose **Failures** for failed cases, or open any event to inspect its JSON. **Follow** controls scrolling only. Click the time heading to switch between IST and UTC. **Export JSONL** saves all console events with a restricted set of fields. Raw prompts, model output, paths and private session data stay out of the stream. Opening and closing the console leaves the shift untouched.

## Build and review

Tirion authored the worker, experiments, agents, verification code and tests. Codex assisted with design, prompts, setup, integration checks, testing, interface design, implementation and documentation. The live provider for this build was ChatGPT through Tirion. Omega runs the orchestration and checkpoint logic. The design uses the [Omega crash-safe workflow recipe](https://github.com/future-agi/omega/tree/main/examples/cookbook/39-crash-safe-workflow) as an API reference.

[SonarQube Cloud](https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab) analyzes pushes to main. Review the quality gate before releasing any proposal. Experiment results apply only to the tested schedules and sample modules.
