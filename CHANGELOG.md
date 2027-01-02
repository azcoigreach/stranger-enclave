# Changelog

Changes are tracked by GitHub issue and summarized here for each release. Versions use MAJOR.MINOR.PR; the runtime source of truth is `version.js`. Each completed phase publishes one MAJOR.MINOR tag and GitHub Release.

## [Unreleased]

## [0.8.222]

- Back-merge v0.7 and start the 0.8 development series

[PR #222](https://github.com/azcoigreach/stranger-enclave/pull/222)

## [0.7.221]

- Publish v0.7 — Intelligence and scouting

[PR #221](https://github.com/azcoigreach/stranger-enclave/pull/221)

## [0.7.220]

- Verify block-wide scouting on two native maps and explain blocked approaches (#132)

[PR #220](https://github.com/azcoigreach/stranger-enclave/pull/220)

## [0.7.219]

- Coordinate observer requests and validate highway discovery permits (#47)

[PR #219](https://github.com/azcoigreach/stranger-enclave/pull/219)

## [0.7.218]

- Reserve frontier visits and report highway coverage and blockers (#137)

[PR #218](https://github.com/azcoigreach/stranger-enclave/pull/218)

## [0.7.217]

- Separate live threat checks from staggered terrain and mineral surveys (#165)

[PR #217](https://github.com/azcoigreach/stranger-enclave/pull/217)

## [0.7.216]

- Back-merge v0.6 and start the 0.7 development series

[PR #216](https://github.com/azcoigreach/stranger-enclave/pull/216)

## [0.6.215]

- Release v0.6 · Defense and regional coordination
- Keep regional defense from using a busy spawn or an understaffed source as replacement capacity (#144).

[PR #215](https://github.com/azcoigreach/stranger-enclave/pull/215)

## [0.6.214]

- Protect local replacements when booking defense spawns, release unstarted orders when a partner fails and account for fire while waiting for reinforcements (#144).

[PR #214](https://github.com/azcoigreach/stranger-enclave/pull/214)

## [0.6.213]

- Track delayed reinforcements, retry stalled movement and report actual defense arrivals, confirmed damage and spending (#164).

[PR #213](https://github.com/azcoigreach/stranger-enclave/pull/213)

## [0.6.212]

- Back-merge v0.5 and start the 0.6 development series

[PR #212](https://github.com/azcoigreach/stranger-enclave/pull/212)

## [0.5.211]

- Release v0.5 · Colony logistics and economy

[PR #211](https://github.com/azcoigreach/stranger-enclave/pull/211)

## [0.5.210]

- Let an idle industry hauler step off the route when an empty remote hauler leaves storage (#209).

[PR #210](https://github.com/azcoigreach/stranger-enclave/pull/210)

## [0.5.208]

- Let returning carriers and distributors exchange places with blocked outbound haulers at storage so controller links can refill (#207).

[PR #208](https://github.com/azcoigreach/stranger-enclave/pull/208)

## [0.5.206]

- Scale RCL6–8 controller staffing from sustained deliveries, preserve recovery funds and cap ordinary RCL8 upgrading at 15 WORK (#114).

[PR #206](https://github.com/azcoigreach/stranger-enclave/pull/206)

## [0.5.205]

- Share available donor energy across regional requests, account for freight and inbound cargo, and keep unfunded shortages out of claim commitments (#113).
- Require an assigned hub and reserved energy for shuttle pickups to colonies without storage (#113).

[PR #205](https://github.com/azcoigreach/stranger-enclave/pull/205)

## [0.5.204]

- Size local hauling for the output affordable miners can sustain on the available stations. Reuse spare carriers for repeat relief trips while protecting local deliveries and replacements (#139).

[PR #204](https://github.com/azcoigreach/stranger-enclave/pull/204)

## [0.5.203]

- Account for inbound energy before withdrawing more from storage. Rank local deliveries by travel and consumption, and free a carrier's claim when it yields a mining tile (#163).

[PR #203](https://github.com/azcoigreach/stranger-enclave/pull/203)

## [0.5.202]

- Back-merge v0.4 and start the 0.5 development series

[PR #202](https://github.com/azcoigreach/stranger-enclave/pull/202)

## [0.4.201]

- Release v0.4 · Movement and pathfinding

[PR #201](https://github.com/azcoigreach/stranger-enclave/pull/201)

## [0.4.200]

- Keep the last safe departure tick for remote haulers carrying a partial load (#199).

[PR #200](https://github.com/azcoigreach/stranger-enclave/pull/200)

## [0.4.198]

- Check both freight legs before dispatch and loading. Route stranded energy to owned storage and attribute resolved delivery to the receiving room (#140, #162).

[PR #198](https://github.com/azcoigreach/stranger-enclave/pull/198)

## [0.4.197]

- Let idle scouts retry their actual entrance after a failed approach from an earlier visit to a split room (#195).

[PR #197](https://github.com/azcoigreach/stranger-enclave/pull/197)

## [0.4.196]

- Route scouts around moving Keepers and imminent spawns, including a safe exit from inside a newly blocked buffer (#136).

[PR #196](https://github.com/azcoigreach/stranger-enclave/pull/196)

## [0.4.194]

- Separate Keeper and center geography from roaming Invaders, lesser cores, strongholds, ruins and confirmed clearance in the territory report (#135).

[PR #194](https://github.com/azcoigreach/stranger-enclave/pull/194)

## [0.4.193]

- Let scouts pass harmless foreign rooms, avoid live weapon ranges and report directed loss evidence without changing worker permissions (#134).

[PR #193](https://github.com/azcoigreach/stranger-enclave/pull/193)

## [0.4.192]

- Limit repeated work and travel searches in traffic, resume on the first clear step and distinguish pathfinding exhaustion from a blocked exit (#162).

[PR #192](https://github.com/azcoigreach/stranger-enclave/pull/192)

## [0.4.190]

- Keep failed scout approaches private, recover old split-room lockouts and show safe backtracking or wait reasons in the scout report (#153).
- Honor old shared warnings through expiry even when the reporting scout died, limit idle returns to one hop and take safe campaign detours without repeating the first movement search (#153).
- Keep a scout unavailable until both local and shared return restrictions expire, even before scout cleanup (#153).

[PR #190](https://github.com/azcoigreach/stranger-enclave/pull/190)

## [0.4.189]

- Evict the oldest route at capacity and replan displaced paths or newly blocked steps. Measure CPU per resolved move in private replays (#162).

[PR #189](https://github.com/azcoigreach/stranger-enclave/pull/189)

## [0.4.188]

- Start 0.4 development after v0.3 publication

[PR #188](https://github.com/azcoigreach/stranger-enclave/pull/188)

## [0.3.187]

- Publish Phase 2 as v0.3. Workers, carriers, scouts and defenders retain assignments through travel and resets. The bot archives CPU measurements for unattended comparisons and counts same-tick spawns in the ending roster.

[PR #187](https://github.com/azcoigreach/stranger-enclave/pull/187)

## [0.3.186]

- Keep scout and defense missions across room borders and resets. Cancel revoked trips, prioritize live threats and show actual arrivals separately from survey coverage (#161).

[PR #186](https://github.com/azcoigreach/stranger-enclave/pull/186)

## [0.3.185]

- Retain local and remote hauling trips through resets, bound cargo reservations and protect miners approaching their stations. Retreating haulers finish bringing partial loads home (#160).

[PR #185](https://github.com/azcoigreach/stranger-enclave/pull/185)

## [0.3.183]

- Keep builders, engineers and general workers on their chosen destinations through travel and resets. Recheck priorities, stock and access before acting (#159).

[PR #183](https://github.com/azcoigreach/stranger-enclave/pull/183)

## [0.3.182]

- Keep bootstrap withdrawals assigned during travel, reserve available energy across resets, and release claims on interruption. Inspect reassignment reasons and serialized bytes with `assignmentReport()` (#158).

[PR #182](https://github.com/azcoigreach/stranger-enclave/pull/182)

## [0.3.180]

- Retain 12 complete 1,500-tick CPU summaries with exact p95 after visuals, label optional profiles and support resumable offline recording (#174).

[PR #180](https://github.com/azcoigreach/stranger-enclave/pull/180)

## [0.3.179]

- Start the 0.3 development series from the published v0.2 release. Carry forward CPU checks for pull requests and phase reviews (#175). No gameplay or Memory changes.

[PR #179](https://github.com/azcoigreach/stranger-enclave/pull/179)

## [0.2.178]

- Check actual open and closed milestone items before publishing when GitHub summary counters lag (#177).

[PR #178](https://github.com/azcoigreach/stranger-enclave/pull/178)

## [0.2.176]

- Publish the Phase 1 CPU stabilization and diagnostics release. Track CPU impact in future PRs and compare each phase against the room budget and shard allocation (#175).

[PR #176](https://github.com/azcoigreach/stranger-enclave/pull/176)

## [0.2.173]

- Delay repeat attempts after inconclusive access searches or failed perimeter designs. Recheck safety and changes to blocked entrances before resuming work (#172).

[PR #173](https://github.com/azcoigreach/stranger-enclave/pull/173)

## [0.2.171]

- Validate regional defense in private CPU replays and enable 15-room diagnostic traces (#148). No game logic changes.

[PR #171](https://github.com/azcoigreach/stranger-enclave/pull/171)

## [0.2.170]

- Reserve CPU for mandatory work, run building overlays last without borrowing, and report scheduler pressure, cost and recovery in cpuReport() (#157).

[PR #170](https://github.com/azcoigreach/stranger-enclave/pull/170)

## [0.2.169]

- Attribute path searches, reachability checks, cache hits and movement commands to bounded per-room actor profiles in [cpuReport()](docs/CPU_TUNING.md#identifying-repeated-searches-156) (#156).

[PR #169](https://github.com/azcoigreach/stranger-enclave/pull/169)

## [0.2.168]

- Bound repeated guard route failures and allow a local replacement for a stranded guard. Reuse building reachability while advancing and source terrain during continuous vision. See [validation and follow-up work](docs/OVERMIND_REVIEW.md) for #155 and #148.

[PR #168](https://github.com/azcoigreach/stranger-enclave/pull/168)

## [0.2.167]

- Separate public phase releases from internal PR builds and advance the next dev series after publication (#154).

[PR #167](https://github.com/azcoigreach/stranger-enclave/pull/167)

## [0.2.152]

- Coordinate owned-room towers, emergency carrier runs and up to two accepted defenders per incident across sponsors. Inspect target healing, funded shots, reinforcements, spending and losses with `defenseReport()`. Existing schema 2 Memory remains compatible (#151).
- Account for partial and restored boosted TOUGH, healing and rounding when estimating combined attacks and deciding when towers can stop firing (#151).
- Check medic survival using current armor and active HEAL parts. Share healing between the medic and its fighters under concentrated or area fire (#151).

[PR #152](https://github.com/azcoigreach/stranger-enclave/pull/152)

## [0.2.150]

- Stagger economic, survey and construction reviews with configurable CPU budgets and intervals. Inspect job timing, retries, refreshes and separate economic costs in `cpuReport()`. Preserve live spending checks and worker actions. Resume verified wall clearing beside sealed controllers without repeating exhausted sector searches. Compatible with schema 2 Memory (#148, #132).

[PR #150](https://github.com/azcoigreach/stranger-enclave/pull/150)

## [0.2.149]

- Reduce repeated defense searches, creep scans and survey lookups. Add a room-scaled CPU budget for optional planning, retry delayed jobs, and expose cpuReport() and bounded profiling. Existing schema 2 Memory remains compatible (#148).

[PR #149](https://github.com/azcoigreach/stranger-enclave/pull/149)

## [0.2.147]

- Give local miners priority over waiting haulers, recover occupied stations automatically and expose verified harvest and access delays in room reports. Keep the last open pickup lane clear during miner handoffs. Reserve one pickup per adjacent empty hauler and time replacements for the empty approach, retaining the original travel estimate for older demand plans. Compatible with schema 2, with no Memory reset (#139).

[PR #147](https://github.com/azcoigreach/stranger-enclave/pull/147)

## [0.2.146]

- Allow scouts and authorized crews to travel through the surrounding highway ring and return to interior rooms. Retain highway observations, replan blocked crossings and keep claims, harvesting, construction and combat objectives inside the saved territory. Schema 2 needs no migration (#133).

[PR #146](https://github.com/azcoigreach/stranger-enclave/pull/146)

## [0.2.124]

- Coordinate regional scouts across healthy sponsors, recover from repeating border crossings and expose survey coverage, assignments and blockers through `scoutReport()` (#123). Disconnected regions share capacity, stranded scouts can be replaced, and campaign probes use bounded threat retries. An active probe preserves routine staffing, and a reversal near a corner cools the exit the scout was using.

[PR #124](https://github.com/azcoigreach/stranger-enclave/pull/124)

## [0.2.122]

- Protect committed construction, industry deliveries and regional forwarding while saving for remote crews. Distributors share priority refill demand, and accepted remote spawns retain funding until the energy pool refills (#108, #111, #119).

- Reconcile actual forwarding pickups, settled industry cargo and shipment fees across resets. A stalled courier can recover or fund a minimum replacement while preserving prior obligations (#111).

- Keep mixed engineer loads on funded construction, release failed layout pledges, and cover outstanding spawn refills and storage pickups before funding claims (#111).

- Allocate energy staged at a terminal to its intended receiver. A sender can dispatch its paid cargo after losing a courier when it cannot fund a replacement (#111).

- Reconcile a legacy courier’s last-tick terminal delivery before removing its saved assignment (#111).

[PR #122](https://github.com/azcoigreach/stranger-enclave/pull/122)

## [0.2.121]

- Archive official economic windows outside the bot and summarize covered tick ranges (#108).

[PR #121](https://github.com/azcoigreach/stranger-enclave/pull/121)

## [0.2.120]

- Recheck an unfinished remote mine’s viability and funding before buying each body. Rejected startups leave other mines’ crew funds and spawn opportunities available (#119, #111, #108).
- Assign a shared reserver to one source, protect the live cost of missing crews, and resume eligible mining after storage loss. Capacity changes reuse known routes and CPU-limited path checks resume from completed work (#111).
- Keep a failed mine’s commitment until reconciliation cancels it. A higher outstanding crew cost still takes effect immediately. A productive peer taking over the room’s reserver must cover it independently (#111).

[PR #120](https://github.com/azcoigreach/stranger-enclave/pull/120)

## [0.2.119]

- Colonies protect the next profitable remote crew, report its funding gap and payback, and forecast reserve recovery from settled operating surplus (#108, #111).

[PR #119](https://github.com/azcoigreach/stranger-enclave/pull/119)

## [0.2.118]

- Room and regional reports show advisory growth income targets by RCL, measured and projected production, and feasible mining or import options (#108, #110).
- Shadow reports flag failed established mines for recovery and distinguish a funded import route from an eligible delivery, including endpoint capacity, reservations and stock thresholds (#110).

[PR #118](https://github.com/azcoigreach/stranger-enclave/pull/118)

## [0.2.117]

- Economy reports show measured production, spending and transfers, ordinary remote source costs, and CPU and spawn workload for regional planning (#108, #109).
- Observation credits include all traded resources. Completed windows retain the closing CPU bucket reading, resolved events use the previous tick’s owned towers and links, and newly visible spawn bodies are charged once (#109).

[PR #117](https://github.com/azcoigreach/stranger-enclave/pull/117)

## [0.2.107]

- Frontier rooms fund energy imports for interior and developing neighbors while protecting local RCL progress, building projects and mining income through claims (#106).
- Terminals can buy energy at bounded delivered prices, place finite bids, and sell uncommitted native mineral surplus. Room reports show actual trade proceeds, fees and energy deliveries (#53, #106).
- Market decisions share each donor’s available energy across buyers and reserve shipment fees and receiving space, including local courier loads and queued terminal jobs. Managed bids are withdrawn when they outgrow the remaining space. Operating budgets cover industry crews and relief carriers, and remote haulers refill idle spawns before unloading at a controller container (#106).

[PR #107](https://github.com/azcoigreach/stranger-enclave/pull/107)

## [0.2.105]

- Defenders and expansion guards spawn with MOVE parts ahead of their weapons. Wounded defenders can retreat under fire, heal, and rejoin the fight. Expansion guards can fire while backing away from armed intruders (#104).

[PR #105](https://github.com/azcoigreach/stranger-enclave/pull/105)

## [0.2.103]

- Scouts remember abandoned walls when vision drops and continue other surveys. Passage workers can finish a verified opening over multiple lifetimes within a fixed energy budget (#102).

[PR #103](https://github.com/azcoigreach/stranger-enclave/pull/103)

## [0.2.101]

- Scouts revisit neutral controller rooms after an Invader core warning expires and prioritize mining surveys from neighboring colonies. Crews resume after fresh clearance (#99).

[PR #101](https://github.com/azcoigreach/stranger-enclave/pull/101)

## [0.2.98]

- Send a funded worker to a struggling neighbor and carry reserve energy or requested stock between neighboring storage buildings when a terminal endpoint is missing (#96).
- Prioritize reserve relief by terminal, supply towers from imported energy during raids, and build and maintain cover over owned terminals. Defenders recognize threats to terminals and relay nodes (#83, #96).
- Remove expired guard and operations crew records from Memory, release remote slots after ownership changes and stop counting in-range waits as movement stalls (#96).

[PR #98](https://github.com/azcoigreach/stranger-enclave/pull/98)

## [0.2.97]

- Keep storage and other legal construction moving when a saved structure exceeds the controller limit (#96).

- Build unlocked industry structures on reserved tiles, mine owned minerals, supply labs and terminals, and produce intermediate and finished compounds from stock demand (#40, #42, #43, #44).
- Protect shared reagents across production orders, finish active lab batches across resets, and reconcile industry hauling with home energy reservations.
- Resume lab batches after hostiles leave, unload miners after a downgrade, replace disabled crews, and size terminal shipments to the energy available for fees.

[PR #97](https://github.com/azcoigreach/stranger-enclave/pull/97)

## [0.2.95]

- Expansion guards stay after the spawn finishes and protect construction until the first owned tower is built (#94).

[PR #95](https://github.com/azcoigreach/stranger-enclave/pull/95)

## [0.2.92]

- First-spawn guards pursue visible intruders, fire on approach and return to the build site after the room clears (#91, recurrence of #79).

[PR #92](https://github.com/azcoigreach/stranger-enclave/pull/92)

## [0.2.90]

- Add opt-in pixel generation with a 30% CPU ceiling. Defense, colony recovery and pending CPU-intensive planning retain the bucket (#54).

[PR #90](https://github.com/azcoigreach/stranger-enclave/pull/90)

## [0.2.89]

- Colony upgraders and mining-room reservers mark their territory with a health circle and a quota diamond (#84).

[PR #89](https://github.com/azcoigreach/stranger-enclave/pull/89)

## [0.2.88]

- Scouts step inside safe rooms before choosing another survey and wait when all reachable reports are fresh. Remote movement now reports rejected paths accurately (#85, recurrence of #57).

[PR #88](https://github.com/azcoigreach/stranger-enclave/pull/88)

## [0.2.87]

- Bootstrap construction rechecks tiles near the spawn when room obstacles change and preserves routes to reachable exits even in partially sealed rooms (#77).

[PR #87](https://github.com/azcoigreach/stranger-enclave/pull/87)

## [0.2.82]

- Remote miners, haulers and reservers use entrances that reach their work in walled rooms and can backtrack out of isolated border pockets (#81).

[PR #82](https://github.com/azcoigreach/stranger-enclave/pull/82)

## [0.2.80]

- Post a ranged guard beside a claimed room’s first spawn site and renew coverage until construction finishes (#79).

[PR #80](https://github.com/azcoigreach/stranger-enclave/pull/80)

## [0.2.76]

- From RCL 5, engineers strengthen the weakest planned defenses while the colony saves for expansion. Towers handling fragile ramparts free the engineer to repair other planned barriers (#75).

[PR #76](https://github.com/azcoigreach/stranger-enclave/pull/76)

## [0.2.74]

- Start planned perimeter construction while saving for expansion, rebuild only planned defenses, display unfinished room plans, and survey neutral walls for passages to controllers and exits (#73).

[PR #74](https://github.com/azcoigreach/stranger-enclave/pull/74)

## [0.2.72]

- Storage distributors refill spawns, extensions and the storage-side hub link. Controller workers draw from the receiving link, and source haulers handle direct worker and tower deliveries (#71).

[PR #72](https://github.com/azcoigreach/stranger-enclave/pull/72)

## [0.2.70]

- Every pull request now uses its GitHub PR number as its version build.

- Source haulers weigh collectible energy against pickup distance and can collect loose energy within reach while gathering. This keeps a trickle from monopolizing a carrier beside a stockpile (#67).

[PR #70](https://github.com/azcoigreach/stranger-enclave/pull/70)

## [0.2.3]

- Developed RCL 3 colonies can start one profitable adjacent mine before storage. During reserve recovery, the colony reduces discretionary controller spending. A qualified RCL 5 colony can fund a claim and first-spawn support at 50,000 stored energy (#63, #64).

## [0.2.2]

- Owned colonies keep working through raids and prioritize tower and spawn energy. Armed contacts at a remote mine send the crew to interior rendezvous tiles near its home spawn. Visitors without active attack parts leave mining uninterrupted. [Issue #61](https://github.com/azcoigreach/stranger-enclave/issues/61)

## [0.2.1]

- One source hauler supplies storage for the distributor during normal operation. Urgent spawn, tower and controller needs take precedence ([#58](https://github.com/azcoigreach/stranger-enclave/issues/58)).

- Fed colonies concentrate builders and deliveries on essential sites while protecting controller upkeep. At RCL 4, the tower and 800 spawn capacity precede storage, followed by the remaining extensions ([#55](https://github.com/azcoigreach/stranger-enclave/issues/55)).

## [0.2.0]

- Economic crews can share a funded passage through observed abandoned walls when no ordinary route reaches their objective (#34).
- Guarded outposts check lair windows and escape paths before releasing miners or haulers. Territory diagnostics show resource deposits, crew costs and coverage (#15).
- Siege squads compare reachable breaches and tower exposure, coordinate dismantling and healing, and record spawn destruction from fresh vision (#17).
- Remote crews scale against measured deposits, spending and reserve trends. Persistent mine backlogs prioritize carrying capacity and new routes must cover their startup cost (#10).
- Claimed rooms receive pioneer construction and supply crews. Handoff records the locally funded replacement miner, controller upkeep and sponsor reserve (#13).
- Funded controller campaigns pace CLAIM waves against observed blocking and downgrade timers and hand neutral rooms to expansion (#19).
- Sponsors reserve energy and spawn time for one safe claim and release the commitment on loss of capacity or route safety (#12).
- Player campaign squads assemble against scouted objectives with a capped sponsor budget and withdraw when the assessment changes (#16).
- Cleared campaigns fund salvage haulers, reserve cargo and storage capacity, and reconcile resource receipts across resets (#18).
- The territory report ranks surveyed claim targets and exposes energy, neighborhood, defense and mineral contributions (#11).

- Mobile defense classifies observed threats, sizes affordable melee or ranged/healing defenders, preserves critical economy spawning, and escorts or evacuates civilians along validated in-block routes. Incident budgets and fresh-vision clearance prevent repeated replacement losses and premature returns ([#14](https://github.com/azcoigreach/stranger-enclave/issues/14)).

- [#9](https://github.com/azcoigreach/stranger-enclave/issues/9) ranks eligible adjacent remote sources by estimated net energy delivered. Multiple sources can share one room reservation. Source crews, deposits and measured losses are tracked separately.
- Scouts and other travelers can pass an engineer waiting for defense funding or reserves ([#21](https://github.com/azcoigreach/stranger-enclave/issues/21)).

## [0.1.0]

First versioned release candidate. Release tracking: [#5](https://github.com/azcoigreach/stranger-enclave/issues/5).

### Added

- Automatic discovery and persistence of the starting 9×9 block, root-only Screeps modules, and colony diagnostics.
- Dedicated mining/hauling, storage, scouting, adjacent remote mining and reservation.
- Terrain-based perimeters, future RCL 8 building reservations, RCL 5 links, and reserve-aware engineering with RCL 4–8 barrier goals.
- A startup version banner, metadata consistency checks, issue templates, release branches and automated publication from reviewed `main` promotions.

### Fixed

- Reconstruction at remembered building positions while allowing removal of off-plan walls/ramparts.
- Controller formation transit reversals, incomplete remote paths, creep congestion and idle storage obstruction.
- Link starvation during continuous spawning and reservation starvation behind extra remote haulers.

### Known limitations

- Remote selection is first-eligible, adjacent-only, and one source per room; it does not rank all candidates by profitability.
- Claiming, full player-raid defense, industry operation and complete sector colonization are not implemented.
- RCL 6–8 policies have deterministic coverage; live progression acceptance remains open.
