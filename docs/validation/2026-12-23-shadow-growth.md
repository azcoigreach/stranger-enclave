# Growth income targets in shadow mode

Issue #110 adds two read-only views. `roomReport(name).policy` explains a room's objectives, funding and next action. `status().policy` aggregates all currently owned rooms. The operational target shown beside the advisory counts is the existing budget's source target or its pre-storage default of one. Age, RCL, storage, income and admission gates still apply to that operational number.

## Test conditions

Stock Screeps engine 4.3.0 ran the eleven-room footprint from #109 in two fresh launcher databases with the same seed, topology, initial entities, 300 CPU limit and five-millisecond minimum tick. The baseline was the v0.2.117 merge `736c80d`. Candidate game modules came from `23c5939` (v0.2.118). Each world ran from tick 1 to 4,500. The fixture requested a runtime reset at 600, introduced a ten-tick hostile at 900, then allowed normal clearance and deliveries. The ownership footprint and source counts are modeled on the recorded shard0 layout. Terrain, bank balances, infrastructure and workforce are synthetic. RCL1, RCL5, RCL7 and RCL8 are covered by deterministic fixtures outside this eleven-room RCL2–6 world.

The 465-test suite covers all eight RCLs, one and two local sources, unreachable sources, mature RCL8, startup and zero-delivery mines, interruption and recovery, shared reservation cash, spawn headroom, reserve targets, import capacity and serialized global resets. Before any game-code addition, all five initial policy tests failed because the public report had no policy. Later regressions reproduced a fully committed receiving terminal, a temporarily paused crew increasing desired source count, and the measured-yield cutoff switching back to the six-energy startup estimate.

## Operational parity

The stock launcher saved 26 real v0.2.117 tick inputs, including accepted crew purchases, reset, hostility and observation rotation. Each build ran on the same terrain, room objects, market state and serialized Memory. At fixed CPU 10 the builds emitted identical native intents, including 18 spawn intents and nine purchases for the seeded mine. At CPU 220, above the optional-work threshold of 210, both emitted nine spawn intents, with zero for the seeded mine.

The first comparison used the actual version modules and required identical operational Memory. The existing observer starts a fresh ledger when its version changes. A second comparison supplied the baseline version module to both builds to exercise the same mature ledger, called the public regional and room reports, and required every persisted field and every native intent to match. All 104 paired comparisons passed. The repository's two deterministic fixtures also matched across process, insertion-order, timezone and reset variations.

## Private measurements

| Build | Whole-bot mean / peak CPU | Busy spawn time | Seed mine delivered | New mine bodies, energy | Controllers advanced |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.2.117 | 27.59 / 91.56 | 10.35% | 17,055 | 8,800 | 11/11 |
| 0.2.118 | 29.22 / 224.80 | 10.45% | 17,351 | 7,500 | 11/11 |

Both worlds observed a second runtime generation by tick 625 and an interrupted seed mine by tick 925. The first post-clearance samples with renewed deliveries were ticks 2,700 (baseline) and 2,700 (candidate). Both completed with zero bot alerts. The final candidate run overlapped other local validation work. Independent wall-clock CPU and pathfinding vary across runs. The native comparison above controls those inputs directly.

The outside-the-loop fixture took 45 sets of measurements, one per 100 ticks. Mean / median / peak incremental CPU was **1.343 / 1.422 / 2.215** for one regional policy report and **0.955 / 1.006 / 1.714** for a batch of all eleven individual room policies. Each regional query ran first. Warm caches can affect the subsequent room queries. The complete serialized Memory matched byte for byte before and after all 45 sets of calls. Incremental persistent policy storage was **0 bytes**. The normal tick loop has no policy call.

At ticks 1,500, 3,000 and 4,500 the checker reconciled local harvest, remote deliveries, operating expenses and coverage with the retained v0.2.117-style observation windows. It also checked terminal and ground transfers, aggregate spending, spawn occupancy and the seed mine's cumulative deliveries.

## Operational and shadow targets

Tick 4,500. Income columns are energy per tick. Actual remote is settled gross delivery. Projected remote is net of crew and reservation costs. Desired sources represent the room’s economic demand, while affordable sources include retained safe operations and additional crews that presently fit. The operational column is the same-tick target of the existing admission code.

| Colony | RCL / role | Actual local / remote | Projected remote net | Desired income | Current | Operational | Desired | Affordable | Advice |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| W7N6 | 6 / developing, frontier, distribution hub | 19.84 / 8.96 | 4.19 | 65.34 | 2 | 4 | 22 | 2 | restore route |
| W8N6 | 6 / developing, interior, distribution hub | 20.02 / 0.00 | 0.00 | 75.78 | 0 | 0 | 0 | 0 | request import |
| W9N5 | 4 / developing, interior | 19.24 / 0.00 | 0.00 | 35.53 | 0 | 0 | 0 | 0 | seek supplier |
| W8N7 | 3 / developing, frontier | 4.79 / 0.00 | 0.00 | 26.00 | 0 | 1 | 2 | 0 | develop local |
| W6N6 | 2 / developing, interior | 1.76 / 0.00 | 0.00 | 20.00 | 0 | 1 | 0 | 0 | develop local |

At tick 300, W7N6 already identified a 31.43 income shortfall while storage held 225,552 energy against a 100,000 floor. It recommended observing the newly established mine. At tick 4,500 the interior W8N6 named W7N6 as a feasible supplier. W9N5 found no funded route.

The frontier hub's 65.34 target included 17.34 for reserve recovery and 4.00 for assigned exports. It measured 22.40 in other operating expenses and 4.19 in settled remote net. Its observed available income was -2.37 and its production shortfall was 41.31. The final regional report covered 11 rooms with 112.29 actual production and 9.76 committed exports per tick.

With two accessible home sources, full local harvest and healthy reserves, the deterministic fixtures reproduced 0, 0, 1, 2, 3, 4 and 5 desired sources at RCL1–7. A mature RCL8 room with covered expenses and no additional demand desired zero. An approved industry project at full reserves produced the six-source RCL8 objective. Giving the mature room a six-energy/tick export commitment activated the six-source development hypothesis and added one export source equivalent. At RCL4, one reachable local source raised the two-source objective from two to four equivalents.

## Tuning and later issues

- Retain the RCL objectives as soft hypotheses. The measured equivalent yield for W7N6 ended at 2.09 net energy/tick, well below the provisional 6. Use observed route yields and review the 17.34/tick recovery demand before considering a higher operational source limit. The fixture has one principal supplier and cannot calibrate an RCL7–8 curve. A large desired count alongside a small affordable count measures pressure on the colony. It does not establish that opening that many routes would be profitable.
- **#111, startup and reserves.** Compare observed recovery rates with the allowed recovery horizon. Consider protecting the next affordable route's incremental cash, including a shared reserver only once. This report can expose a funding gap without reserving that cash.
- **#112, mine scaling.** Price each new source with travel, replacement time and actual haul performance. Keep an underperforming operation's measured yield when it crosses the profitability cutoff. Use the interruption and recovery cases before raising the operational limit. Claims on a fifth or sixth source need their own capacity trial.
- **#113, regional funding.** Reconcile competing import requests against each donor's funded commitments. Two rooms can independently see the same possible supplier. Candidate import routes in this report do not allocate energy.
- **#114, controller staffing.** Check sustained delivered surplus after expenses, commitments and reserve recovery before increasing WORK. A positive gross harvest or an assigned supplier alone is insufficient evidence for new staffing.
- **#115, claim ranking.** Separate proven adjacent routes, temporarily suspended routes, inaccessible sites and territory still needing scouting. Evaluate sponsor displacement before counting sources toward the income a claim would unlock.
- **#116, rollout evidence.** Include lower-throughput frontiers, enclosed rooms and mature RCL8 with and without demand. Match engine inputs for parity, then use repeated worlds and a larger footprint to measure the consequences of enabling each subsequent policy. Growth improvement, higher mining limits and claim speed remain questions for those trials.

[Instructions for reproducing the private worlds and native replay](../TESTING.md#shadow-growth-policy-110)

## Review corrections and readiness

The reviewed head was `29c6cf5`. Six regressions in `e1b890b` failed on that implementation. Runtime corrections are in `02c0efd`. All 474 tests and both deterministic fixtures passed on the corrected code.

| Scenario | Verified result |
| --- | --- |
| Failed admitted mine, including the legacy operation shape | A false path flag or `NO_ECONOMIC_ROUTE` records an interruption with zero forecast. The report retains the operation, its measured economics and the specific recovery reason. An inaccessible prospect by itself leaves the colony enclosed. |
| Assigned adjacent `supplyHome` | A stored colony can request an energy load before the carrier exists. The complete path, donor funding and receiving space must all be available. The same result survives serialized Memory and a VM reset. |
| Active terminal pair | Disconnected endpoints give no supply route despite a saved ground assignment. Connected endpoints with a funded energy request can use the terminal. A threatened donor is excluded on either transport mode. |
| Full, occupied or reserved ground endpoint | A full store, blocked approach or fully reserved receiving space prevents a request. Reopening the approach or freeing 100 capacity permits at most 100. A reserved pickup reduces available donor energy. Tick-local reservations expire across ticks and resets. |
| Delivery thresholds | With a 1,000-energy ground threshold, a stock deficit of 999 names the potential supplier with zero actionable energy. At 1,000 the report and the operational relief request agree. A loaded carrier suppresses a duplicate request. |
| Terminal relief in transit | Both the reporter and terminal dispatcher wait below the threshold after inbound relief is counted. At the threshold, the reported 1,000-energy load matches the actual send intent. |

The same 26 captured stock-engine inputs were replayed at CPU 10 and 220 against v0.2.117, the reviewed PR and the correction. All native intents and operational Memory matched. The second replay queried the public room and regional reports against identical mature ledgers. Complete Memory remained identical. All **572 room-level desired source counts** matched the reviewed policy on identical inputs. The deterministic high-demand fixture still reports 22 desired, one affordable and an operational target of two.

A fresh eleven-room stock-engine world ran ticks 1–4,500 with the same reset and hostile interruption as the baseline. The footprint checker reconciled all three observation windows, confirmed resumed deliveries and found zero alerts. Across 45 probes (495 room reports), one report recommended an actionable import and 80 retained a potential supplier while waiting (67 below the stock threshold and 13 pending terminal work). The observer measured zero persistent Memory changes across every probe. The regional policy query averaged 0.973 CPU. All eleven room queries together averaged 0.567 CPU.

At tick 1,900, W8N5 reported a 450-energy load from W9N5. The same tick recorded the new W9N5 relief carrier assigned to W8N5. At tick 4,500 W7N6 reported 23 desired source equivalents and 2 affordable sources. W8N6 reported `WAIT_FOR_IMPORT` with `DELIVERY_THRESHOLD`. Each room’s load is an eligibility assessment. The existing allocator, carrier and terminal code still own the actual delivery.
