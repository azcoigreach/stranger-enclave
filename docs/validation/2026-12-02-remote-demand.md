# Remote demand and replacement spending

Runtime `1492d60` on dev baseline `a8796df` passed 254 tests and independent-process deterministic replay. The policy requires 500 ticks of demand at least 2 energy/tick above measured net supply before admission. Retirement requires a full window with enough surplus to remove a route plus 1 energy/tick, nonnegative reserve trend and reserves at target. Resize spacing is 1,000 ticks. A working miner with at least 500 dropped energy for 100 ticks prioritizes transport. The protected local queue retains first access to the spawn.

## Ticking-server observation

A disposable world started with an RCL 5 sponsor, 90,000 stored energy, one working remote, and a seeded workforce. Samples span three normal 1,500-tick lifetimes. Net cash flow here is remote storage receipts minus actual newly accepted remote body costs during the interval. The initial crew was seeded, so the first interval excludes its acquisition cost.

| Ticks | Deposits | Remote spawn costs | Net cash flow | End reserve | Reserve change/tick | Busy spawn ticks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 9–1509 | 1310 | 0 | 1310 | 90410 | +0.273 | 69/1500 (4.6%) |
| 1509–3009 | 0 | 0 | 0 | 90410 | 0 | 51/1500 (3.4%) |
| 3009–4509 | 0 | 0 | 0 | 90410 | 0 | 51/1500 (3.4%) |

The seeded remote crew expired. The local replacement queue consumed the accepted spawns and the bot lacked another safe surveyed adjacent source. Measured residual shortfall at the three endpoints was 13.21, 9.82 and 9.82 energy/tick. Idle spawn time alone did not make another crew affordable. This run demonstrates a constrained colony over three replacement windows. Sustained positive imports over three generations of remote crews remain unverified. The targeted tests exercise sustained demand, a transient spike, cargo backlog, reserve limits, home attack and surplus retirement.
