# Mine investment and reserve recovery

## Production baseline

The read-only `Stranger/default/shard0` reports at tick 79,921,712 identified eleven owned rooms running v0.2.118. The CPU bucket was 10,000. The regional report showed 172.72 energy/tick of production, 495.73 of theoretical demand, and 6.81 of export commitments. Each room had 270 ticks of recent observations and reported `OBSERVE`. These figures describe the post-deployment snapshot. They do not establish a sustainable regional balance.

| Colony | RCL | Stored | Protected floor | Strategic target | Growth balance/tick | Existing mines | Desired / affordable sources |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| E41S15 | 2 | — | — | — | −5.35 | 0 | 0 / 0 |
| E41S16 | 4 | — | — | — | +2.86 | 1 | 7 / 1 |
| E41S17 | 4 | 35,651 | 28,650 | 75,000 | −2.00 | 0 | 0 / 0 |
| E41S18 | 4 | 22,510 | 20,000 | 75,000 | +0.36 | 0 | 0 / 0 |
| E41S19 | 4 | 61,124 | 20,000 | 75,003 | +1.87 | 0 | 0 / 0 |
| E42S17 | 3 | — | — | — | +6.72 | 0 | 0 / 0 |
| E42S18 | 6 | 105,406 | 100,000 | 250,000 | −1.77 | 0 | 0 / 0 |
| E42S19 | 6 | 106,550 | 100,000 | 289,253 | −1.44 | 1 | 19 / 1 |
| E43S18 | 6 | 130,936 | 100,000 | 300,000 | −2.21 | 1 | 15 / 1 |
| E44S18 | 2 | — | — | — | −3.97 | 0 | 0 / 0 |
| E47S19 | 4 | 22,493 | 20,000 | 75,000 | +11.44 | 1 | 13 / 1 |

The separate production Memory read ended at tick 79,921,710. It showed a claim in support, 8,650 reserved in E41S17, a 1,200 forwarding reserve in E43S18, a campaign in survey and market state `BID_WITHDRAWN`. Game modules, live Memory and world state were accessed read-only.

## Root cause and economic model

At RCL6 with 100,000 stored and a 250,000 target, v0.2.118 included 30 energy/tick for saving in its operational demand. A later mine had to clear a blanket 2,000-energy gate and then finance a miner, full fleet and reserver. Admission earmarked no cash. The spawn coordinator could ask for the entire bill again after part of the crew was paid.

The candidate preserves the theoretical figure and uses a full lifetime of settled observations for its sustainable rate. Net operating surplus equals local harvest plus delivered remote energy plus recurring internal receipts, less resolved spending and the larger of settled or committed exports. Spawn expenditure already includes remote mining and reservation. Purchases contribute zero recurring income. A two-window minimum limits the contribution of intermittent inbound loads. Storage trend is measured separately. Positive surplus funds at most the configured savings rate. The ETA divides the remaining strategic and committed cash gap by sustainable saving. For a gap of 1,000 and a measured surplus of 10 per tick, the ETA is 100 ticks even though the desired savings term is only 0.2 per tick. Insufficient evidence and a structural deficit have separate reason codes and null ETAs.

The cash floor includes the unchanged RCL/operating floor and remaining claim/campaign obligations. Bridge, forwarding, scheduled industry, existing productive replacements and the next approved source each have an owner. Queued industry cost includes its construction backlog. A funded project's current site progress and its queued total overlap. Startup consumes the remaining liquid cash after senior commitments and competing pickups. The quote uses viable existing crew, the proposed spawn bodies and one outstanding room reservation. Net yield subtracts travel-adjusted replacements, with comparable settled deliveries capping forecast gross yield. The payback estimate includes serial spawn time, one round trip and crew cost divided by net yield. The default ceiling of two creep lifetimes retains profitable longer routes while bounding capital exposure.

`STARTUP_SHORTFALL` gives the outstanding cost, available funds, gap and ETA. `FUNDED` releases only the accepted body cost. A pending body remains represented through the tick before it appears in the roster. `ROUTE_INTERRUPTED` pauses the same commitment. A permanently failed route, ownership change or stalled startup releases it. A productive route continues through temporary interruptions. Full or partial cash held, actual body expenditure and settled delivery are distinct quantities.

## Validation design

All stock worlds used engine 4.3.0 with the same launcher seed and CPU limit. The eleven-room fixture preserves the established footprint. The recovering RCL4 colony starts with local crews and a newly surveyed, unstaffed adjacent mine. The control removes that source while preserving the home and its initial stocks. Independent baseline and candidate runs cover both a funded case and a tight case. All cases include a global reset and a short hostile incursion. Comparison units are energy unless stated otherwise.

The fixtures measure raw harvest from visible remote source events and count delivered energy using resolved home receipts. Crew spending includes actual replacement bodies. Regional net includes local and delivered remote production, settled spending and boundary flows. Transfers within the region cancel. Busy time counts occupied spawn-ticks. CPU is the whole-bot mean measured before fixture queries. Serialized bytes are for bot Memory. The frontier fixture measures storage minimum on every tick. The footprint reports the minimum aggregate of its six storage balances in 25-tick samples.

## Eleven-room results over 4,500 ticks

The baseline is the v0.2.118 merge `153265a`. The candidate runtime is v0.2.119 at `80e5905`. Both use the same non-code seed collections, scenario wrapper and intervention hook. The native engine loaded all 75 candidate modules.

| Run | Local harvest | Remote harvest | Delivered | Remote bodies | Remote net | Regional net | Productive sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| v0.2.118 | 400,986 | 35,030 | 27,588 | 15,550 | 12,038 | -56,364 | 2 |
| v0.2.119 A | 401,928 | 36,220 | 28,197 | 16,300 | 11,897 | -51,252 | 2 |
| v0.2.119 B | 401,546 | 36,720 | 28,842 | 16,300 | 12,542 | -53,877 | 2 |

| Run | Upgrade energy | Construction progress | RCL progress | End structures | Ground / terminal sent | Purchases / fees |
| --- | --- | --- | --- | --- | --- | --- |
| v0.2.118 | 103,772 | 250,398 | 11/11 rooms | 156 | 2,054 / 78,460 | 0 / 2,603 |
| v0.2.119 A | 99,395 | 253,240 | 11/11 rooms | 157 | 1,680 / 78,376 | 0 / 2,601 |
| v0.2.119 B | 100,189 | 252,524 | 11/11 rooms | 156 | 1,237 / 78,471 | 0 / 2,605 |

| Run | Mean CPU | Spawn busy | Bucket min / end | Bot bytes at 25 / 4,500 | Minimum sampled bank | Bank at 1,500 / 3,000 / 4,500 |
| --- | --- | --- | --- | --- | --- | --- |
| v0.2.118 | 43.09 | 10.30% | 0 / 10,000 | 44,180 / 224,093 | 454,101 | 493,986 → 515,742 → 528,083 |
| v0.2.119 A | 35.27 | 10.11% | 0 / 10,000 | 45,994 / 226,793 | 453,382 | 494,089 → 512,843 → 535,196 |
| v0.2.119 B | 34.85 | 10.39% | 0 / 10,000 | 45,994 / 226,607 | 449,016 | 493,530 → 507,345 → 530,283 |

The three independent v0.2.118 runs produced 12,038, 13,348, 12,542 net remote energy. The two final candidate runs produced 11,897, 12,542. These are separate stock simulations. Spawn timing and pathfinding can differ, and concurrent launcher load affects wall-clock CPU. The sample supports a fixture comparison but cannot establish a shard-wide performance gain. The footprint starts two rooms with storage near or below their protected floors. An aggregate minimum does not show that every individual colony recovered.

The launcher started with an empty CPU bucket. All three instrumented footprint runs reached 10,000 in the first window and held a minimum of 10,000 in each later window. All eleven controllers gained progress. Candidate A finished at the initial controller levels.

Relative to the instrumented baseline, mean CPU changed by -7.82 and -8.24 across the two candidate repeats. End-of-run bot Memory changed by +2,700 and +2,514 bytes. These totals include evolving colony state as well as the new bounded funding records.

## Recovering frontier over 6,000 ticks

| Starting case | First spend | First delivery | Payback tick | Actual spend by payback | Remote harvest | Delivered | All remote bodies | Remote net |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 24,500 baseline | 522 | 638 | 1,072 | 2,650 | 35,190 | 31,046 | 10,550 | 20,496 |
| 24,500 candidate | 822 | 938 | 1,372 | 2,650 | 32,160 | 28,287 | 10,550 | 17,737 |
| 21,500 baseline | 522 | 638 | 1,072 | 2,650 | 35,200 | 30,987 | 10,550 | 20,437 |
| 21,500 candidate | 922 | 1,038 | 1,472 | 2,650 | 31,160 | 27,396 | 10,550 | 16,846 |
| 24,500 control | — | — | — | — | 0 | 0 | 0 | 0 |

| Starting case | Local harvest | Regional net | Minimum bank | Bank at 1,500 / 3,000 / 4,500 / 6,000 | Upgrade / build energy | End structures |
| --- | --- | --- | --- | --- | --- | --- |
| 24,500 baseline | 60,000 | 35,792 | 23,950 | 29,377 → 32,869 → 38,595 → 50,355 | 30,704 / 0 | 25 |
| 24,500 candidate | 60,000 | 37,552 | 23,700 | 28,257 → 30,767 → 35,497 → 46,321 | 28,435 / 0 | 25 |
| 21,500 baseline | 60,000 | 33,011 | 20,950 | 26,377 → 29,326 → 35,499 → 45,692 | 34,076 / 0 | 25 |
| 21,500 candidate | 60,000 | 31,790 | 21,500 | 24,805 → 27,278 → 32,608 → 43,770 | 32,306 / 0 | 25 |
| 24,500 control | 60,000 | 5,372 | 22,221 | 24,800 → 24,417 → 23,121 → 22,296 | 40,628 / 0 | 25 |

| Starting case | Mean CPU | Spawn busy | Bucket min / end | Bot bytes at 25 / 6,000 | Ground / terminal sent | Purchases / fees |
| --- | --- | --- | --- | --- | --- | --- |
| 24,500 baseline | 11.88 | 14.13% | 0 / 10,000 | 16,740 / 25,583 | 0 / 0 | 0 / 0 |
| 24,500 candidate | 7.57 | 12.57% | 0 / 10,000 | 16,968 / 25,873 | 0 / 0 | 0 / 0 |
| 21,500 baseline | 11.78 | 13.45% | 0 / 10,000 | 16,763 / 25,580 | 0 / 0 | 0 / 0 |
| 21,500 candidate | 7.49 | 13.47% | 0 / 10,000 | 16,986 / 25,949 | 0 / 0 | 0 / 0 |
| 24,500 control | 6.86 | 10.02% | 0 / 10,000 | 16,738 / 23,783 | 0 / 0 | 0 / 0 |

The ordinary candidate quoted 2,650 energy at tick 821, with 5,200 available and fully funded. Forecast net was 6.90 per tick and estimated payback was 479 ticks. It paid the full original crew bill by tick 920. Settled deliveries reached cumulative crew expenditure 550 ticks after the first spawn. The 20,000 emergency floor held throughout. The mine was unsafe at tick 1,925. By tick 3,550, it was active again and its settled deliveries had increased.

The tight candidate quoted 2,650 energy at tick 821, with 2,200 available and a 450 gap. Forecast net was 6.90 per tick and estimated payback was 479 ticks. It paid the full original crew bill by tick 1,025. Settled deliveries reached cumulative crew expenditure 550 ticks after the first spawn. The 20,000 emergency floor held throughout. The mine was unsafe at tick 1,925. By tick 3,550, it was active again and its settled deliveries had increased.

The ordinary candidate ended with 24,025 more stored energy than the same candidate with no remote source. The baseline also repaid its mine. Its payback came 300 ticks earlier, and its final bank was 50,355 versus the candidate's 46,321. The control isolates the value of the accessible mine in this seed. The version comparison separately shows the cost of waiting for evidence and funding. Neither result implies faster growth in every colony.

## Accounting and verification

- The full suite passed 489 tests. The deterministic traces matched across process, timezone, insertion order and global reset. Regression failures recorded before corrections reproduced the missing forecast, duplicate capital claims, unpaid legacy startups, excessive payback, candidate switching and a funded claim canceled by a junior request.

- The engine replay used 26 captured inputs per CPU level, including accepted mine purchases, hostile interruption, reset and window rotation. At fixed CPU 10 and 220 the unqueried and queried copies produced identical native intents and identical complete bot Memory. They emitted 21 and 13 spawn intents respectively. The private footprint wrapper independently checked 45 sets of room and regional reports per run.

- A separate migration replay used 26 saved legacy engine inputs at each CPU level. The same candidate produced identical intents and Memory with or without reports on all 52 comparisons.

- Ordinary and tight recoveries each established one new productive source. The verifier reconciled cumulative accepted body costs to the observation ledger, checked all nonoverlapping 1,500-tick windows, internal transfer conservation, the per-tick frontier storage minimum, repayment and a later successful delivery. The paired seeds matched in every non-code database collection.

- No market fills occurred in these worlds. Deterministic tests exercise competition for fee energy, pickups, forwarding, storage, claim and industry cash. Gross receipts, stored energy and controller progression are separate outcomes.

## Follow-up

For #112, compare marginal delivered income and actual replacement spawn occupancy before changing the four-source limit. A high theoretical target alone cannot fund a fifth route. For #113, distinguish repeat settled imports from one-off transfers and reserve each accepted export against one supplier and receiver. The production snapshot and fixture do not establish market availability or a universal recovery horizon.
