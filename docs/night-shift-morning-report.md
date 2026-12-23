# CrashLab · Night Shift morning report

**Interim handover — run in progress**

The Night Shift has completed **69 of 73 rounds**. The baseline exposed 276 failed recovery checks across 828 measured experiments. The proposed stable reservation key fully verified in 68 of 69 completed repair rechecks.

## Overnight activity

| Measurement | Observed result |
| --- | --- |
| First recorded event | 23 Dec 2026, 05:56:23 PM IST |
| Last completed round | 23 Dec 2026, 11:36:41 PM IST |
| First-to-last completed event span | 5h 40m 18s |
| Rounds completed | **69/73** |
| Baseline experiments | 828 total · 552 passed · 276 failed |
| Tirion responses / fallbacks | 131 / 7 |
| Omega workflow checkpoints | 414 |
| Repair verification | 68/69 fully passing rechecks · 275 failed checks corrected · 0 regressions |

These are repeated synthetic order-reservation experiments with different seeds. Counts describe executions of the same recovery matrix. The ledger checks each order’s measured rows and quantity.

## What went wrong

A worker can commit a reservation before acknowledging a message. When a different version retries the order, its changed reservation key can cause a second reservation. The highest-frequency failing cases in the completed rounds were:

| Case | Failed checks |
| --- | --- |
| `afterCommit-baseline-candidate` | 69 |
| `afterCommit-candidate-baseline` | 69 |
| `none-baseline-candidate` | 69 |
| `none-candidate-baseline` | 69 |

## What Tirion proposed

Use a stable, globally unique order identifier across the old and new worker versions. CrashLab replayed the proposal in separate SQLite databases against the same failure timing and version matrix. The proposal must be reviewed against the project’s tenant and identity model.

The following completed rounds had incomplete repair verification:

- Round 36 — 11/12 verified, 0 regressions. Inspect the run evidence before approving changes.

## What needs attention

- There is a 1h 45m 17s interval between the recorded starts of rounds 32 and 33. The timestamps include this interruption or idle period, and the log alone cannot establish its cause. Later rounds continued with distinct seeds.
- 7 model requests used the deterministic fallback. Affected completed rounds: 34 (auditor), 35 (auditor), 36 (explorer), 52 (auditor), 55 (explorer), 64 (explorer), 67 (explorer). The ledger remains authoritative for these checks.
- The sample uses synthetic orders and tests a bounded reservation-key contract. Test real application dependencies and production constraints separately.
- No code change was automatically merged. Review the verified patch and normal CI before deployment.

## Recovery proof

In a separately recorded demonstration, a newly created coordinator was terminated after four completed cases. Restarting it with the identical run directory resumed checkpointed work, completed twelve distinct cases and repeated zero completed cases. The demo video includes the actual test.

## Evidence and sponsor tools

- [Tirion](https://www.tirioncode.com/) generated the proposal and provided Explorer/Auditor reasoning.
- [Omega](https://github.com/future-agi/omega) orchestrated the workflow and checkpointed its progress.
- [SonarQube Cloud project](https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab) provides the main-branch quality gate for review.
- [Demo video](https://youtu.be/j5FA3lvPPe8) shows the product, live agent console and recovery proof.
- [Filtered run log](../runs/2026-12-23T12-26-23-670Z.jsonl) currently contains the verified interim snapshot. The same URL will be updated after the complete six-hour run is independently verified.

Log snapshot SHA-256 — `8392ac96d99a584a1618dc74515a6512951fe325b10b416f66879aca54a6db59`
