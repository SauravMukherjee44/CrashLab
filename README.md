# CrashLab

[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=SauravMukherjee44_CrashLab&metric=alert_status)](https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab)

**Turn a GitHub revision into recovery tests and run them in a disposable container.**

CrashLab reads a pinned commit, maps the code with Tirion and generates a focused set of local interruption tests. A scenario links to the relevant line on GitHub. After a run, compare the proposed recovery behavior with the observed test result, assertion diff and trace.

## Get started

1. Use Node.js 22.18+ and npm on macOS or Linux. Install [Tirion](https://www.tirioncode.com/reference/getting-started/install/) with a model configured for headless ask mode. Set `CRASHLAB_TIRION` to the absolute executable path if needed.
2. Run `npm ci`. For test execution, start a local Docker engine with a Unix socket and run `npm run sandbox:setup` once to pull the pinned Node and Python images. Analysis and export work without Docker.
3. Run `npm start`. Open [CrashLab](http://127.0.0.1:4173/), paste a GitHub URL or `owner/repo` into the home page and click **Connect**. Choose a revision in the workspace. Public repositories need no GitHub login.
4. Choose **Whole repository** for a broad review or **Selected files** to focus on one workflow. **Generate crash tests** sends filtered code to your configured model. Inspect the file counts, batch summaries, scenarios, imports and assertions.
5. Choose **Run in sandbox** to execute a supported suite. Open **Runner output** for diagnostics. Download the test file or export the report JSON. Reruns create a fresh container each time. If a session expires or the server restarts, generate a new suite.

For a concrete example, try CrashLab itself. Its event reader should ignore a partial final log line until the newline arrives and preserve later valid events after a damaged line. Select `live.mjs` and `live.test.mjs` to focus on this behavior.

## Explore before connecting

Home automatically cycles through duplicate delivery, API timeout, worker crash and interrupted log write simulations. Each highlights the affected service and compares the original behavior with a modeled recovery. Select any scenario, step through with the arrows or pause playback. Reduced-motion preferences start the simulation paused. These examples run in the browser using sample data without GitHub, model or Docker requests.

The [sample report](http://127.0.0.1:4173/#inspector) shows recorded inventory experiments. **Play all 12** walks the selected version through every timing and version pair. **Run 12 tests** runs the original worker again on the local server. The [Live Console](http://127.0.0.1:4173/#live) follows a separate Night Shift run.

## Research & benchmarks

Open the [interactive measurements](http://127.0.0.1:4173/#research) to compare file contents after an interrupted update and its retry, inspect Python retry outcomes, and review two controlled CrashLab studies. The [research notebook](benchmarks/README.md) includes versions, methods, limitations, linked research and reproduction commands. [Download the recorded JSON](public/benchmarks.json). Each figure is a local observation. The animated home page and repeated Night Shift rounds do not contribute to benchmark counts.

## Repair a failing assertion

Start with a complete sandbox run that has at least one assertion failure. Choose **Fix & retest** to send Tirion filtered source around the cited failures, a test excerpt, recovery expectations and bounded assertion details. This is a separate model request. Private code requires an extra confirmation. Sensitive data filters are heuristic. Use only repositories whose code and diagnostics you may share.

CrashLab accepts one localized replacement in one implementation file cited by a failed check. The edit must refer to consecutive, visible lines in the supplied context. It cannot directly edit the generated tests, manifests, unrelated paths or runner configuration. Tirion may decline a repair if the expectation looks wrong. A skipped check, missing dependency or incomplete run needs investigation first.

The server reuses the original in-memory snapshot, changes just the proposed file in a copy and runs the same test bytes with the same runner in a fresh container. The report shows per-check outcomes, file diff, both logs and test SHA-256 values. If a check still fails, inspect the trace or retry from the original failure. Passing checks only demonstrate the tested behaviors. Review the change for unintended effects and run normal CI.

To try it, connect `SauravMukherjee44/CrashLab` and click **Try repair demo**. CrashLab removes the newline guard from an isolated copy of the event reader at commit `8d4d36f` and runs a previously generated two-test suite. Click **Fix & retest** to request a live patch. The comparison and draft preview are real. This simulated regression is excluded from publishing.

## Open a draft pull request

A real repair becomes eligible when all original checks pass. **Review GitHub pull request** shows the repository, source and target branches, proposed title, body and verification evidence.

- Without write access, download the unified patch. The review panel shows how to apply it in a clean checkout, inspect the change, push a new branch and open GitHub's comparison page.
- For in-app publishing, set `CRASHLAB_PR_REPO` to one exact `owner/repo` and provide `CRASHLAB_PR_TOKEN` through the server environment before starting CrashLab. Use a fine-grained token restricted to that repository with Contents and Pull requests read/write access. Keep the optional read-only GitHub credential separate. Neither write credential nor repository tokens are passed to Tirion, Docker or the browser.
- Analyze the current tip of the default branch. Review the diff and proposed PR text, tick the review box, then click **Create draft PR**. A new branch and PR can trigger repository workflows. Only the tested implementation file is committed. The PR body includes the repair explanation, commit, test outcomes and test hash. Check it for private information before publishing.
- The server validates the ticket, latest verification, repository scope, tested commit and original GitHub blob. It builds a commit on the tested parent, creates a new branch and requests a [draft PR](https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request). It never pushes to the default branch, merges or force-pushes. If the branch advances, refresh and retest. If GitHub creates the branch but rejects the PR, inspect that branch and any existing PR before retrying.

## What gets analyzed

- Repository mode downloads a GitHub archive for the selected SHA, reads regular files in memory and skips links, unsupported formats, binary files, common sensitive paths, vendor directories and build artifacts. Recognized formats include JavaScript, TypeScript, Python, Go, Java, Rust, Ruby, PHP, Swift and C#. Each eligible file can be up to 512 KiB. Archive limits are 16 MiB compressed, 64 MiB expanded, 50,000 entries and 8 MiB eligible text.
- Every eligible nonblank line up to 420 characters passes through a sensitive-pattern filter. Filtered lines retain their original numbers. One batch goes directly to test generation. For larger revisions Tirion maps each batch, then synthesizes a suite using the summaries, cited source windows and manifest context. The budget is eight batches of about 125,000 serialized characters each plus synthesis. Oversized reviews stop with a scope error. A review does not imply branch coverage or exhaustive understanding.
- Selected mode reads up to 25 specific paths through GitHub's contents API. Each excerpt includes up to 180 lines and 6,500 implementation characters or 2,800 supporting characters. Large trees may require manual path entry.
- The local CLI runs in a temporary directory with tools and subagents disabled. No GitHub credentials are forwarded to Tirion. Model calls may consume quota. The provider may retain request data. Filtering can miss secrets. Only share authorized code. Private repositories require extra confirmation. Connecting alone sends no code to Tirion.

## Sandbox and evidence

- The server holds up to eight runnable suites and their in-memory snapshots for up to 30 minutes. The execution request must match a server-issued ticket, repository and revision. The client cannot choose a command or supply replacement code. The runner downloads the same revision and sends eligible original files and the generated suite via standard input. In selected mode this still includes eligible files outside the model selection so imports can resolve.
- The [Docker runner](https://docs.docker.com/reference/cli/docker/container/run/) uses a pinned local image, non-root user, no network, no host mounts, a read-only root, a 32 MiB temporary workspace, dropped capabilities and no new privileges. It limits execution to 20 seconds, 256 MiB memory, one CPU, 48 processes and 128 KiB per output stream. There is no host execution fallback.
- Node 24 runs `node:test`. Python 3.13 runs `unittest`. Both use built-in libraries without dependency installation. Missing packages, unsupported build steps, timeouts and skipped checks may leave a run incomplete. Other frameworks are available for download and manual review. Verify the generated assumptions before treating any assertion failure as an application bug.
- Containers share the engine's kernel. Use a dedicated, patched local engine and review code before executing. Repository code can affect its own output. Treat results as diagnostics. Inspect logs for sensitive values before sharing. Disconnect clears this tab's saved project and report. No new Night Shift is scheduled.

Run `npm test` for offline checks and `CRASHLAB_DOCKER_TESTS=1 npm test` to include both container runners.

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

Open **Developer evidence** for the order ledger, minimal reproduction, patch diff and raw JSON. **Run 12 tests** reruns the original code with fresh SQLite databases. The recorded report stays separate from the [Live Console](http://127.0.0.1:4173/#live). No model or account is needed for the browser demo.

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
