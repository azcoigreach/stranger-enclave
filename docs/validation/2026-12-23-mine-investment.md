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
