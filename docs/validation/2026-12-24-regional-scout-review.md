# PR #124 scouting review validation

## Campaign capacity and corner exit follow-up

Runtime `2b0f82e028215013872b7903484a5c1c105cb340` was tested against the reviewed PR head `bbed0898` and dev `bb66c59`. Only `operations.survey.js` changed in the game runtime.

**Campaign capacity.** The roster credits a viable leased probe to its campaign sponsor and preserves four independent routine positions. Accepted and spawning names use the existing roster deduplication. Replacement uses the existing 75-tick retirement and 50-tick stranded thresholds. Fresh vision, cancellation and expiry reconcile the extra slot. Tests exercise shared and separate sponsors, partially and fully staffed rosters, serialization, a closed spawn approach and a changed return sponsor.

The 80-tick stock-engine world started with three routine scouts and a probe leased to the foreign objective. On the reviewed code W7N4 made zero purchases. On the corrected code its native spawn accepted `survey-W7N4-5` at tick 5 while the original probe still held the lease. The new scout appeared and the population peaked at 5. This was the only purchase.

**Corner recovery.** The changed coordinate identifies the oscillation axis. For diagonal reversals, the saved outbound step or a recent resolved arrival identifies the directed edge. Sixteen cases cover inbound and outbound movement on both axes at each corner. Every case resets globals mid-sequence, checks the exact shared and personal cooldown, then issues a successful move toward alternative work. Additional cases cover diagonal intent, arrival, ambiguous movement, retreat and transit.

The 120-tick stock-engine case restores a southbound scout at (1,48) with its prior reversal history. The reviewed code blocked the westbound approach. The corrected code blocked only `W7N6/W7N5` and the scout physically entered `W8N6` at tick 21. The fixture seeds the saved history. The engine executes the recovery and subsequent travel.

**Regional comparison.** Each build produced 4,500 consecutive native samples with eleven staffed sponsors and a global reset at tick 2,100. All three used the same seed (SHA-256 `e0c14646dd65963cfc63810456238afe9c9a3f2e2fc42b7a6da49b4675998289`) and observation wrapper (`a981d3a441528f7f4f3b7bdecd2fb4522a8f604ea8d9ae98d62308b0999c10c6`). The game modules in each world matched its checkout byte for byte. The reviewed and corrected general-case traces had identical non-CPU samples across all 4,500 ticks (SHA-256 `eb0f863e0e5100b970fae4335dd16a391345ee578656d626b1464e4db9807923`).

| Measurement | dev | Reviewed PR | Corrected PR |
| --- | ---: | ---: | ---: |
| Safe rooms observed out of 78 | 11 | 78 | 78 |
| Independent complete sweeps (ticks) | None | 1,157, 3,749 | 1,157, 3,749 |
| Duplicate assignment ticks | 0 | 0 | 0 |
| Short alternating room crossings | 1,266 | 0 | 0 |
| Premature scout losses | 0 | 0 | 0 |
| Accepted scout purchases | 3 | 19 | 19 |
| Energy spent on scouts | 150 | 950 | 950 |
| Median scout population | 1 | 5 | 5 |
| Median observed age at tick 4,500 | 0 | 561.5 | 561.5 |
| Worst age after full discovery | Unknown | 3,441 | 3,441 |
| Eligible remote sources discovered | 0 | 15 | 15 |
| Mean CPU in measured pipeline | 0.82 | 2.29 | 2.33 |
| End serialized Memory (bytes) | 8,307 | 43,245 | 43,245 |

During the final 1,500 ticks, corrected non-owned rooms met the adjacent, ordinary and distant age objectives for 59.8%, 96.8% and 87.7% of room-ticks respectively. CPU is a host-dependent mean for the fixture. The 1,800-tick interrupted-mine run obtained vision at tick 57 and its longest revisit was 418 ticks.

**Validation.** The test-first commit `8f16295` recorded 16 failing regressions before the runtime edit. With the additional direction and lease-attribution cases, the reviewed runtime failed 20 of the 77 regional tests. The corrected runtime passed all 77, all 687 repository tests, both isolated deterministic replay fixtures and three economic archive tests. [Reproduction instructions](../TESTING.md#regional-scouting-and-intelligence-coverage-123)

## Earlier validation

For the first nine review corrections, the tested runtime was `5fd3e601518b60d3a2df6db04b43e55771ea7a74`. The control is `dev` at `bb66c594ae753c1fdf22687f6c9f8ded08c200f1`. The middle column below is the previously reviewed PR runtime `02bb628`, rerun with the same terrain and local staffing. The [initial report](2026-12-24-regional-scouting.md) contains the read-only production diagnosis and the original benchmark.

## Nine review corrections

| Finding | Correction and verification |
| --- | --- |
| Foreign campaign entry | A matching campaign lease distinguishes authorized entry from ordinary unsafe entry. A scout retreats after observing a foreign objective. An unarmed visit leaves its approach open. Armed threats, energized hostile towers and NPC danger still trigger protective handling. Native unarmed visits occurred at ticks 32, 283, 534 and 785. |
| Player identity | Survey eligibility, reporting, scout movement and corridor checks resolve the player from current owned controllers, spawns or creeps. The regression covers an unseen, abandoned and captured original home, friendly reservations and refusal to route back through a captor. |
| Disconnected regions | Only sponsor-reachable work contributes to allocation. Serviceable components receive a first slot before any component receives a second. Excess components compete by oldest outstanding observation. Unit tests exercise two components in one sector and repeat service in five components with four slots. The split native world completed full sweeps at ticks 115, 222, 1280, 1393, 2510, 2617. |
| Sponsor eligibility | The allocator and actual spawn coordinator share specialization and viable workforce accounting. A long run of higher-priority requests makes the sponsor yield its allocation after 50 ticks. A real arbitration regression preserves the local miner intent and confirms reallocation and recovery. |
| Campaign-only reconnaissance | An eligible campaign can request one slot even with zero safe routine destinations. Vision, fresh intel, pending purchases, leases, the corridor and retry state gate demand. One native scout served all four unarmed visits. |
| Stranded scouts | Reachability uses live sponsors and directed cooldowns. A disconnected scout has 50 ticks to recover before a replacement can fill its slot. Accepted purchases count through visibility gaps and resets. A surviving scout can reassign to a reachable sponsor. In the captured-sponsor world, one replacement was purchased at tick 80 and the original scout reached the surviving colony at tick 505. |
| Passage reopening | Successful opening clears shared and per-creep edges touching the reopened room, affected route retries and stalled approach progress, and invalidates the cached allocation. The regression keeps an unrelated edge and retry intact. The native wall opened at tick 8548 and a scout reused the passage at 8695. All 47 unrelated walls retained their hits. |
| Directional oscillation | The movement record retains the intended outbound step and resolved arrival edge. Eight cardinal and inbound/outbound regressions serialize Memory during reversal, assert the precise edge and then follow an available route. Separate traces cover through-transit, intentional retreat, a short repeated room crossing and a stalled approach. |
| Campaign threat retries | Dangerous observations or a lost probe start exponential retries of 125, 250, 500 and up to 1,000 ticks. An unseen core still closes the objective. Native armed visits at 32, 158 and 409 progressively increased the delay. The hostile left at 700. The same scout observed clearance at 910 while the civilian safety timer still ran to 1,909. |

## Paired native results

The stock Screeps 4.3.0 worlds each produced 4,500 consecutive samples, including a global reset at tick 2,100. Eleven sponsors, 81 rooms, the initial scout, foreign objective, keeper room, disconnected room and standing northwest requests were identical. Five extensions and two viable local workers per sponsor made specialization and workforce eligibility observable. Worker lifetime and unrelated economic demand were held constant to isolate scouting. The full-bot wall world and the real spawn arbitration regression covered integration. The expanded seed changes the earlier fixture, so both dev and the old PR were measured again.

Excluding code modules, the canonical seed database hash was `e0c14646dd65963cfc63810456238afe9c9a3f2e2fc42b7a6da49b4675998289`. The seeded world modules were byte-compared to their checkouts (75 on dev and 77 on the candidate). The dev and final world observation wrappers both hashed to `6d030e80bc885884190db79d7f4874deb47881a9400050989e0d6192456f6727`. CPU is the mean engine runtime for the measured pipeline and varies with host scheduling.

| Metric | dev | Prior PR | Corrected |
| --- | ---: | ---: | ---: |
| Distinct rooms physically entered by scouts | 2 | 80 | 80 |
| Safe reachable rooms with an observation (78 total) | 11 | 78 | 78 |
| Safe non-owned rooms with an observation (67 total) | 0 | 67 | 67 |
| Reachable coverage (%) | 14.1 | 100 | 100 |
| Ticks of independent complete sweeps | None | 923, 3478 | 1157, 3749 |
| Median observed safe-room age at tick 4,500 | 0 | 619.5 | 561.5 |
| Maximum safe-room age at tick 4,500 | Unknown | 2,303 | 1,884 |
| Worst safe-room age after complete discovery | Unknown | 3,053 | 3,441 |
| Longest completed revisit interval | Unknown | 3,054 | 3,442 |
| Duplicate assignment ticks | 0 | 0 | 0 |
| Short alternating room crossings | 1,266 | 0 | 0 |
| Deaths before TTL expiry | 0 | 0 | 0 |
| Normal scout expirations | 3 | 15 | 15 |
| Median scout population | 1 | 5 | 5 |
| Peak population including replacement overlap | 2 | 10 | 10 |
| Accepted scout purchases | 3 | 19 | 19 |
| Energy spent on scouts | 150 | 950 | 950 |
| Occupied spawn-ticks of 49,500 available | 6 | 38 | 38 |
| Mean CPU for the measured pipeline | 1.01 | 2.87 | 2.78 |
| End Memory (bytes) | 8,307 | 43,134 | 43,245 |
| Peak Memory (bytes) | 8,589 | 45,734 | 45,777 |
| Distinct sources the remote ranking marked eligible | 0 | 15 | 15 |

Owned rooms continually supply vision. The control's median observed age of zero covers only its eleven owned rooms. Its other 67 safe rooms never acquired a known age. An independent sweep requires observing all 78 safe rooms after the preceding sweep. The scout population includes priority reconnaissance and overlapping replacements. Eligible source counts record discovery. Commissioning mines and measuring delivered income were outside the fixture.

## Freshness and travel

The percentages below count safe non-owned room-ticks that met the room's objective during the last 1,500 ticks. The sector denominator includes the adjacent, ordinary and distant rooms within that sector.

| Objective (ticks) | dev | Prior PR | Corrected |
| --- | ---: | ---: | ---: |
| 250 | 0.0% | 44.3% | 59.8% |
| 1500 | 0.0% | 87.0% | 96.8% |
| 3000 | 0.0% | 99.2% | 87.7% |

| Sector | dev | Prior PR | Corrected |
| --- | ---: | ---: | ---: |
| NW | 0.0% | 80.4% | 88.8% |
| NE | 0.0% | 93.5% | 89.3% |
| SW | 0.0% | 67.9% | 82.3% |
| SE | 0.0% | 68.0% | 87.7% |

The first report measured 51.0% adjacent freshness. With viable local workforces the previous PR measured 44.3%. Its median assignment started 4 cardinal rooms from the goal. Of 8 assignments to the standing northwest request, 7 started at least four rooms away. Median and 90th-percentile completed legs took 50 and 333 ticks. A single long trip could consume a nearby room’s entire refresh interval. The scheduling change gives nearby approaching deadlines more weight and retains absolute overdue age so distant rooms eventually win. The corrected figures were 59.8% adjacent freshness and 78.5 and 244 ticks for completed legs. Ordinary neutral freshness moved from 87.0% to 96.8%. Distant-room freshness fell from 99.2% to 87.7%, and the longest completed revisit was 3,442 ticks. The four routine slots produced repeated full surveys. The remaining misses show the cost of travel and concurrent assignments at this capacity. The experiment did not establish a minimum fleet size for universal deadline compliance.

In the prior 1,800-tick interrupted-mine world the room was last visible at tick 89. The deadline passed at 589. A scout took the request at tick 634 from W1N4, seven cardinal rooms away, and visibility returned at 750. The mine's status reverted to ACTIVE immediately on observation, so priority disappeared between interruptions. The corrected scheduler anticipates the next refresh of an established productive mine. Its first observation was at tick 57. Its longest subsequent gap was 418 ticks, compared with 661 on the matched prior PR and 663 in the original report. It met the 500-tick objective for 1,744 of 1,800 ticks (96.9%), including every tick after discovery. The dev control never observed the mine.

## Validation and operational scope

All 653 Node tests passed. The two deterministic fixtures matched across isolated processes (SHA-256 `bb01415af51e2cd9e0b1edca295cbd648c37253b79751b0251ada7faeb52ee10`). Three economic archive tests passed. The first review regression run reproduced all nine findings before the runtime edits. Replaying the enlarged passage and survey suites against the reviewed head produced 28 failures before adding the final arbitration regression. Later regressions reproduced suppression by a stranded scout, concealed core intel while en route, a lost campaign probe and a blocked real spawn arbiter. [Native reproduction instructions](../TESTING.md#regional-scouting-and-intelligence-coverage-123)

The 9,600-tick full-bot passage world spent 4,500 energy opening one barrier and reached the independent survey at tick 51. In the captured-sponsor scenario, the civilian route through the armed room remained restricted while an alternate corridor reopened at tick 250. In the campaign-only worlds, one accepted purchase covered each run and the scout survived every encounter.

Production v0.2.122 remained under economic observation. After a separately authorized deployment, sample `scoutReport()` through three scout lifetimes. Compare the eligible denominator, per-sector revisit ages, stranded and pending counts, suppressed sponsors, campaign probes, movement loops, CPU and Memory against the preserved production baseline.
