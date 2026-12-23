# CrashLab · Night Shift morning report

**Final handover**

The Night Shift has completed **73 of 73 rounds**. The baseline exposed 292 failed recovery checks across 876 measured experiments. The proposed stable reservation key fully verified in 72 of 73 completed repair rechecks.

## Overnight activity

| Measurement | Observed result |
| --- | --- |
| First recorded event | 23 Dec 2026, 05:56:23 PM IST |
| Last completed round | 23 Dec 2026, 11:56:54 PM IST |
| First-to-last completed event span | 6h 00m 30s |
| Rounds completed | **73/73** |
| Baseline experiments | 876 total · 584 passed · 292 failed |
| Tirion responses / fallbacks | 139 / 7 |
| Omega workflow checkpoints | 438 |
| Repair verification | 72/73 fully passing rechecks · 291 failed checks corrected · 0 regressions |

These are repeated synthetic order-reservation experiments with different seeds. Counts describe executions of the same recovery matrix. The ledger checks each order’s measured rows and quantity.

## What went wrong

A worker can commit a reservation before acknowledging a message. When a different version retries the order, its changed reservation key can cause a second reservation. The highest-frequency failing cases in the completed rounds were:

| Case | Failed checks |
| --- | --- |
| `afterCommit-baseline-candidate` | 73 |
| `afterCommit-candidate-baseline` | 73 |
| `none-baseline-candidate` | 73 |
| `none-candidate-baseline` | 73 |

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
- [Verified filtered run log](../runs/2026-12-23T12-26-23-670Z.jsonl) contains the timestamped evidence.

Log snapshot SHA-256 — `3373d5a65a3bf7d8817a814b94ad57d46a7efc9bcd8a506d77a8ed8d54529f25`
