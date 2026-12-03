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

## Replacement recovery rerun

The expansion field scenario exposed a critical home hauler waiting for 800 energy with 750 available and no surviving carrier. A failing test requested 16 parts instead of 14. Runtime `3a1ff99` scales the first carrier to available energy, while retaining its spawn priority. Validation passed 255 tests. The entire 4,500-tick economy scenario was repeated from the launcher seed with traversable spacing between sponsor extensions. Both the code and the scenario layout changed, so the difference between runs cannot be attributed solely to the recovery fix.

| Ticks | Actual deposits | Remote body spending | Net | End reserve | Reserve change/tick | Busy spawn ticks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 9–1509 | 1610 | 0 | +1610 | 85572 | −2.95 | 298/1500 (19.9%) |
| 1509–3009 | 800 | 1550 | −750 | 75544 | −6.69 | 295/1500 (19.7%) |
| 3009–4509 | 6376 | 1750 | +4626 | 72220 | −2.22 | 327/1500 (21.8%) |

The governor reported missing safe adjacent intel at 1509, a transport backlog at 3009 and three admitted sources at 4509. The sponsor ended above its 50,000 floor, with a local miner and haulers still working, and net imports totaled 5,486. Spawn spending here is charged on acceptance. These figures exclude acquisition of seeded workers.

## Final policy revision

Revision `8e1f458` includes the outstanding child provision in forecast spending and takes the greater of forecast shortfall and observed reserve loss below target. A regression confirms imports and reserve draw are not added twice. Full validation passes 256 tests. The same spaced-extension, one-spawn scenario was reseeded and run through all three windows again.

| Ticks | Deposits | Remote body spending | Net | End reserve | Reserve change/tick | Busy spawn ticks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 21–1521 | 1710 | 0 | +1710 | 85304 | −3.13 | 289/1500 (19.3%) |
| 1521–3021 | 1831 | 1550 | +281 | 76487 | −5.88 | 304/1500 (20.3%) |
| 3021–4521 | 5295 | 1550 | +3745 | 70106 | −4.25 | 325/1500 (21.7%) |

Total observed deposits were 8,836 energy, remote spawning consumed 3,100 and net imports were 5,736. The final reserve exceeded the home replacement floor by 20,106. The room deferred admission on missing safe intel at tick 1521 and reported its target met at tick 4521.

A final deterministic regression drops storage below the reserve floor *after* source admission and before the first body is requested. The spawn queue now rechecks the startup budget. An established profitable route can still request its replacement hauler under the same conditions. The field run above remained above the floor throughout. Full validation including the post-admission case passed 257 tests.
