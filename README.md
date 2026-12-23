<p align="center">
  <img src="docs/assets/crashlab-banner.png" alt="CrashLab — crash testing for GitHub repositories. Generate, reproduce, repair and verify." width="100%">
</p>

<h1 align="center">CrashLab</h1>

<p align="center"><strong>Find out what breaks when your code is interrupted, and verify the recovery before you ship.</strong></p>

<p align="center">
  <a href="https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab"><img src="https://sonarcloud.io/api/project_badges/measure?project=SauravMukherjee44_CrashLab&amp;metric=alert_status" alt="SonarQube quality gate"></a>
  <img src="https://img.shields.io/badge/Node.js-22.18%2B-43853d?logo=nodedotjs&amp;logoColor=white" alt="Node.js 22.18+">
  <img src="https://img.shields.io/badge/Sandbox-Docker-2496ED?logo=docker&amp;logoColor=white" alt="Docker sandbox">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-ff793e" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#test-your-own-repository">Test your repo</a> ·
  <a href="#how-we-use-the-hackathon-sponsors">Sponsor integrations</a> ·
  <a href="#research-and-benchmarks">Benchmarks</a> ·
  <a href="#night-shift-agents">Night Shift</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

<p align="center">
  <img src="docs/assets/crashlab-landing.jpg" alt="CrashLab landing page showing GitHub repository connection, developer navigation, and a duplicate-delivery crash simulation with before-and-after results." width="100%">
  <br>
  <em>CrashLab's landing page and interactive recovery simulation.</em>
</p>

## Why CrashLab?

A unit test can pass on both sides of a release while the operation still breaks during a deployment. Imagine an order worker that commits a stock reservation, crashes before acknowledging the message, and gets redeployed. The new worker retries the same order with a different reservation key. Suddenly, one purchase reserves stock twice.

CrashLab helps developers examine these failure paths before production. It reads a pinned GitHub revision, uses Tirion to identify relevant interruption and recovery scenarios, generates executable tests, and runs supported suites in a disposable Docker sandbox. When a test fails, a developer can request a repair, review a before-and-after comparison, and open a draft pull request for a verified change.

Built for the [WeMakeDevs Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift) with Tirion by Sonar and Future AGI's Omega.

## How we use the hackathon sponsors

CrashLab connects three sponsor technologies across implementation, autonomous execution and code quality.

| Technology | Sponsor | Role in CrashLab | Where to see it |
| --- | --- | --- | --- |
| **[Tirion](https://www.tirioncode.com/)** | Sonar | Coding agent and AI engine. It helped implement CrashLab, analyzes source to generate crash scenarios and tests, proposes targeted repairs, and supplies the Explorer and Auditor's reasoning. | [Test generation](tirion-analysis.mjs), [repair](fix.mjs), [Night Shift](shift.mjs) |
| **[Omega](https://github.com/future-agi/omega)** | Future AGI | Agent orchestration runtime. It executes the Explorer, worker tools and Auditor graph and exposes checkpoints. CrashLab schedules the rounds, saves the Omega checkpoints and uses them to resume interrupted work. | [Workflow and checkpoints](shift.mjs), [Live Console](http://127.0.0.1:4173/#live) |
| **[SonarQube Cloud](https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab)** | Sonar | Static analysis and quality gate for CrashLab's GitHub main branch. Its results help reviewers evaluate reliability, security and maintainability before releasing changes. Proposed patches also need the project's normal CI and developer review. | [Public quality dashboard](https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab), live badge at the top of this README |

Tirion generates and proposes code, Omega drives and recovers the autonomous workflow, and SonarQube Cloud provides the code quality review signal. Docker executes generated tests, while SQLite supplies measured recovery evidence. WeMakeDevs organizes the hackathon.

## Features

| Feature | What a developer gets |
| --- | --- |
| **GitHub repository analysis** | Connect a public repository by URL, select a commit and inspect eligible source files across the repo or a focused selection. |
| **Tirion-generated crash tests** | Recovery scenarios grounded in source line references, with test code, expected behavior and explicit assumptions. |
| **Docker sandbox** | Run supported JavaScript/TypeScript and Python suites in fresh, offline containers. Inspect failing assertions, runner output and trace details. |
| **Fix and retest** | Request a focused implementation patch, replay the identical test file and compare the results and test hashes. |
| **GitHub draft PR** | Review and optionally publish the verified implementation change to a new branch. Download the patch for a manual workflow. |
| **Release and rollback replay** | Compare before-write, after-commit and duplicate-delivery scenarios across old and new workers with a SQLite ledger. |
| **Interactive simulations** | Explore duplicate deliveries, dependency timeouts, worker crashes and interrupted event logs from the Home page. |
| **Research and benchmarks** | Explore reproducible local experiments on open-source packages plus CrashLab's controlled recovery studies. |
| **Night Shift Live Console** | Follow Omega agent activity, rounds, timestamps, progress, fallback events and checkpoint recovery. Export filtered JSONL logs. |

## Quick start

### 1. Install the app

Requirements for the sample UI and deterministic checks are **macOS or Linux**, Git, npm and [Node.js 22.18 or later](https://nodejs.org/en/download). A recent version of Node 24 is recommended. Use [Tirion](https://www.tirioncode.com/reference/getting-started/install/) for AI generation and a [local Docker engine](https://docs.docker.com/get-started/get-docker/) for sandbox execution.

```bash
git clone https://github.com/SauravMukherjee44/CrashLab.git
cd CrashLab
node --version
npm ci
npm start
```

Open **[http://127.0.0.1:4173/](http://127.0.0.1:4173/)** and leave the server terminal running. CrashLab runs locally. The sample UI requires no GitHub login, model account or Docker engine.

### 2. Explore the product

| Page | Try this |
| --- | --- |
| [Home](http://127.0.0.1:4173/#home) | Watch the four failure simulations. Pause, switch scenarios or move through the timeline. |
| [Sample report](http://127.0.0.1:4173/#inspector) | Compare the original worker with Tirion's proposed fix. **Play all 12** animates the full matrix. **Run 12 tests** executes the original matrix locally. |
| [Research & benchmarks](http://127.0.0.1:4173/#research) | Inspect measured outcomes, switch between crash and retry results, and download the measurement data. |
| [Live Console](http://127.0.0.1:4173/#live) | Explore recorded events. Point the server at a running Night Shift directory to follow live activity. |
| [Connect repo](http://127.0.0.1:4173/#repo) | Analyze your own GitHub repository, generate tests and review recovery evidence. |

### 3. Enable AI test generation

Install Tirion using its [official installation guide](https://www.tirioncode.com/reference/getting-started/install/). Run its first-time setup and select a supported provider/model using the [Tirion quickstart](https://www.tirioncode.com/reference/getting-started/quickstart/). Verify that the CLI can return a response in headless mode.

```bash
tirion --version
tirion --in-process --mode ask --no-subagents --prompt "Reply with ready."
```

If the CLI is outside the supported install paths (`~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`), set its absolute executable path before starting the server.

```bash
export CRASHLAB_TIRION="$(command -v tirion)"
```

Use a trusted executable with no group/other write permission. Live model calls require a configured provider and may consume quota. Restart the web server after setting environment variables.

### 4. Enable isolated test execution

Open Docker Desktop or start a local Docker Engine. Use a context with a Unix socket. From the CrashLab repository root, run:

```bash
docker info
npm run sandbox:setup
```

This pulls pinned Node 24 and Python 3.13 runner images. Return to the UI at port 4173. Generated suites using `node:test` or Python `unittest` can now run in the sandbox.

## Test your own repository

1. Click **Connect repo** and paste a public GitHub URL, or enter `owner/repo`. A public repository works without a GitHub token.
2. Choose a branch, recent commit or full commit SHA. CrashLab pins that revision so test generation, execution and repair refer to the same code.
3. Choose **Whole repository** to map all eligible source files, or **Selected files** to focus on a particular workflow. Review the eligible files and their scope.
4. Click **Generate crash tests**. Tirion maps the code, identifies failure boundaries and produces tests tied to source references. Review the proposed assertions and imports.
5. Click **Run in sandbox**. A fresh container executes the supported suite. Inspect the per-test results, duration, runner output and error details.
6. Download the generated test file or **Export report JSON**. To investigate a failing complete run, proceed to repair and retest.

**Try a concrete example.** Connect `SauravMukherjee44/CrashLab`, select `live.mjs` and `live.test.mjs`, and generate checks for partial event writes. The log reader should wait for a complete final line and preserve later valid events after a damaged line.

### What kinds of failures can it explore?

CrashLab can identify recovery risks around interrupted writes, repeated messages, transient exceptions, retry limits, cancellation, checkpoints and version changes. Tirion chooses scenarios based on the available code. Check the test assumptions before treating a failure as a confirmed defect.

### Languages and repository scope

Source analysis recognizes JavaScript, TypeScript, Python, Go, Java, Rust, Ruby, PHP, Swift and C#. The built-in execution runners currently support standard-library Node `node:test` and Python `unittest`. For other languages and frameworks, download the generated tests for manual integration.

Whole-repository mode downloads the pinned archive, filters out links, unsupported/binary files, common sensitive paths, vendor folders and build output, then maps eligible lines in bounded batches. Selected mode supports up to 25 paths. Oversized repositories need a smaller scope.

<details>
<summary>Analysis limits and source handling</summary>

- Each eligible file is at most 512 KiB. Archives are bounded to 16 MiB compressed, 64 MiB expanded, 50,000 entries and 8 MiB eligible text.
- Eligible nonblank lines up to 420 characters pass through a sensitive-pattern filter while retaining original line numbers. Larger revisions use up to eight batches of roughly 125,000 serialized characters plus synthesis. A scope error is returned when the budget is exceeded.
- Selected excerpts include up to 180 lines and 6,500 implementation characters or 2,800 supporting characters.
- Tirion runs in a temporary directory with tools and subagents disabled for generation. The provider can retain request data, and filters can miss secrets. Connect and analyze only code you are permitted to share. Private source requires explicit confirmation.
- Repository analysis is bounded and does not establish exhaustive path or branch coverage.

</details>

## Fix, retest and open a PR

### Repair a failing test

1. Start from a complete sandbox run with at least one failed assertion.
2. Choose **Fix & retest**. CrashLab sends Tirion filtered source around the failure, test excerpts, recovery expectations and bounded assertion details.
3. Review the proposed localized edit and compare original and repaired outcomes. CrashLab repeats the original test bytes against a patched copy of the same snapshot, in a fresh container.
4. Inspect the unified diff, runner logs and test file SHA-256 values. If failures remain, examine the trace or request another attempt.

A repair is limited to one localized replacement in an implementation file cited by a failed check. It cannot directly edit the generated tests, manifests, unrelated paths or runner configuration. Tirion may decline a repair when the test expectation appears incorrect. Missing dependencies, skipped checks and incomplete runs require investigation.

**Built-in repair demo.** Connect CrashLab and choose **Try repair demo**. It introduces a partial-log regression in an isolated copy of commit `8d4d36f`, runs a two-check suite, then lets Tirion propose and verify a live repair. The demonstration cannot publish its simulated regression to GitHub.

### Publish a reviewed change

Once all original checks pass, expand **Review GitHub pull request**.

- **Download patch** to apply the verified change in your own clean checkout and open a branch/PR manually.
- **Create draft PR** from the workspace after enabling the repository-scoped write credential. Review the diff, base/head branches, title, body and verification evidence, then confirm the review checkbox.

For the in-app option, use a [fine-grained GitHub token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) restricted to a single repository, with Contents and Pull requests read/write access. Configure `CRASHLAB_PR_REPO` and `CRASHLAB_PR_TOKEN` before starting CrashLab. Use the current tip of the default branch.

The server validates the verification ticket, scope, tested commit and original GitHub blob. It creates a commit containing only the tested implementation file, on a new branch, and opens a draft PR. It never force-pushes or merges. If the base branch advances, refresh and retest. A partially published branch may require manual review before retrying. Run your normal CI and check SonarQube before merging.

## Configuration and private repositories

The app uses environment variables. The default public-repository sample setup needs none of them.

| Variable | Purpose |
| --- | --- |
| `CRASHLAB_TIRION` | Absolute executable path when Tirion is installed outside the default locations |
| `CRASHLAB_GITHUB_REPO` | Exact `owner/repo` authorized for private read access |
| `CRASHLAB_GITHUB_TOKEN` | Fine-grained, read-only Contents token for that repository |
| `CRASHLAB_PR_REPO` | Exact `owner/repo` authorized for draft PR publishing |
| `CRASHLAB_PR_TOKEN` | Separate Contents and Pull requests read/write token for that repository |
| `CRASHLAB_LIVE_DIR` | Absolute path to a Night Shift run directory for the Live Console |
| `CRASHLAB_MODEL=offline` | Deterministic role responses for the CLI replay workflow |
| `CRASHLAB_PUBLIC_LOG=1` | Write a filtered timestamped CLI log to `runs/` |
| `CRASHLAB_DOCKER_TESTS=1` | Include Docker integration tests when running `npm test` |

For example, in Bash, enter the token through a hidden input prompt and export it for the server session.

```bash
export CRASHLAB_GITHUB_REPO="your-org/private-repo"
read -r -s -p "GitHub read-only token: " CRASHLAB_GITHUB_TOKEN
echo
export CRASHLAB_GITHUB_TOKEN
npm start
```

For publishing, use the corresponding PR variables and a separate token. Credentials stay in the local server environment and are scoped to the configured repository. Do not paste tokens into the browser, commit them to Git or reuse your write token for model requests. Disconnect clears the tab's saved metadata and report. Unset server credentials and restart the web server to remove private access.

## Research and benchmarks

Numbers below are measured observations from recorded local runs. The two package experiments use published open-source releases. The controlled studies use the CrashLab sample workload and a deliberately introduced regression.

| Experiment | Result | Evidence |
| --- | --- | --- |
| Interrupted configuration save | Direct write retained **0 B**, atomic replacement retained **16,384 B** | `write-file-atomic@5.0.1`, one SIGKILL at the open-file boundary per strategy |
| Python retry and cancellation | **4/4** checks passed | `backoff@2.2.1`, controlled failures and mocked waits |
| SQLite cross-version retry | **8/12 → 12/12** checks passed with the proposed stable key | Recorded 12-case release matrix |
| Recovery trace reduction | **10 → 2** deliveries in 19 replays | Minimal reproduction in the SQLite study |
| Tirion-assisted event reader repair | **1/2 → 2/2** checks passed | Same generated test hash, fresh Docker containers |

These small experiments measure behavior under selected conditions. See the [research notebook](benchmarks/README.md) for methods, versions, related research, reproduction commands and limitations. The [recorded measurements](public/benchmarks.json) and [sample ledger](public/evidence.json) are available as JSON. Repeated Night Shift rounds and the animated scenarios are excluded from benchmark counts.

## How CrashLab works

<p align="center">
  <img src="docs/assets/crashlab-architecture.png" alt="CrashLab architecture. A pinned GitHub revision goes to Tirion for test generation, then to Docker for execution. Passing checks can be reviewed and exported. Failed assertions lead to a Tirion patch and a fresh Docker replay of identical tests. A successful replay can be reviewed by the developer before opening a draft pull request. Omega orchestrates a separate checkpointed Night Shift workflow. SonarQube Cloud analyzes the GitHub main branch." width="100%">
</p>

The local Node server manages GitHub access, snapshots, Tirion calls, runner tickets and PR review. The web UI presents the scenarios, evidence and live event stream. The autonomous Night Shift workflow is a separate CLI that uses Omega's durable checkpoints and deterministic SQLite measurements.

<details>
<summary>Sandbox design and limitations</summary>

- The server retains up to eight runnable suites and associated snapshots for 30 minutes. An execution request needs a server-issued ticket matching the repository and revision. It cannot choose an arbitrary command or upload arbitrary replacement code.
- Images are pinned. Docker runs with a non-root user, no network, no host mounts, read-only root, dropped capabilities, no new privileges and a 32 MiB temporary workspace. Each run is limited to 20 seconds, 256 MiB of RAM, one CPU, 48 processes and 128 KiB per output stream. There is no host execution fallback.
- Eligible original files, including relevant files outside a selected model scope, are provided via standard input so imports can resolve.
- The runners use standard libraries without dependency installation. Dependency-heavy suites or unsupported frameworks must be integrated manually. Timeouts and skipped checks can mark a run incomplete.
- Containers share the engine's kernel. Use a dedicated and updated local engine and review code before executing. Repository code can affect its own output, so treat results as diagnostics and review logs before sharing.
- The HTTP service is intentionally bound to loopback. Use a trusted single-user machine. Other processes on that machine can access the local service.
</details>

## Night Shift agents

CrashLab's autonomous job repeatedly exercises a developer's release and rollback recovery checks. Omega coordinates two roles and persists workflow checkpoints between steps.

| Role | Responsibility |
| --- | --- |
| **Explorer** | Uses Tirion to prioritize a failure boundary for the round's seed. |
| **Verification tools** | Run all 12 cases in fresh SQLite databases, terminate child workers at real failure points, and audit both legitimate purchases. |
| **Repair step** | Requests a Tirion proposal once per campaign, applies a narrowly recognized stable order-ID replacement from a trusted template, and verifies the proposed behavior separately. |
| **Auditor** | Uses Tirion to interpret measured outcomes, regressions and release risks. The recorded ledger determines the result. |

Three delivery timings (before write, after commit before acknowledgement and acknowledged duplicate delivery) are combined with four worker directions (old → old, old → new, new → old and new → new). Model failures are logged as fallbacks. No automatic merge occurs.

### Run one round first

From the repository root, with Tirion configured:

```bash
node shift.mjs --dir .crashlab/my-review --rounds 1 --interval 0
```

To verify the deterministic worker without a model account, use a fresh run directory.

```bash
CRASHLAB_MODEL=offline node shift.mjs --dir .crashlab/offline-review --rounds 1 --interval 0
```

Offline mode exercises the same worker and ledger with deterministic role responses and skips model-generated proposals. The default CLI invocation runs one immediate round.

### Reproduce an interruption safely

For a separate recovery demonstration, launch a fresh short run and interrupt its coordinator while it is active. Repeat the identical command, including the directory, seed, candidate and schedule.

```bash
node shift.mjs --dir .crashlab/recovery-demo --rounds 1 --interval 0
# Interrupt this demo run (Ctrl+C), then repeat the command.
node shift.mjs --dir .crashlab/recovery-demo --rounds 1 --interval 0
```

Omega saves its progress with atomic file replacement. A partially completed tool step may re-enter, and a finished case uses its persisted result file. An unfinished case can start fresh, completed rounds are skipped, and interruption during the one-time repair request may leave a pending proposal for review. Keep the exact original input modules for a resumed run.

### Run for six hours

With a configured live model, select a new directory. Keep the machine awake and provide connectivity for provider requests.

```bash
CRASHLAB_PUBLIC_LOG=1 node shift.mjs --dir .crashlab/night --rounds 73 --interval 300
```

This schedules 73 rounds at five-minute intervals, with rounds 1 and 73 starting six hours apart. It uses a different seed each round and logs model responses or fallbacks. Allow the final round to finish before verifying the log's actual start/end timestamps. Never combine independent runs.

In a second terminal, start the web server with the same directory.

```bash
CRASHLAB_LIVE_DIR="$PWD/.crashlab/night" npm start
```

Open the [Live Console](http://127.0.0.1:4173/#live) to see recorded rounds, the six-hour countdown, progress, failures and role activity. Press `/` to search, toggle **Failures**, select a row to inspect JSON, or click the time heading to switch IST/UTC. **Export JSONL** writes the filtered event records. Opening the console has no effect on the worker.

### Inspect and publish genuine run evidence

- `runs/<run-id>.jsonl` contains filtered UTC timestamped events when public logging is enabled. The [runs directory](runs/) includes an earlier completed sample round. The full 23 December 2026 unattended run began from commit [415d050](https://github.com/SauravMukherjee44/CrashLab/commit/415d050) and is independently recorded. The six-hour log can be published after the final round and actual duration have been verified.
- `.crashlab/night/shift.json` stores the run configuration and start time. The run directory holds `checkpoint.json`, `done.json`, `evidence.json`, `repair.json` and `repair-verification/evidence.json` for review under `runs/<run-id>/round-001/` and subsequent rounds.
- Only explicitly reviewed, filtered logs should enter source control. Keep raw model output, prompts, credentials, model session exports and local databases private.

For the deterministic replay and reducer, use the seed/round from an existing run. The CLI round index is zero-based.

```bash
node replay.mjs --seed 20261223 --round 0 --candidate ./candidate.mjs
```

To generate a standalone HTML report from a completed round with recorded repair verification, or reduce a failing trace, replace `ROUND_DIR` with the actual round directory.

```bash
node report.mjs ROUND_DIR .crashlab/morning-report.html
node reduce.mjs < ROUND_DIR/afterCommit-baseline-candidate/result.json
```

## Reservation replay for deploy and rollback checks

The optional **Reservation replay** adapter tests whether both versions recognize the same order on retry. It runs a synthetic inventory workload in SQLite using keys provided by your selected GitHub files. It does not import remote modules or call live commerce services.

1. Connect a repo and select **Reservation replay**.
2. Choose the previous and candidate revisions, then enter the repository-relative key files with **Read files**.
3. Click **Run 12 tests** to see the effect of every timing and version pair. Compare the ledger and export the pinned SHA values and measured cases.

Try CrashLab's `baseline.mjs` and `candidate.mjs` for four failures. Compare the baseline with itself for a passing control.

<details>
<summary>Describe the reservation key for your own implementation</summary>

Commit a `crashlab.json` describing both versions:

```json
{
  "baseline": "{orderId}",
  "candidate": "{tenant}:{orderId}"
}
```

Or use `{"reservationKey":"{orderId}"}` at each revision. Supported placeholders are `{tenant}`, `{orderId}` and `{quantity}`, plus letters, digits and `_ : / . -` without spaces. The maximum format length is 120 characters.

The reader also supports a simple standalone named destructured arrow function in JS/MJS/TS returning a string field or template literal (see [baseline.mjs](baseline.mjs) and [candidate.mjs](candidate.mjs)). It allows files up to 16 KB with no imports, helper calls or extra statements. Use **Enter keys** for other code. Manual mode verifies commit identities and labels the input as manual.

For the trusted local CLI adapter, pass `--candidate ./my-version.mjs` exporting a synchronous `reservationKey({ tenant, orderId, quantity })` that returns a string. Local candidate modules execute as the user. The sample assumes globally unique order IDs, and tenant-local IDs would require a different migration.
</details>

## Developer reference

| Command | Purpose |
| --- | --- |
| `npm ci` | Install the locked project dependencies |
| `npm start` | Start the local app at port 4173 |
| `npm test` | Run offline unit and integration checks |
| `npm run sandbox:setup` | Pull the pinned Docker runner images |
| `CRASHLAB_DOCKER_TESTS=1 npm test` | Include both container runners |
| `node shift.mjs --dir .crashlab/short --rounds 1 --interval 0` | Run the autonomous workflow once |
| `node replay.mjs --seed 20261223 --round 0 --candidate ./candidate.mjs` | Reproduce the sample failure |
| `node report.mjs ROUND_DIR OUTPUT.html` | Render a standalone morning report |

### Project structure

```text
CrashLab/
├── public/                # Browser UI, sample evidence and benchmark data
├── benchmarks/            # Reproduction scripts and research notebook
├── runners/               # Node and Python sandbox runners
├── runs/                  # Reviewed, timestamped public run evidence
├── serve.mjs              # Loopback HTTP server
├── github.mjs             # Repository metadata and scoped access
├── discovery.mjs          # Source discovery
├── tirion-analysis.mjs    # Test planning and generation
├── snapshot.mjs           # Bounded repository archives
├── sandbox.mjs            # Container execution and test results
├── fix.mjs                # Focused repair and identical test replay
├── review.mjs             # PR review evidence
├── publish.mjs            # Verified GitHub draft PR creation
├── shift.mjs              # Omega agent workflow and checkpoints
├── experiments.mjs        # Failure timing and version matrix
├── worker.mjs             # SQLite reservation worker
├── reduce.mjs             # Minimal reproduction
└── report.mjs             # Standalone morning report
```

## Troubleshooting

| Problem | What to do |
| --- | --- |
| UI does not open | Check Node version and the server terminal. Confirm port 4173 is free before starting a new server. |
| Tirion is unavailable | Complete its provider setup and verify a headless response. Set `CRASHLAB_TIRION` to its absolute trusted executable and restart the web server. |
| GitHub request fails | Check repository spelling, visibility, network and API rate limits. Private repositories require the exact repository scope and a read-only token. |
| Whole repository exceeds limits | Switch to **Selected files** and choose the affected implementation and supporting files. |
| Sandbox is unavailable | Start a local Docker engine with a Unix socket, check `docker info`, and run `npm run sandbox:setup`. |
| Tests need external dependencies | Download the generated suite and integrate it into your own project environment. |
| Suite expired or server restarted | Generate a fresh suite at the same commit. Runnable suites expire after 30 minutes. |
| Draft PR unavailable | Verify all original checks pass, the scoped token has write permissions and the tested SHA still matches the latest default branch. |
| Live Console shows a previous run | Set `CRASHLAB_LIVE_DIR` to the desired directory when starting the web server. |

## Built with and credits

- **[Tirion by Sonar](https://www.tirioncode.com/)** authored the worker, experiments, agents, verification code and tests and powers generated recovery scenarios and live repair proposals.
- **[Omega by Future AGI](https://github.com/future-agi/omega)** coordinates the Explorer and Auditor roles, tool steps and durable checkpoint recovery. We used its [crash-safe workflow recipe](https://github.com/future-agi/omega/tree/main/examples/cookbook/39-crash-safe-workflow) as an API reference.
- **[SonarQube Cloud](https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab)** checks the main branch. Review its quality gate before releasing proposed changes.
- **Node.js, SQLite, Docker and GitHub REST API** provide the local experiment engine, isolated runners and repository integration.
- **OpenAI ChatGPT and Codex** were also used during the hackathon. ChatGPT was the live provider through Tirion. Codex assisted with product design, prompts, setup, interface and implementation, integration checks, documentation and testing.

CrashLab is licensed under [MIT](LICENSE).
