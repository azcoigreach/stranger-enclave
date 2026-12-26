# Owned-room defense under sustained attack

[Issue #151](https://github.com/azcoigreach/stranger-enclave/issues/151) · [Reproduction](../TESTING.md#coordinated-owned-room-defense-151) · [CPU controls](../CPU_TUNING.md#owned-room-defense-151)

## Incident and reproduction

The supplied Stranger shard0 observations cover E42S19 from tick 79,980,703 through 79,981,162. The RCL6 colony held 102,198 energy in storage, but the towers held 241 and zero. A 5,000-hit attacker stood beside the first tower. Its 25-HEAL partner stood 16 tiles away. Five neighboring pools held 1,650–2,300 energy while the local spawn produced a hauler. The incident had no assignments, no accepted bodies and no spending after 459 ticks. These are historical observations. No live account was accessed.

On unchanged dev `dca71c81e72e40e7190d67dea0aab176a5bb41fa` (0.2.150), the deterministic test replayed both timestamps and failed with `hold / NO_AFFORDABLE_COUNTER`, an empty roster and a tower attack on the healer. The distributor test independently chose the 241-energy tower first. The tests supply observations and capture intents. They do not simulate the intervening 459 ticks.

The old fast rejection called `bodyFor` before examining routes. It excluded melee against ranged hostiles and required each ranged fighter to exceed all 300 healing, even though 20 ranged parts could supply only 200. A single request, first-sponsor break, pending shortcut and execution-time solo survival check also prevented teamwork. Tower estimates assumed maximum falloff and target selection put healing first. The carrier queue grouped both towers below 500 in structure order. A source hauler could keep collecting at its source while an empty tower waited. The snapshots alone cannot identify which workers or paths caused the live gap.

## Evidence by layer

- `npm run validate` passed syntax and import checks for 83 modules, strict type checking, 790 tests and deterministic replay. Both fixtures produced identical traces across two isolated processes with different time zones, ordering and reset behavior. The replay digest was `f659c4651b04d5e2f07ce895a5f6c09dc60cc469b81989ffd7fc4468bf5ee998`.
- The optional engine 4.3.0 processor check passed seven scenarios on Node 22.22.1. The previous tool failed on both revisions because the first-spawn guard was represented by a weaponless bootstrap body. The mock now carries the requested body, and the tower observation matches the simulated maximum range. Without the guard the site was lost at tick 4. With the guard the spawn completed at tick 8. This check uses controlled positions and paths.
- The whole-world comparison uses the same topic fixture for dev and game revision `603903887cf2708bdf36363c18284a62a9fd033f`. The table records the initial comparison. The review follow-up below measures the later game changes separately. Each run starts with a fresh stock Steam server database, engine 4.3.0, bundled Node 24.14.0, no gameplay mods, 13 seeded colonies, five mines, 260 CPU and 9,000 bucket. The seed uses zero GCL progress and an accelerated owned count. Every run has a forced VM restart after tick 30 and a cold sample at 31. The fixture uses the local launcher storage socket. The HTTP backend repeatedly restarted because a Steam client was unavailable. Engine runner, processors and storage continued. No player input, live deployment or state migration was used.

## Native combat outcomes

The scripted opponent is a second private account. It stays in place, dismantles or shoots nearby assets, fires at nearby ranged defenders and heals an adjacent damaged partner or itself. It reproduces the relevant weapon and healing interactions without copying NPC AI. The target is W8N6 in the synthetic map, with a spawning hauler. The raid uses the incident bodies, tower positions, energy stores and separation. The surrounding rooms, workforce and layout come from the CPU workload. The pair variant starts without a tower, with a 10-damage ranged attacker in reach of the spawn and a 120-healing adjacent medic. Each hostile has 2,000 hits in that variant. The peaceful control uses the raid economy without hostiles.

Ticks below are the first observed post-resolution states. Planning and accepted spawn intents are recorded in their issue tick. Damage sums attack events on initial assets, before repairs. A dry tower-tick is one extant tower below ten energy with enemies present.

| Outcome | Raid dev | Raid fix | Pair dev | Pair fix |
| --- | ---: | ---: | ---: | ---: |
| First assessment | 1 | 1 | 1 | 1 |
| First resolved tower fire | 2 | 2 | — | — |
| First net hostile damage | none | 2 | none | 111 |
| Empty tower first funded | 20 | 13 | — | — |
| Dry tower-ticks / all towers dry | 19 / 5 | 12 / 0 | — | — |
| First accepted defender requests | none | none | none | 1 |
| Arrival in incident room | — | — | — | 90, 92 |
| Attacker removed | expired 1,041 | killed 10 | expired 1,041 | killed 144 |
| Medic removed | expired 1,041 | killed 40 | expired 1,041 | killed 171 |
| Damage to assets | 3,000 | 1,830 | 5,000 | 1,090 |
| Destroyed | tower at 15 | none | spawn at 501 | none |
| Tower attack energy | 10,340 | 660 | 0 | 0 |
| Defender energy | 0 | 0 | 0 | 3,900 |

In the raid, dev spent the first volley on a healer restoring the entire 300 damage. The fix dealt 600 to the exposed attacker. At tick 13 the baseline had delivered nine to the partly funded tower. The fix had also delivered 250 to the empty one. The raid cleared its armed-threat timer at tick 35 while towers finished the unarmed healer.

In the pair, W9N6 and W9N5 each accepted a body on the first tick. Resolved shots of 110 and 70 exceeded 120 healing together. Neither fighter could do so alone. In an early trial, the two defenders left at the usual clearance deadline with the medic still alive. It recovered. The final policy permits an extra bounded finishing window for local responders with a wounded medic present. Both defenders returned to reserve after the kill. No additional fighter was purchased.

## Native performance and continuity

| Scenario / revision | Mean / p95 / peak CPU | Above 150 | Harvest | Carrier transfers | Controller progress | End / peak Memory chars |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Raid dev | 86.23 / 104.19 / 160.74 | 4 | 389,700 | 557,699 | 145,127 | 635,425 / 635,425 |
| Raid fix | 91.21 / 119.73 / 290.31 | 23 | 389,770 | 548,084 | 140,731 | 637,298 / 637,298 |
| Pair dev | 86.47 / 105.48 / 197.92 | 6 | 382,810 | 537,617 | 148,811 | 631,139 / 631,139 |
| Pair fix | 91.87 / 120.51 / 247.35 | 25 | 389,770 | 547,796 | 138,475 | 638,539 / 638,539 |
| Quiet dev | 87.26 / 108.20 / 214.61 | 5 | 389,770 | 549,327 | 143,170 | 636,969 / 636,969 |
| Quiet fix | 91.09 / 119.25 / 239.16 | 29 | 389,750 | 546,068 | 143,643 | 638,078 / 638,566 |

All six runs recorded 1,500 consecutive samples, no bot alerts and bucket start / minimum / finish of 9,000 / 9,000 / 10,000. Mean CPU stayed below 92 against the 150 target but rose 3.83–5.40, including a rise in the peaceful control. Peaks and over-budget ticks also increased. Raid transfers fell 1.7% and controller progress fell 3.0%. In the pair, harvest rose 1.8% and transfers rose 1.9%, while controller progress fell 6.9%. Monitor civilian throughput and controller growth during sustained combat.

The table includes cold and periodic ticks. CPU times the bot loop excluding the observer, engine serialization and external polling. Each scenario ran in a fresh world, with multiple launchers sharing the host. CPU variation, optional-work timing and different economic decisions limit attribution. Peak raid CPU occurred at tick 810, after the engagement. The quiet pair also differed by 20 harvested energy, 3,259 transferred and 473 progress. Total serialized Memory at the end grew by 1,873, 7,400 and 1,109 characters for raid, pair and quiet respectively. The totals include economic state and diverging rosters. The incident retains no tick history.

Harvest and carrier transfers are summed from owned-room events. Transfers include repeated moves through storage and other destinations, so they are a throughput measure. Controller progress is the change in total owned progress. Casualties count defenders lost and deaths among creeps the scripted raider actually damaged. Ordinary age-outs are excluded. The first funding of the baseline's second tower came after destruction of the first. No tower was present during combat in either pair run. A tower was constructed later on the candidate.

## PR #152 review follow-up

Three deterministic regressions failed on reviewed commit `dc1c7e4`. It excluded an existing medic with two archers, ignored 150 tower damage at range 20 for a melee intercept, and gave an empty tower a one-tick window. The revised code also tests switching patients after a reset, closing a gap between staged fighters, simultaneous melee retaliation, partial fuel, next-tick funding, tower destruction and support expiring on arrival.

The next two comparisons use 150 ticks per revision in the same private engine, with the pair scenario's enemies and a reset after tick 30. The trio starts with two 70-damage archers and a 12-healing medic. The falloff scenario starts with a 12-ATTACK fighter and a range-20 tower holding 500 energy.

| Scenario | Defender spawn energy | Raider / medic removal tick | Damage to assets |
| --- | ---: | --- | ---: |
| Trio, reviewed | 2,900 | Both alive at 150 | 1,470 |
| Trio, revised | 0 | 95 / 141 | 0 |
| Falloff, reviewed | 3,900 | 64 / 114 | 630 |
| Falloff, revised | 0 | 40 / 90 | 390 |

All four simultaneous runs completed without bot alerts or defender losses. Mean / p95 CPU changed from 98.99 / 142.70 to 95.84 / 151.15 for the trio and from 90.74 / 131.14 to 90.42 / 139.86 for falloff. The short windows and shared host limit comparisons.

In a separate 165-tick run, moving the second archer from (25,22) to (19,22) forced it to assemble with the medic. The squad cleared the enemies at 103 and 149 without purchases or asset damage. A 200-tick rerun of the original towerless pair still spent 3,900 and cleared at 144 and 171. These short runs test combat outcomes against stationary opponents. Use the longer runs above for economic context.

Two further deterministic regressions failed on `a691a20`. Editing a returned defense report changed live Memory, and a busy distributor increased an existing tower reservation from 10 to 60 energy. The console now copies the complete report on demand. The tests mutate nested incident and hostile fields before and after a reset. They also check that rejected moves and transfers leave existing reservations intact, so another distributor can still supply the emptier tower. An accepted move or transfer reserves the delivery.

## Review and operations

- The planner remains restricted to the saved block and owned objectives. Remote escort and campaign approval rules remain separate. The normal spawn arbiter owns all intents. Only successful defender intents enter spending and the roster. Two accepted spawns exhaust the incident even if one dies. Death before arrival, interrupted supply, rejected spawns, simultaneous rooms, low funding, disarmament, infeasible fights and blocked exits are covered by deterministic tests.
- Temporary carrier turns stop each tick unless renewed. Incoming cargo reserves space only. Adjacent accepted transfers can contribute starting next tick. Real stores replace estimates immediately. Recovery spawning gets priority once low towers have ten shots covered. In-flight transfers can still fail, and congested rooms can run dry.
- Estimates use current geometry, visible active parts and a bounded selection of builds and sponsors. Changing opponents, obstructions, healer positioning, traffic and losses can invalidate them. A short list can delay a more distant combination. These fixtures do not demonstrate every possible squad, official CPU, or behavior against moving boosted attackers.
- After a separately authorized rollout of the complete module set, inspect `defenseReport()` or `defenseReport('E42S19')`. Compare `duration`, `focus.id`, `focus.heal`, `focus.fire`, `focus.kill` and each tower's `shots` and `incoming` against resolved hits and energy. A null kill estimate means the tower bank alone cannot finish that target. Inspect requests, rejected sponsors, responders, remaining ETAs, body costs, losses and clearance. Investigate repeated `NO_ROUTE`, `SEARCH_LIMIT`, `PROTECT_ASSETS`, dry towers or stalled arrivals.
- Monitor at least 1,500 consecutive production ticks covering quiet and incident windows. Check CPU mean/p95/peak, bucket trend, deferred work, storage, miner and hauler replacements, deliveries and controller progress. Use existing observations and read-only reports. Profiling is optional and remains off by default. Human review and deployment are separate.
