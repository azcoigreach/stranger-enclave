# Expansion economy baseline for #108 and #109

The comparison used stock engine 4.3.0, 300 CPU, a five-millisecond minimum tick and separate launcher databases for each run. The reference was the #107 merge `7c8eb24` (v0.2.107). The reporting build was `785f391` (v0.2.117). Ticks 1–4,500 cover three creep lifetimes. The three-room fixture started at RCL 6/6/3. The eleven-room fixture reproduced the owned footprint, source counts and RCL mix recorded on shard0 at 79,911,761. The seeds included one operating ordinary mine. The ownership footprint is historical and the private terrain, infrastructure and starting workforce are synthetic.

Both builds used the same starting entities, stores, terrain and user Memory. The launcher requested a global reset after tick 600 and inserted a ten-tick hostile after tick 900. All four runs observed the second runtime generation by 625, the interrupted mine by 925 and subsequent deliveries after fresh route clearance. No bot alerts were recorded. CPU figures are private-engine observations subject to host load and optional-work scheduling.

## Matched scenarios

The independent fixture meter samples whole-loop CPU and occupied spawn slots every tick. Mine net here deducts newly spawned crew and the 1,550 energy spent on the two bodies already working at tick 1.

| Rooms | Build | Mean / peak CPU | Busy spawn fraction | Seed mine deliveries | New mine crew costs | Mine net incl. seed | Controllers advanced¹ |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 0.2.107 | 8.86 / 40.55 | 14.1% | 20,025 | 12,200 | 6,275 | 3/3 |
| 3 | 0.2.117 | 9.58 / 70.71 | 15.5% | 20,003 | 12,200 | 6,253 | 3/3 |
| 11 | 0.2.107 | 27.60 / 183.63 | 10.3% | 17,409 | 7,500 | 8,359 | 11/11 |
| 11 | 0.2.117 | 28.25 / 141.48 | 10.3% | 17,055 | 8,800 | 6,705 | 11/11 |

¹ Compared the (RCL, progress) pair at ticks 25 and 4,500. CPU, path choices and room outcomes varied between engine runs. On identical deterministic inputs, the two builds produced matching spawn and worker intents, colony decisions and operational Memory across all 13 replay ticks.

## Eleven-room observations

Block totals include all ordinary remote routes. Net remote energy charges crew and reservation purchases in the observation window. CPU per 1,000 is the estimate for dedicated remote miner and hauler turns. Active routes are counted on the final tick. Productive routes had at least one settled delivery in the window.

| Ticks | Production | Operating surplus incl. transfers | Storage change | Active / productive routes | Remote net/tick | Spawn ticks/1,000 delivered | Crew CPU/1,000 delivered |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1–1,500 | 98,625 | -75,661 | -148,036 | 1 / 1 | 1.24 | 13.49 | 109.00 |
| 1,501–3,000 | 140,709 | -22,559 | 16,665 | 2 / 2 | 0.53 | 31.23 | 100.08 |
| 3,001–4,500 | 199,070 | 41,991 | 22,129 | 2 / 2 | 8.97 | 11.13 | 82.70 |

| Ticks | Ordinary / regional ticks | Ordinary mean / peak CPU | Regional mean / peak CPU | Ordinary / regional busy spawns | Bucket start → end (min) | Retained observation bytes² |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1–1,500 | 1,455 / 45 | 26.77 / 141.48 | 29.03 / 51.20 | 7.0% / 7.5% | 0 → 10,000 (0) | 9,733 |
| 1,501–3,000 | 1,455 / 45 | 27.67 / 45.29 | 29.19 / 35.68 | 11.2% / 10.9% | 10,000 → 10,000 (10,000) | 16,065 |
| 3,001–4,500 | 1,455 / 45 | 30.14 / 49.22 | 32.11 / 42.87 | 12.8% / 12.9% | 10,000 → 10,000 (10,000) | 16,330 |

² Serialized JSON size at each window end. No per-tick history is retained in the observation ledger. Across the eleven-room run, terminal energy shipments totaled 81,172 at each endpoint and ground shipments totaled 1,285 at each endpoint. Both cancel in the block surplus. The scenario checker also reconciled all occupied spawn ticks to the independent meter and all seeded mine deliveries to the operation's original counter.

In a separate 1,300-tick purchase run, 4,942 energy settled for 444,780 credits. The buyer paid 163 energy in transport fees. The receipt appeared under purchases and local production contained only harvested energy. Deterministic regressions cover shared reservations, an active mine with zero delivery, one-sided transaction history, listing charges, bucket attribution and mid-spawn window boundaries.

The reproducible commands and fixture assumptions are in the [testing guide](../TESTING.md#expansion-economy-baseline-108-109).

## Review investigation of the 19.8% mine net difference

The two archived eleven-room runs used the same pre-existing operation counters and the same 1,550-energy allowance for seeded bodies. The 1,654 difference between 8,359 and 6,705 breaks down into **354 fewer delivered energy** and **1,300 additional energy for one reserver**. The #117 windows sum to 17,055 delivered, 4,900 for miners and haulers, and 3,900 for reservers. That independently reconciles to the operation’s 17,055 delivered and 8,800 accepted spawn spending. The four reporting corrections do not enter the fixture’s net formula.

The original #117 world accepted `reserver-W7N6-3848-221` at tick 3,848. The #107 world also requested a replacement. Its saved colony record at tick 4,408 showed `WAITING_FOR_1300_ENERGY_reserver` with 718 energy available, and the original operation recorded no third reserver by tick 4,500. Deliveries had already diverged by the tick 575 sample, before the runtime reset or hostile interruption.

Two fresh 4,500-tick runs of the identical #107 code and seed finished at 5,605 and 8,595 net energy. This 2,990-energy spread exceeds the original 1,654 gap. The first repeat paid for two reservers. The second paid for a third at tick 3,661 with 71 reservation ticks remaining. A repeat of the original #117 code paid for two. This reproduces the purchase variation on unchanged policy and places both original outcomes inside the same-build range. These individual runs establish run-to-run variability for this fixture. They do not estimate a population mean or isolate a particular scheduler or pathfinding choice.

| Eleven-room run, ticks 1–4,500 | Delivered | New crew cost | Net after seeded bodies |
| --- | ---: | ---: | ---: |
| #107 repeat A | 14,655 | 7,500 | 5,605 |
| #107 repeat B | 19,245 | 9,100 | 8,595 |
| #107 input capture | 17,055 | 8,800 | 6,705 |
| Original #117 repeat | 15,855 | 7,500 | 6,805 |
| Corrected #117 repeat | 16,500 | 7,500 | 7,450 |

The corrected report reconciled all three windows to 4,900 energy for miners and haulers and 2,600 for reservers. A separate 1,200-tick market run settled 1,800 hydrogen for 360,000 credits, charged 60 energy in fees, and reported zero energy sold. Each run observed a global reset.

A third run of unchanged #107 reproduced the original #117 mine’s delivered energy, cumulative spawn spending, route status, delivery rate and incident status at **all 180 samples**. It accepted the same 1,300-energy reserver at tick 3,848, with zero reservation ticks remaining. Accepted purchases, route interruptions and the finite measurement horizon explain the observed net difference. The result is reproducible through simulation variance alone.

The stock runtime supplied **26 complete tick inputs** from that #107 run, including every one of the nine seed-mine purchases, the reset, the interruption and the 1,500/1,501 boundary. On each input, #107, original #117 and corrected #117 produced identical native intents and operational Memory in separate fresh isolates. At a fixed reading of 10 CPU they produced the same 17 spawn intents, including all nine mine purchases and the replacement at 3,848. At a fixed reading of 220 CPU they produced the same eight spawn intents, all for other work. This exercise controls CPU headroom at the decision points. The independent stock-engine runs retain real timing. See the [capture and replay procedure](../TESTING.md#expansion-economy-baseline-108-109).
