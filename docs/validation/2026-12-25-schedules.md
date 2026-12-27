# Processing schedules and economic CPU (#148, #132)

[Configuration, intervals and diagnostics](../CPU_TUNING.md) · [Reproduce the comparisons](../TESTING.md#processing-schedules-148) · [Previous investigation](2026-12-25-cpu.md)

## What the old profile could tell us

The supplied 100-tick production sample on v0.2.149 averaged 171.06 CPU. Of 57.17 classified as economy, 42.19 was shared. The old catch-all included passage planning, campaign and keeper logic, funding, allocation, industry and other calls. It cannot identify the original function retrospectively. The 13-room production target of 150 remains unverified. No production write, live profile request, monitor change or deployment was made.

### Replay of an active mission

I copied visible state read-only near shard0 tick 79,971,970, after the supplied profile. The snapshot had 13 colonies, 210 creep records, 25 visible rooms and an access worker beside a controller surrounded by terrain and constructed walls. Each replay used private data outside source control. I remapped owners, populated the complete 121-room terrain including the highway ring, preserved the observation clock and started each build from the same Memory. Reads span several ticks. Dynamic objects outside vision, opponent behavior, stock market, private GCL, host load and CPU pricing differ. An initial attempt with only visible terrain threw pathfinding and ownership errors and was discarded.

A 61-tick private trace instrumented the runtime guards on both revisions. Mean CPU per tick follows. Calls to selected nested helpers have their own timers. These measurements are specific to this replay.

| Guard or helper | 0.2.149 | Topic |
| --- | ---: | ---: |
| Complete loop | 131.34 | 103.61 |
| Economic passage | 18.116 | 0.686 |
| Local workforce roster | 1.906 | 0.218 |
| Budget | 3.572 | 3.340 |
| Growth | 0.075 | 0.066 |
| Remote operations | 1.951 | 0.685 |
| Claim funding | 0.071 | 0.040 |
| Child support | 0.631 | 0.441 |
| Campaign | 0.390 | 0.267 |
| Keeper operations | 0.079 | 0.078 |
| Terminal | 0.079 | 0.070 |
| Market | 0.044 | 0.038 |
| Economic observation | 0.880 | 0.810 |

The largest reproduced shared cost was the passage planner. With the sector search exhausted the original job deferred on all 61 ticks. The new worker dismantled on all 61. No alerts occurred. The revised logic first proves from fresh terrain and structures that every adjacent tile is blocked. An ordinary opening, even an occupied one, forces a normal route search. Only an adjacent worker at a single verified removable wall can reuse the approach. Funds, safety, visibility, ownership, wall protection and the sealed perimeter are checked on each action. Mine return searches remain mandatory. A pre-fix regression expected three actions and observed zero. It also tests loss of funds, wall effects and an ordinary entrance opening.

An independent pair using the built-in profiler for 100 private ticks averaged 109.83 → 91.90 total and 20.04 → 6.66 shared including initialization. The old shared economy counter averaged 14.96. New shared passage cost was 0.59, with ten full reviews averaging 2.42 each. The old job deferred 64 ticks and worked 36. The new worker worked all 100. Actual wall hits after 99 resolved actions were 833,411 and 817,411 respectively from 842,161. Both profiles were alert-free. This identifies a real shared cost without assigning the entire historical production counter to the mission.

## Runtime audit

The previous and proposed periods and their dependencies are in the [tuning table](../CPU_TUNING.md#interval-reference). Counts below are from runs without official data. The 220-tick guard trace includes setup effects and five mines. Its aggregate loop averaged 107.06 → 100.29 CPU with instrumentation.

| Calls inspected | Old → new mean CPU per tick | Decision |
| --- | ---: | --- |
| Initialization, intel, defense and evacuation | See section profile below | Preserve startup, visible observations, tactical movement, safety and evacuation every tick. Only the unchanged survey plan and map paths have TTLs. |
| Local workforce helper | 1.935 → 0.251 | Build a home index after support transfers, refresh after accepted spawns. Keep actual viability checks live. |
| Spawn excluding timed helpers | 5.651 → 4.156 | Reuse source demand until changed. Check access, downgrades, prices and new body requests each turn. |
| Budget | 1.935 → 1.599 | Split unbuilt geometry cost, remote pricing and settled rates from current damage, escrow, revenue and inventory. |
| Growth and regional allocation | 0.059 + 0.008 → 0.057 + 0.003 | Preserve every receipt, bridge and feasibility calculation. Assign on staggered 100-tick turns. |
| Remote operations | 2.117 → 0.650 | Reuse crew groups and skip missing-building scans for ineligible sponsors. Check source safety, returns, route failure and replacement funding every tick. |
| Terminal and market | 0.580 + 0.057 → 0.188 + 0.064 | Share the refreshed industry roster. Move evaluation off the supply slot. Always reconcile receipts, staging and pending bids. |
| Observation | 0.559 → 0.607 | Keep actual activity and sample timing. No sampling of settled transactions. |
| Claim ranking | 0.100 → 0.023 | Reduce whole-block sorts and sponsor traversals to every 250 ticks with invalidation. Claim funding and active missions run separately. |
| Workers and local movement | 26.818 + 20.362 → 24.946 + 20.189 | Share builder assignments and storage-carrier selection within a worker phase. Preserve traffic arbitration, access and per-actor movement. |
| Infrastructure and envelope | 0.353 + 12.735 → 0.387 + 13.420 | Keep 25-tick rebuilding and resumable envelope search. Never suspend an in-progress search for a full strategic interval. |

Whole-creep roster enumerations fell from 100.70 to 19.34 per tick. A preliminary trace still rebuilt all 13 workforce plans on ticks 101 and 201. Removing the timestamp from the price inputs and spreading first route refreshes removed that spike. The final trace recorded these distributions after excluding the mandatory cold tick. An active room counts once per job even with two sources.

| Operation | Room turns or regional starts | Distinct ticks | Max per tick |
| --- | ---: | ---: | ---: |
| Workforce | 285 | 219 | 2 |
| Assessment | 327 | 208 | 3 |
| Demand routes | 24 | 22 | 2 |
| Recovery | 13 | 13 | 1 |
| Profitability | 15 | 11 | 5 |
| Remote survey | 7 | 7 | 1 |
| Placement | 114 | 105 | 2 |
| Supply / market / ranking | 2 / 2 / 1 | 2 / 2 / 1 | 1 combined |

Five seed routes changed inputs together on tick 101. Repricing immediately protects funding. Cold derivations, live accounting, visual drawing and resumable work can coincide. A separate first-100-tick synthetic profile averaged 105.85 → 99.14 CPU, including overhead of 1.34 → 1.42 and unattributed time of 1.68 → 2.13. Shared CPU was 4.39 → 4.35 including initialization of 2.59 → 2.82. Candidate shared defense was 0.29 and room defense 0.94. Movement (27.14), planning (27.09, mostly cold envelopes), hauling (11.59), mining (7.82) and spawning (5.00) dominated. The synthetic run has no active passage. It cannot reproduce the full production category.

| Scheduled work, synthetic profile | Calls | Inclusive CPU per call | CPU per tick |
| --- | ---: | ---: | ---: |
| Assessment | 155 | 0.0258 | 0.0399 |
| Workforce | 142 | 0.0072 | 0.0103 |
| Recovery | 11 | 0.0203 | 0.0022 |
| Profitability | 10 | 0.0777 | 0.0078 |
| Initial demand routes | 26 | 0.1467 | 0.0381 |
| Remote survey | 6 | 0.4328 | 0.0260 |
| Regional allocation | 1 | 0.6289 | 0.0063 |
| Market evaluation | 1 | 0.1764 | 0.0018 |
| Ranking | 1 | 3.0031 | 0.0300 |
| Placement | 52 | 0.8991 | 0.4675 |

The old build lacked per-job timers. Parent measurements above are the available controls. One call is too little for a stable estimate. Do not add inclusive costs to the exclusive ledger.

## Stock engine comparison

Baseline `f57a40b` (0.2.149) and the topic game modules before PR numbering ran on stock engine 4.3.0 with no mods, one runner and processor per disposable world, GCL 1, 260 CPU and initial bucket 9,000. Both used the same synthetic terrain and seed, five remote mines, 85 intel entries, a highway-only objective, three terminals, a low-stock regional receiver and a blocked source. The 13-room seed starts 219 creeps and shows 231 after the first spawn intents. Profiles and extra tracing were off in the gameplay runs. Heap samples and serialized lengths are collected outside the timed bot loop. Measurements include actual engine intent charges and wall-clock variance. Pairs ran concurrently, with some overlap with other disposable worlds.

An earlier intermediate build averaged 90.34 versus a separately run 84.28 control. Those runs had different host loads, used the synchronized demand refresh and lacked the post-spawn roster index. They prompted the final matched run. No timing gate is based on a single host measurement.

### Scaling checks

Each pair covered 120 consecutive ticks, including cold start, initial trade and early layout planning. Added rooms bring their own full workforce.

| Rooms, build | Mean | Median | P95 | Peak | Mean per room | Above goal | Minimum bucket | Peak heap bytes | Final Memory chars |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 base | 147.74 | 147.47 | 220.97 | 315.58 | 7.39 | 7 | 8,938 | 77,285,192 | 875,401 |
| 20 topic | 132.63 | 131.63 | 202.63 | 269.56 | 6.63 | 3 | 8,983 | 92,598,832 | 879,592 |
| 24 base | 166.37 | 168.81 | 257.29 | 295.52 | 6.93 | 5 | 8,958 | 90,009,816 | 986,608 |
| 24 topic | 150.96 | 152.97 | 222.44 | 278.95 | 6.29 | 4 | 8,974 | 85,130,640 | 988,276 |

All four ended with a full bucket and a maximum one-tick wait. At 20 rooms local harvest matched at 47,590 and carrier delivery rose 54,763 → 55,167. At 24 rooms harvest matched at 57,110 and delivery changed 64,914 → 64,899. Each saw 2,400 energy unloaded remotely, 8,000 internal receipts, 3,073 build progress and the highway objective at tick 100. Controller progress fell 4,104 → 3,693 at 20 and 5,511 → 5,475 at 24. Production and construction were maintained, but identical energy delivery does not imply identical timing of upgrades. Path choices, time-based gates and the short observation window limit attribution. The 20-room controller loss and higher peak heap warrant longer comparisons before tuning for those scales. These checks do not span a replacement cycle.

### 13 rooms, 1,500 consecutive ticks per revision

Both runs passed the paired checker, including complete tick sequences, cold starts on ticks 1 and 601, zero alerts, highway travel, emergency response and engine-verified replacements. All 79 root modules used for the final topic run matched the checked-out game files before the PR version stamp. The application version also keys the observation window. Both seeds start with an empty ledger.

| Metric | 0.2.149 | Topic |
| --- | ---: | ---: |
| Mean CPU | 101.36 | 92.60 |
| Median CPU | 99.93 | 89.39 |
| P95 CPU | 130.85 | 121.92 |
| Peak CPU | 317.72 | 231.30 |
| CPU per room including shared work | 7.80 | 7.12 |
| Ticks above 150 | 20 | 9 |
| Bucket start / minimum / end | 9,000 / 9,000 / 10,000 | 9,000 / 9,000 / 10,000 |
| Cold mean | 258.44 | 218.40 |
| Ordinary mean (ticks) | 100.92 (1,453) | 92.45 (1,477) |
| Ranking or 100-tick boundary mean (ticks) | 108.41 (45) | 91.32 (21) |
| Mean / peak used heap bytes | 44,394,000 / 89,642,200 | 49,448,522 / 82,536,968 |
| Final and peak serialized Memory chars | 638,906 | 639,139 |
| Ticks with deferrals / longest wait | 17 / 2 | 7 / 2 |
| Local harvest / productive source-ticks missed | 389,770 / 49 | 389,770 / 49 |
| Resolved local carrier transfers | 548,689 | 550,152 |
| Remote energy unloaded | 83,075 | 83,858 |
| Internal imports | 95,529 | 95,447 |
| Controller progress | 139,384 | 141,765 |
| Build event progress | 48,870 | 48,445 |
| Completed births / spawn sequence | 264 / 274 | 262 / 273 |
| Miner / hauler / remote miner / remote hauler births | 26 / 65 / 7 / 17 | 26 / 65 / 7 / 17 |
| Rooms remembered / neutral refreshes / median age | 86 / 37 / 706 | 86 / 38 / 693 |
| Highway entries / first objective observation | 2 / 100 | 2 / 100 |
| Claim rankings / decision | 30 / GCL cap | 6 / GCL cap |

Mean CPU fell 8.64% in this pair. Both private means were already under 150. Host timing and garbage collection vary. The candidate used about 5 MB more heap on average, less at peak, and 233 additional serialized characters. The historical periodic group still uses ranking or a 100-tick boundary, so ordinary ticks include the new staggered regional supply slot. The bucket saturated on most transitions. On the eight and five uncapped transitions respectively, allocation minus bucket delta exceeded timed loop CPU by 4.50 and 3.39 on average. The wrapper, serialization and engine charges occur outside the loop. No pixel API was available.

The blocked source produced at tick 3 in both. The final saves at ticks 1,474 and 1,472 showed identical local replacements born by 1,300 and still present (24 miners, 57 haulers, 67 workers). The two fewer completed births were generalists. The construction difference of 425 (0.87%) changed sign during the run. At tick 600 the candidate was 470 ahead and by tick 900 it was 588 behind. Both continued building, with higher final controller progress on the topic. The 82 fewer import units coexisted with higher local transfers and remote unloads. The accounting streams overlap and must not be summed. This is a timing and workload comparison. It cannot prove the cause of small divergences.

Both worlds responded to the attack injected after tick 900 with a resolved hit by 902. The second raid after 1,000 recorded two unaffordable decisions, eight tower-sufficient ticks and 25 clearance checks in each. Both recorded 38 attack events. Maximum scout age was 1,500. GCL blocked claims throughout, so the run exercises ranking without proving a successful acquisition.

### Regression and production gates

`npm run validate` passed 762 tests and two deterministic fixtures in isolated processes. The new scheduling tests vary only configuration, exercise overlapping periods, serialized resets, low bucket, overdue queues, current cash and damage, route prices, lost workers, same-tick births, spawn destruction, mission changes, bid receipts and bounded timing. The existing 999/1,000 energy test now checks both values on the donor's configured relief turn. Its funding expectations are unchanged. Replay output includes the new scheduler state.

Keep #148 open. After a separately authorized deployment, compare at least 1,500 contiguous saved samples per revision under similar ownership and incident exposure. Use the [prior read-only plan](2026-12-25-cpu.md#read-only-production-verification-after-separate-authorization). Verify actual mine and supply flows, replacement gaps, maximum wait and bucket saturation. Separate voluntary profiling from ordinary measurements. Recheck passage behavior and prioritize movement, worker decisions and envelope work if the official goal is missed.
