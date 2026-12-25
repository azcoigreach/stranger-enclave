# Local mining access and replacement (#139)

## Production evidence and reproduction

The operator's shard0 observations on v0.2.124 at ticks 79,959,562, 79,959,565 and 79,959,567 show E44S18 with a full source at (9,29), an empty hauler at (10,30) and its miner at (11,29). All six haulers were waiting. The operator reported only 702 controller progress over about 7,074 ticks. These are historical observations. No live changes or post-deployment measurements were made.

On dev `960bdc8` including #146, the allocation rejected occupied tiles, the unassigned miner was already within its waiting radius and the hauler was already beside the miner. Both execution orders failed the three-tick regression with `WAIT_MINING_SLOT / WAIT_MINER_OUTPUT`. The mock only resolves reciprocal steps and checks the harvest target and return code. The native comparison below checks resolved events separately.

The [deterministic tests](../../tests/mining-access.test.js) also cover fatigue, no spare exit, rejected and unresolved moves, a constrained queue, resets, contested reservations, immobile or protected workers, serving two mines, containers, dropped energy, adjacent collection, regeneration, early and late handoffs, unexpected loss and bootstrap recovery. Existing tests and replay expectations are unchanged.

## Staffing

At 10 energy per tick a 64-tick round trip requires 13 CARRY. The fixture starts at 16 in six bodies of 3, 3, 3, 3, 2 and 2. These sizes and lifetimes are synthetic. The production snapshots establish the aggregate and count but cannot establish each purchase's cause. There is no input from blocked ticks or empty pickup waits into the CARRY target. The four-WORK miner is slot-limited to 8 energy per tick until replacement.

The original replacement test excluded two three-pair haulers with 140 ticks left on a 30-step route. It used 150 travel ticks for a slow miner, plus 18 spawn ticks and 10 margin. That left 10 viable CARRY and requested three more. With 30 empty travel ticks both remain viable. At 30 life remaining the same three-pair replacement is still requested. Total staffing includes pending and aging bodies, so overlap can still exceed the viable target. No population cap, relief, tower, downgrade or growth-policy change was made.

## Private comparison

Use the [reproduction commands](../TESTING.md#local-mining-access-139). The launcher ran stock engine 4.3.0, driver 5.3.0 and Node 24.14.0 with no mods, CPU limit 300, a fresh database per run and the complete bot loop. The blocked seed uses the reported source geometry, RCL3, five extensions, 550 initial energy, six consumer WORK and staggered lifetimes. Other terrain, spawn and controller positions are synthetic. The control adds a second source and starts two working five-WORK miners in open terrain. Both have no neighbors, imports or relief deliveries. No post-start interventions beyond the VM restart observed at tick 401.

Each run records tick 1 through 3,501 for 3,500 resolved intervals. The opposite name order also ran 65 samples. Both orders show a swap on tick 1, the assigned miner on the station on tick 2 and its eight-energy harvest event on tick 3. The first delivery arrived on tick 39 in the long run.

| 3,500 resolved ticks | Blocked dev | Blocked fix | Healthy dev | Healthy fix |
|---|---:|---:|---:|---:|
| Energy harvested | 15,430 | 33,664 | 70,270 | 70,270 |
| Completed cycles fully consumed / observed | 4/8 | 7/11 | 22/22 | 22/22 |
| Energy transferred by local haulers | 12,333 | 29,243 | 58,366 | 58,904 |
| Hauler obstruction ticks | 1,049 | 1 | 0 | 0 |
| First harvest event | 1,085 | 3 | 2 | 2 |
| First hauler delivery | 2,090 | 39 | 36 | 35 |
| Controller gain | 821 | 1,582 | 22,965 | 23,630 |
| Build progress | 7,555 | 18,619 | 20,000 | 20,000 |
| Completed tower / extensions | 1 / 0 | 1 / 4 | 1 / 5 | 1 / 5 |
| Hauler ticks loaded / waiting for output (%) | 19.99 / 68.50 | 27.64 / 57.76 | 44.58 / 34.75 | 46.25 / 32.32 |
| Spawn energy | 4,900 | 8,050 | 13,750 | 13,750 |
| Miner / hauler purchases | 1,100 / 1,400 | 1,650 / 2,600 | 2,750 / 4,200 | 2,750 / 4,200 |
| Generalist purchases | 2,400 | 3,800 | 6,800 | 6,800 |
| Bot CPU mean / p95 | 1.779 / 3.239 | 2.255 / 3.251 | 4.490 / 6.073 | 4.194 / 5.775 |
| Serialized Memory characters at end / peak | 25,203 / 25,696 | 25,109 / 25,946 | 27,975 / 29,976 | 28,734 / 30,157 |

In the first 1,500 ticks the blocked baseline harvested 550 through bootstrap, delivered zero by hauler, built nothing and gained 200 controller progress. The fix harvested 13,684, delivered 11,511, built 6,192 and gained 572. The baseline blocker expired at tick 1,050. Only then could bootstrap recover the economy. The dedicated miner first reached the station on tick 2,069. With the fix the initial miner never lost the tile to a carrier. The next three miners each took over after one vacant tick. A preliminary run showed an 11-tick gap when the replacement waited across the source from the station. Late staging beside the incumbent cut that gap to one tick while preserving a second collection approach.

The first locally financed 550-energy replacement miner appeared at tick 476 instead of 1,981. This is the self-funding checkpoint after initial spending exhausted the ability to purchase that body. The new miners harvested and the room kept funding replacements. The tower finished at 1,013 instead of 3,030. Most development initially went to construction and spawn replenishment. The baseline's lower spending reflected extended starvation. No donor or market income contributed.

A fully staffed owned source yields 3,000 per 300 ticks. Against 35,000 nominal energy the fix harvested 96.18% and dev 44.09%. The fixed deficit of 1,336 consists of 648 ticks at eight instead of ten, one recovery tick and three handoff ticks. At two sources both builds harvested 30,000 over the first five cycles and all 66,000 in the first eleven complete cycles. Overlapping miners collected an extra 270 above the linear estimate in the final partial cycle. The CARRY peak fell from 34 to 28 in the healthy comparison with the same total replacement cost.

## Interpretation and limits

The observer counts completed harvest, transfer and build events, live carrier ticks with cargo or waiting, and actual spawned bodies by role. A single-slot obstruction counts every tick a hauler physically occupied it, including after miner death. With multiple slots the checker counts haulers on an assigned miner position. The report's narrower `blockedTicks` counter measures occupation with an adjacent assignee and available energy. CPU covers the bot loop before observation logging. Memory includes all colony state. The healthy run ended 759 characters larger. The blocked fix used more CPU while actively working.

Control delivery varied. At 1,500 ticks healthy delivery was 26,360 on dev and 25,989 with the fix. By 3,500 ticks the fix was 538 higher. A repeat unchanged dev control delivered 57,780 with identical harvest. Small delivery and CPU differences may reflect run-to-run variation. No live throughput claim follows from these worlds. The bot cannot force an immobile, hostile or unmanaged occupant to yield. Existing defensive holds and temporary fatigue take precedence. The change is additive to schema 2 and requires no reset or recycling.

## PR #147 review follow-up

Both findings reproduced on `6967ad3`. A hand-built plan without `haulTravel` treated a live carrier with 29 ticks left as expired. The fix uses the original travel value of 12, keeping that carrier viable through 29 and replacing it at 28. An explicit zero still overrides the fallback. Normal generated plans already supplied the new field.

With eight energy beside a 50-energy pile, the old filter could exclude both jobs on behalf of one adjacent hauler. The new tests require one reservation per job in both carrier orders, repeat the smaller job with a container, and verify that a failed pickup releases only its own share. In a stock comparison, adding an empty CARRY/MOVE hauler named `far` at (39,27) and drops of 8 at (42,28) and 50 at (43,27) to the default seed changed its first task from storage withdrawal to pickup. The adjacent carrier had 50 energy on tick 2. The separate split-miner fixture still filled from 155 to 300 by tick 3.

The review build passed 737 tests and deterministic replay. Fresh 3,500-tick blocked and healthy worlds passed the same checker against the original dev controls, including the separate reverse-order test. The blocked run harvested 33,664 and delivered 29,492, with one obstruction tick, 1,742 controller gain, 18,654 build progress, 8,050 spawn energy, 2.225 mean CPU and 25,107 final Memory characters. The healthy run harvested 70,270 and delivered 59,075 with no blocked station, 23,418 controller gain, 20,000 build progress, 13,750 spawn energy, 4.192 mean CPU and 28,772 final characters.

## Replacement access review

On `23afa9a` the adjacent swap already reserved the destination once and issued both steps. A targeted test instruments the reservation in the isolated VM and verifies ownership and both directions. The second reservation only runs on an intermediate approach step.

Three regressions failed on that revision when a hauler, visiting creep or power creep occupied one of two entrances. The revised staging check counts all visible occupants and local workers. Each case now keeps the last entrance clear and resumes staging when the occupant leaves across a global reset.

A separate 50-tick stock test limited access to (11,29) and (11,30), placed a collector at (11,30), the outgoing miner at (10,30) through tick 15 and a five-WORK replacement at (11,27). The reviewed build occupied the last entrance at tick 7. With the fix the replacement stayed back until the incumbent expired. This preserved access at the cost of 11 idle harvest ticks instead of one in this constrained layout. The next harvest event appeared at tick 28.

The 741-test suite and deterministic replay passed. In fresh 3,500-tick standard worlds, the blocked case harvested 33,664 and delivered 29,492 with one obstruction tick. The healthy case harvested 70,270 and delivered 58,730 with no obstruction. Both role orders still reached the station on tick 2 and confirmed harvest on tick 3.
