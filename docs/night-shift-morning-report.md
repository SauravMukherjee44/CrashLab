# CrashLab · Night Shift morning report

**Interim handover — run in progress**

The Night Shift has completed **48 of 73 rounds**. The baseline exposed 192 failed recovery checks across 576 measured experiments. The proposed stable reservation key fully verified in 47 of 48 completed repair rechecks.

## Overnight activity

| Measurement | Observed result |
| --- | --- |
| First recorded event | 23 Dec 2026, 05:56:23 PM IST |
| Last completed round | 23 Dec 2026, 11:01:18 PM IST |
| First-to-last completed event span | 5h 04m 55s |
| Rounds completed | **48/73** |
| Baseline experiments | 576 total · 384 passed · 192 failed |
| Tirion responses / fallbacks | 93 / 3 |
| Omega workflow checkpoints | 288 |
| Repair verification | 47/48 fully passing rechecks · 191 failed checks corrected · 0 regressions |

These are repeated synthetic order-reservation experiments with different seeds. Counts describe executions of the same recovery matrix. The ledger checks each order’s measured rows and quantity.

## What went wrong

A worker can commit a reservation before acknowledging a message. When a different version retries the order, its changed reservation key can cause a second reservation. The highest-frequency failing cases in the completed rounds were:

| Case | Failed checks |
| --- | --- |
| `afterCommit-baseline-candidate` | 48 |
| `afterCommit-candidate-baseline` | 48 |
| `none-baseline-candidate` | 48 |
| `none-candidate-baseline` | 48 |

## What Tirion proposed

Use a stable, globally unique order identifier across the old and new worker versions. CrashLab replayed the proposal in separate SQLite databases against the same failure timing and version matrix. The proposal must be reviewed against the project’s tenant and identity model.

The following completed rounds had incomplete repair verification:

- Round 36 — 11/12 verified, 0 regressions. Inspect the run evidence before approving changes.

## What needs attention

- There is a 1h 45m 17s interval between the recorded starts of rounds 32 and 33. The timestamps include this interruption or idle period, and the log alone cannot establish its cause. Later rounds continued with distinct seeds.
- 3 model requests used the deterministic fallback. Affected completed rounds: 34 (auditor), 35 (auditor), 36 (explorer). The ledger remains authoritative for these checks.
- The sample uses synthetic orders and tests a bounded reservation-key contract. Test real application dependencies and production constraints separately.
- No code change was automatically merged. Review the verified patch and normal CI before deployment.

## Recovery proof

In a separately recorded demonstration, a newly created coordinator was terminated after four completed cases. Restarting it with the identical run directory resumed checkpointed work, completed twelve distinct cases and repeated zero completed cases. The demo video includes the actual test.

## Evidence and sponsor tools

- [Tirion](https://www.tirioncode.com/) generated the proposal and provided Explorer/Auditor reasoning.
- [Omega](https://github.com/future-agi/omega) orchestrated the workflow and checkpointed its progress.
- [SonarQube Cloud project](https://sonarcloud.io/project/overview?id=SauravMukherjee44_CrashLab) provides the main-branch quality gate for review.
- [Demo video](https://youtu.be/j5FA3lvPPe8) shows the product, live agent console and recovery proof.
- [Filtered run log](../runs/2026-12-23T12-26-23-670Z.jsonl) will be available after final verification and publication.

Log snapshot SHA-256 — `1f58a66d91e8b515c5a160eeadc000cae4add92c47b142869b0cf0d6ed001bac`
