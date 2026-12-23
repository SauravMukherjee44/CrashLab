# CrashLab research notebook

[Open Research & benchmarks locally](http://127.0.0.1:4173/#research) or inspect the [recorded JSON](../public/benchmarks.json). The page reads a static snapshot. Opening it never starts a benchmark, reads a private repository or calls a model.

## What survived an interrupted config save?

**Question.** Does an existing 16 KiB JSON file still contain its original bytes if the writer dies after opening its output and before writing the replacement?

We used Node 24.24.0 on macOS arm64 with [write-file-atomic 5.0.1](https://github.com/npm/write-file-atomic/blob/v5.0.1/lib/index.js). The direct writer opened the existing target with `w`. The package opened a temporary file and called its `tmpfileCreated` hook. Each child terminated itself with SIGKILL at that boundary. The parent verified the signal, inspected the target and extra files, and tried the same save once without interruption. Each strategy used a separate temporary directory.

| Strategy | Target bytes after stop | Matched original | Extra files after stop | Retry matched replacement |
| --- | ---: | --- | ---: | --- |
| Direct overwrite | 0 | No | 0 | Yes |
| Atomic replacement | 16,384 | Yes | 1 | Yes |

The direct open truncated the target. The other writer had not yet renamed its temporary file, leaving the original untouched. The recorded retry sizes follow from exact byte equality with the 16,384-byte replacement. The script also reports those sizes directly on reruns.

**Limits.** One trial per strategy, one interruption point, one host. This comparison cannot estimate failure probabilities, measure storage durability after a power loss or rank library performance.

## What happened when a dependency failed?

The four [reviewed Tirion cases](backoff_checks.py) ran once via pytest on the published [backoff 2.2.1](https://pypi.org/project/backoff/2.2.1/) package. Tirion generated the cases from [the source revision](https://github.com/litl/backoff/tree/d82b23c42d7a7e2402903e71e7a7f03014a00076). Execution used the release wheel. Mocked sleeps avoid network calls and timing dependencies.

| Condition | Observed assertions | Result |
| --- | --- | --- |
| First call raises, second succeeds | Two calls, same arguments, one wait and original result | Passed |
| Always fails, raise on give-up | Three calls, two waits and the final error propagated | Passed |
| Always fails, return on give-up | Three calls, two waits and a None result | Passed |
| Cancellation while waiting | One call, cancellation propagated, no second attempt | Passed |

The two give-up policies are separate parameter values of one test. These are behavior checks. Mocked waits cannot establish service latency. Both package experiments ran locally outside CrashLab's standard-library-only Docker runners.

## Reproduce the package runs

Use a disposable checkout on macOS or Linux with Node 24 and Python 3.12. Run from the repository root. The following commands install isolated benchmark dependencies and write results under the ignored `.crashlab` directory. The Node harness intentionally stops only its own two short-lived children. No GitHub token, model access or Night Shift worker is required.

```sh
mkdir -p .crashlab
out="$(mktemp -d ./.crashlab/bench-XXXXXX)"
out="$(cd "$out" && pwd)"
npm install --prefix "$out" --ignore-scripts --no-audit --no-fund write-file-atomic@5.0.1
NODE_PATH="$out/node_modules" node benchmarks/file-save.mjs > "$out/save.json"
python3 -m venv "$out/venv"
"$out/venv/bin/python" -m pip install backoff==2.2.1 pytest==9.0.2 pytest-asyncio==1.3.0
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 PYTHONDONTWRITEBYTECODE=1 "$out/venv/bin/python" -m pytest \
  -p no:cacheprovider -p pytest_asyncio.plugin -q benchmarks/backoff_checks.py --junitxml="$out/pytest.xml"
"$out/venv/bin/python" benchmarks/record.py "$out/save.json" "$out/pytest.xml" > "$out/measurements.json"
```

Use only the local pytest XML produced above. Compare `measurements.json` with the `save` and `retry` fields of the snapshot. Keep machine-specific XML and absolute paths local.

## Controlled CrashLab studies

- **SQLite retry matrix.** The [recorded evidence](../public/evidence.json) covers three delivery timings and four version pairs. All six same-version cases passed. Four of the six version switches failed. Keeping the retry identifier stable raised the score from 8/12 to 12/12. The reducer cut a ten-delivery reproduction to two in 19 replays. Repeated Night Shift rounds are excluded from these counts.
- **Event reader repair.** We removed the newline guard in a disposable copy of [live.mjs](https://github.com/SauravMukherjee44/CrashLab/blob/8d4d36f157a05e2ec77e7692ca2e85d572e2e0cc/live.mjs#L58). The [two generated checks](../runners/repair-demo.json) scored 1/2 before a live Tirion repair and 2/2 afterwards. The snapshot records the patch and matching test hashes. The original file already handled this case. A new model request may produce a different patch.

## Related research

[Mohan et al., OSDI 2018](https://www.usenix.org/conference/osdi18/presentation/mohan) systematically explored short filesystem workloads. Our smaller test fixes one application-level process interruption. [The AWS Builders’ Library](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) explains how a caller-provided identifier can make retries safe. The SQLite experiment varies whether that identity stays stable across worker versions. All displayed measurements come from our own local runs.
