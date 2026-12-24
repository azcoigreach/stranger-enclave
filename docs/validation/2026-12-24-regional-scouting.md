# Regional scouting and intelligence coverage

The [PR review validation](2026-12-24-regional-scout-review.md) records the corrected runtime, matched repeat measurements and remaining refresh misses. The measurements below describe the initial implementation.

## Production diagnosis

On the official v0.2.122 shard, 35 of 81 block rooms had retained intelligence at tick 79,937,894. The preserved v120 anchor also had 35. Eleven were owned. There were 78 rooms connected to an owned room through in-block exits. Only 27 could be reached using the recorded safe-transit and destination rules. All 27 had prior observations. The other 46 rooms without intel cannot be treated as safe mining territory.

The player reported typically one scout. The read-only MCP sample observed two scouts across 211 distinct ticks, from 79,937,896 through 79,938,135. The original home was the only routine sponsor. A non-home scout could exist through the separate rule for restoring an established mine. The original-home gate and the lack of any shared assignment registry are verified in the deployed code. The historical spawn reason for the second individual was not retained.

The home scout followed the northwest campaign. At tick 79,938,076 it entered the campaign room. Once the objective was visible the scout resumed ordinary work. At 79,938,082 it was back in the neighboring room pursuing a different ordinary survey. At 79,938,084 the campaign overrode that still-saved assignment, and at 79,938,085 it entered the campaign room again. Both scouts held the same ordinary destination, E44S17, in 23 sampled ticks. Separate native room history contains four outward and four return crossings for its predecessor on the same edge from 79,937,803 through 79,937,829. These are direct movement records. No historical same-tick intent log was available for the predecessor.

At the initial ledger read, there were no expansion resurvey requests or established operations marked STALE_INTEL. Four operating mines were ACTIVE and one was UNSAFE_REMOTE. The campaign required fresh recon, and claim ranking requested 63 room surveys. The other scout held temporary room-level retries for unreachable routes. The 100 recorded CPU readings ranged from 106.89 to 202.68, with bucket 10,000. Two sponsors reported SPAWN_BUSY and one waited for hauler energy. The old build did not persist every scout suppression gate. CPU starvation is unproven in this episode. The private 9×9 map, per-room ages, blocked destinations and expiry ticks were returned to the operator separately.

## Earlier repairs

| Issue or PR | Verified behavior and relevance |
| --- | --- |
| #21 and #22 | Cleared a funding-paused engineer from a spawn passage while preserving a moving hauler's right of way. This repairs tile traffic. |
| #57, #85 and #88 | Recorded accepted movement results, moved ordinary scouts off safe exits before CPU deferral, and waited for freshness to expire. Campaign reconnaissance still ran before the entry guard. |
| #99 and #101 | Allowed a scout to recheck an expired neutral Invader core as a destination. Mining and transit still require safe intel. |
| #102 and #103 | Remembered directed failures and known abandoned walls, verified openings, and preserved work across passage-worker lifetimes. A primary scout could still repeatedly switch between a campaign and unrelated routine work. |

## Scheduling and safety

Four geographic sectors spread work across the block. A rigid quadrant owner would strand work when its sponsor is unsafe, lacks essential infrastructure or has no viable route. The allocator weights reachable demand by refresh frequency, chooses up to four routine slots, and chooses sponsors by actual room-graph distances. Scouts can take overdue work across sector boundaries. A live campaign can justify a fifth slot, and an independently justified stale productive route can request a bounded extra scout. Local recovery and higher spawn priorities still arbitrate the actual purchase.

Each destination has a single named lease. Accepted spawns count across the visibility gap. Position and lease state survive serialization. Deaths, completed surveys, expiring creeps and stuck approaches release work. Replacement demand starts 75 ticks before expiration. Safety checks, territory containment and passage movement remain in force. An expired core exception applies only at its destination. Short A–B–A–B sequences, alternating exit tiles, and stalled approaches trigger temporary directed retries. A single return or a retreat is permitted. Campaign reads share the ordinary lease discipline and reacquisition delay.

Refresh objectives are 250 ticks for adjacent candidates, 500 for interrupted operations, 1,500 for neutral rooms and 3,000 when five or more safe graph steps separate the room from its nearest sponsor. Target selection allows travel lead time and ranks lateness in ticks. A protected ordinary turn follows two priority assignments when routine work is available. The eligibility graph and sponsor allocation are cached for up to 25 ticks. Leases, pending purchases and edge cooldowns are bounded by the current roster, short spawn horizon and directed in-block exits. Creep crossing history retains three transitions and twelve recent route retries.

## Paired native comparison

The control was dev `bb66c59`. Both stock engine 4.3.0 worlds used the same 81-room terrain, eleven sponsors, initial scout, northwest requests, foreign controller, keeper lair, isolated room, native spawn pool and reset at tick 2,100. The fixture runs the actual intel observer, scout requests, spawn intents, scout movement and remote candidate ranking. It holds other work constant to measure the scouting change. The whole-bot core and abandoned-wall scenarios exercise integration separately.

All 4,500 consecutive ticks were collected in both worlds. The canonical seed database excluding game modules had SHA-256 `1bdf4b7c1d9caa85c5750a58c0e36a45ecfba0b55e95b57305869cfdb4a6357d`. The common observation wrapper had SHA-256 `49ec2b1ea33561d371be49f24e8cb49b4bc79e04f13de4289e1c7f0c8c27df49`.

| Measurement | dev | Candidate |
| --- | ---: | ---: |
| Rooms entered by a scout | 2 | 80 |
| Safe reachable rooms observed, of 78 | 11 | 78 |
| Safe non-owned rooms observed, of 67 | 0 | 67 |
| Safe reachable coverage, percent | 14.10 | 100.00 |
| First complete survey, tick | Unobserved | 923 |
| Completed independent sweeps, ticks | None | 923, 3737 |
| Median age among observed safe rooms at 4,500 | 0 | 375.00 |
| Maximum age among all safe rooms at 4,500 | Unobserved | 2,158 |
| Median return interval between non-owned visits | Unobserved | 330.50 |
| Longest completed return interval | Unobserved | 3,334 |
| Duplicate assignment ticks | 0 | 0 |
| Short alternating room crossings | 1,266 | 0 |
| Early losses / deaths before TTL expiry | 0 | 0 |
| Normal expirations | 3 | 15 |
| Accepted scout purchases | 3 | 19 |
| Spawn energy | 150 | 950 |
| Median / typical scout population | 1.00 | 5.00 |
| Maximum census, including replacements | 2 | 10 |
| Observed busy spawn ticks out of 49,500 | 6 | 38 |
| Mean native CPU for measured pipeline | 0.57 | 2.09 |
| End serialized Memory, bytes | 6,371 | 41,158 |
| Peak serialized Memory, bytes | 6,653 | 43,733 |
| Distinct eligible remote sources discovered | 0 | 15 |

Coverage includes continuing vision in the 11 owned rooms. All other safe-room visits in this fixture required a scout. A complete independent sweep requires observing every safe room again after the previous sweep. The control's only observed safe rooms were continuously owned, so their median age was zero while 67 rooms had unknown age. Duplicate assignment ticks count excess scouts sharing a destination. Short alternating crossings count the third resolved crossing of an A–B–A–B sequence completed in at most 16 ticks. One retreat alone contributes zero.

The purchased bodies cost 50 energy each. Both runs started with the same scout. Spawn occupancy was 0.012% and 0.077%. Native CPU includes observation, assignment and movement in the controlled fixture. Memory includes newly discovered room intel. The two builds differed by 1.52 mean CPU and 34,787 end Memory bytes. A source counts when the existing ranking returned ELIGIBLE on a sampled 100-tick pass. Profit from subsequently mining these sources was outside the experiment.

## Cadence and limitations

Over the final 1,500 ticks, the percentage of safe non-owned room-ticks meeting the respective age objectives was 51.0% for adjacent candidates, 85.7% for ordinary neutral rooms, and 97.5% for distant rooms. The control had 0% in each group. In the independent 1,800-tick interrupted-mine scenario, the control never saw the target. The candidate first saw it at tick 57. Its longest completed return interval was 663 ticks. These are service objectives. Travel, simultaneous requests and replacement overlap cause individual misses. Adding scouts cannot open a permanently disconnected room or override a hostile transit policy.

The initial independent stock run exposed a scheduling weakness after complete discovery: relative lateness kept distant rooms behind frequent adjacent requests. A focused regression failed on that candidate. The revised scheduler compares lateness in ticks. The archived benchmark reports both first discovery and repeated complete sweeps to distinguish coverage from a single pass.

The former-core world entered and refreshed the neutral source room by tick 65, with the stale NPC flag cleared. The 9,600-tick abandoned-wall run required paid replacement workers and preserved all 47 unrelated walls. The original fixture tracked only the first scout; the updated assertion checks every actual scout position against the same-tick room observation. The native checker returned `{ survey: 51, opened: 8501, spent: 4500, reuse: 8628 }`.

## Review and production validation

Run `npm run validate`, `python3 tests/test_economic_archive.py` and the paired-world procedure in docs/TESTING.md. The suite covers serialized Memory, global resets, CPU pressure and recovery, sponsor changes, replacement overlap, campaign contention, former cores, failed exits, temporary threats, expired threat intel and complete reachable coverage. `scoutReport()` reports coverage and ages, target owners, retry and movement reasons, per-sector load, sponsor arbitration and the compact grid without issuing intents or modifying Memory.

After a separately approved deployment, verify the running build and matched owned-room roster. Preserve the v122 economic collection. Record the survey report and independent room transitions through three scout lifetimes. Compare the actual eligible denominator at each checkpoint, the oldest due room per sector, successful revisits, assignment collisions, sponsor suppression, repeated crossings, spawn energy, CPU and serialized Memory. Verify critical staging or defense demand still wins, and investigate any persistent cycle or excluded safe room before changing scouting capacity. Production reachability and sustainable income may differ from this fixture.
