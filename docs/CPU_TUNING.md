# CPU tuning and scheduling

[Issue #148](https://github.com/azcoigreach/stranger-enclave/issues/148) · [Investigation and paired results](validation/2026-12-25-schedules.md) · [Reproduction](TESTING.md#processing-schedules-148)

Start with `cpuReport()`. Compare like workloads over at least 1,500 consecutive ticks. At 13 owned rooms on a 260 CPU shard the sustained goal is 150 CPU. The goal includes all rooms, scouts, routes, defense and reporting. A full bucket can mask a substantial overrun of this goal.

## Recover an unattended run (#174)

Read `Memory.enclave.cpu.history` through the Memory API or use the console helpers below. Recording runs independently of the optional profiler. The latest 12 complete 1,500-tick windows survive disconnection (18,000 ticks), along with four partial summaries and one active accumulator. A tick gap or change in build, shard, GCL, room count, target or allocation closes a partial window. Check `reason` before comparing results. Windows start on the first observed tick and need not coincide with economic accounting boundaries.

The `afterVisuals` reading includes the overlay pass. It excludes summary bookkeeping and engine serialization. The bot reuses the scheduler's final reading and the existing roster counts before and after spawning. From 0.3.187 onward, the first tick supplies the pre-spawn count and the last tick supplies the post-spawn count. Each window shows CPU per owned room, target and allocation percentages, overrun counts, bucket readings, successful pixel generations, start/end creep counts and profiled ticks. Bucket readings reflect earlier work. The exact nearest-rank p95 needs just the largest 76 readings for 1,500 ticks. Only the accumulator holds those values. Completed results contain no tick series. Compare unprofiled windows with equivalent workloads.

To archive the retained reports outside the checkout, run this command with the deployed version and account. It uses the same official shard0 credentials as `collect-economy.py`.

```sh
python3 tools/record-cpu.py ../observations/cpu-BUILD.json --version BUILD --account USER --windows 3
```

On the first poll the archive includes retained windows of the current build, even those completed while disconnected. The goal counts completed windows including those recovered. Every four minutes the recorder reads only `enclave.cpu` and atomically replaces the checkpoint. Use `--once` for a single poll. A running checkpoint shows the time of the last successful poll and the last tick. A caught read failure records `failed` and exits nonzero. Restart with the same arguments after a disconnect or process loss. A completed checkpoint is final. Use a new path for another run, a different build, or an unrecoverable gap. The recorder rejects missing continuity and leaves earlier data intact. More than two profile requests between polls may displace older reports. Archive before starting another profile or deploying a new build.

## Operator commands

Run these independently in the Screeps console. The first group is read-only.

```js
cpuReport()
cpuReport().schedule
cpuReport().deferred
cpuReport().intervals
cpuReport().history?.completed
cpuReport().history?.partial
cpuReport().profile
cpuReport().previousProfile
Object.entries(cpuReport().schedule).filter(([key]) => key.startsWith('assessment:'))
```

To start or stop an optional sample in a disposable world, or after separate authorization on a live branch, use one of these writes.

```js
Memory.enclave.profileTicks = 100
Memory.enclave.profileTicks = 0
```

The default is off. The profiler counts down to zero and caps each run at 100 ticks. Check `complete`, `version`, `shard`, `from`, `to` and `actorRoom` (absent for all rooms). The room filter applies to actor rankings. Section totals still cover the shard. Starting a new request preserves the last completed profile in `previousProfile`. A gap, changed build, changed scope or unfinished tick starts new sums. Reports predating this feature lack a verified build and completion flag. To read saved data without running a console expression, fetch `enclave.samples` and `enclave.cpu` from the Memory API.

- `average`, `actual` and `target` use CPU units. The rolling sample ends after economic observation. It excludes engine serialization, later console work and charges outside the loop. Compare against bucket changes on uncapped intervals, accounting for pixel spending.
- `memoryChars` is the serialized RawMemory input length when available. `heapBytes` is the current VM used heap if the runtime exposes it. Both are sampled only when requesting the report. A heap high-water mark depends on garbage collection. Neither measure is CPU.
- `schedule` counters start at `since` on the current VM. Keys identify operations, optionally followed by a room name. Inspect `interval`, `executions`, `last`, `next`, `deferred`, `forced` and `reason`. The latter records the latest force, including a cold derivation. A due job denied CPU reports the next retry. Eligibility is conditional on current inputs, visibility, safety and workload. A call can do no work. Event-driven passage planning can also run earlier while the worker travels.
- `perExecution` and `perTick` use the last optional profile and are null without a matching sample. `profile.jobs` retains timed count and CPU per key across a continuous reset. These **inclusive** measurements overlap the section ledger. Never add them to the total. Counters for simple gates and TTL caches are omitted. In a trace fixture, job keys identify executing rooms per tick, so multiple source calls within a room count as one active room.
- The exclusive ledger is `profile.shared` plus every row of `profile.rooms`, plus `overhead` and `unattributed`. Divide sums by `profile.ticks`. Look at `budget`, `growth`, `operations` (remote mining), `regional-supply`, `economic-passage`, `claim-ranking`, `claim-funding`, `child-bootstrap`, `campaign`, `campaign-salvage`, `controller-pressure`, `keeper-outpost`, `industry`, `industry-haul`, `industry-terminals`, `industry-market`, `economy-metrics` and `economy-observation`. Room keys use the physical location of actors. Nested movement and route timers subtract their costs from the caller.
- The profile covers at most 100 ticks. A 250-tick operation may be absent. Repeat across phases and separate cold, ordinary and incident windows. Tracing itself costs CPU.

## Budget controls

Edit [core.config.js](../core.config.js) in a topic checkout. Test and activate a compatible set of modules. Configuration is frozen at module load. No persistent settings migration is needed.

| Setting | Default | Meaning and tuning risk |
| --- | ---: | --- |
| baseCpu, cpuPerRoom | 20, 10 | Soft target is the lesser of allocation and base plus room allowance. Higher values leave less refill headroom. |
| minimumBucket | 1000 | Hard floor for optional work. Lowering it consumes recovery margin. |
| emergencyCpu | 5 | CPU kept below the hard tick limit when admitting optional work. Leave room for overshooting native calls. |
| optionalCpuFraction | 0.7 | Early optional gate as a fraction of shard limit. The stricter limit still applies to regional supply and trading. |
| pressure.smoothing | 0.15 | Weight of the latest loop sample in rolling usage. |
| pressure.reserveDecay, earlyFloor, reserveFloor | 0.9, 4, 1 | The remaining industry and traveler work and the reporting tail each reserve their latest measured cost or the decaying previous peak, whichever is higher. Floors are CPU units. |
| pressure.visualCutoff, visualResume | 0.95, 0.85 | Suppress overlays at 95% of the target. After sustained or bucket pressure, require the average to fall below 85% to resume. |
| pressure.bucketCutoff, bucketResume | 4000, 6000 | Stop drawing below the first threshold. Require the second for recovery. |
| pressure.visualBatch | 16 | Recheck remaining CPU every 16 drawable markers. |
| maxDeferral, overdueCpu | 25 ticks, 5 CPU | Age for borrowing and extra slice for one oldest eligible job. A queue of N late jobs can take up to 25 + N eligible ticks. Low bucket, the early ceiling and hard headroom can extend this wait. A turn need not finish an incremental search. |
| profileLimit, cpuSampleWindow | 100, 100 ticks | Keep profiling bounded. Increasing the rolling window adds serialization and changes pixel readiness. |
| pixelCpuFraction | 0.30 | Separate pixel safeguard. Keep the existing incident, recovery and full-bucket checks. |

## Interval reference

All entries under `intervals` are positive integer game ticks. The last column describes the effect of a longer period. Shorter periods generally reverse that trade-off and increase CPU or output. Do not shorten existing periods without a new comparison. Keep regional periods at least three ticks so their shared slot can serve all three jobs.

| Key | Default | Previous cadence and inputs | Effect of increasing |
| --- | ---: | --- | --- |
| assessment | 10 | Every tick. Derive missing barriers, gate upkeep and unbuilt repair bill from RCL, authorized tiles, barriers and sites. Also coalesces strategic events. | Fewer redundant projections, longer coalescing. Changes to geometry still refresh immediately. |
| workforce | 10 | Every tick. Desired production from source capacity, slots and travel estimates. | Less routine rebuilding. New route results and missing sources still refresh. |
| profitability | 100 | Every tick. Reservation shares and net estimates depend on active peers, travel, carry, gross yield and measured delivery rate. | Fewer unchanged estimates. Changed pricing inputs still refresh. |
| recovery | 100 | Previously every 100 from last sample. Derive settled rates from observation windows. First recheck aligns to a room phase at or after 100 ticks. | Slower recognition of a sustainable surplus. Cash and obligations update every tick. |
| regional | 100 | Every 100. Allocate projected demand to donors and ground hubs after colony reservations. | Slower reallocation after changing demand. Existing logistics continue. |
| market | 100 | Every 100. Evaluate residual demand, fees, history and open orders. | Later deals or repricing. Receipts and managed bid checks stay live. |
| ranking | 250 | Every 50. Rank expansion using territory, current surveys and logistics. | Older priorities. Funding still checks current safety and actual reserves. |
| claimRetry | 25 | Previously 25. Failed candidate reassessment after funding review. | Slower retry when cash recovers. Active claim missions still run. |
| childIncome | 300 | Previously the energy regeneration constant. Check independent income after claim bootstrap. | Slower update of estimated import need. Missing estimates run immediately. |
| planning | 25 | Previously 25 by room. Rebuild and new construction. Also caps first demand-route stagger. | Slower reconstruction. Layout observation, demolition approvals and worker actions remain separate. |
| passage | 10 | Full corridor review every tick. Applies only beside a single verified wall sealing a controller. | Less frequent sponsor route review. Every action still requires a fresh local proof. |
| wallSurvey | 100 | Every 100 or changed wall IDs or sponsor. Evaluate blocked goals. | Slower review of unchanged walls. |
| wallProposal | 25 | Every 25 relative to access survey. Propose when visible and idle. | Fewer proposals between observations. |
| remoteSurvey | 25 | Every 25 by room-name length. Rank eligible adjacent mines after safety, capacity and funding gates. | Longer wait for new prospects. |
| investment | 25 | Previously synchronized every 25. Reprice and provision replacement crews. | Slower routine provisioning. Accepted bodies, recovery from interruption and fresh purchase quotes remain live. |
| relief | 25 | Previously synchronized every 25. Consider neighbor relief at a free, funded spawn. | Fewer launch opportunities. Active relief still travels each tick. |
| remoteRoute | 100 | Previously 100 since last check. Refresh distance and expire deferred detours. | Slower recovery from geometry changes. Threat and source checks remain live. |
| demandRoute | 100 | Previously 100 per source. First successful check adds a room offset below 25. Changed spawn IDs invalidate. | Later transport sizing updates. Failed paths get no stagger. |
| miningGeometry | 100 | Previously 100 or change to structures, sites, sources or access origins. | Longer cache retention. Physical assignment and traffic recovery stay live. |
| stationGeometry | 100 | Previously 100 or changed station count or structure key. | Longer controller layout retention. Worker handoffs remain immediate. |
| survey | 25 | Previously 25 or survey key change. Reuse regional scout plan. | Slower routine reassignment. Failures and reopened passages invalidate. |
| claimSurvey | 500 | Previously 500. Visible neutral room site assessment. | A survey can age out before refresh. Keep within the 500-tick freshness rule. |
| roomRoute | 15 | Previously 15. Cache complete room hops, recheck every transition. | Less frequent route optimization. Closures and role restrictions still apply. |
| surveyPaths | 151 | Previously age greater than 150. Retain partial mine survey distances. | Longer reuse of partial work after CPU limits. |
| signApproach | 50 | Two approach ticks per 50 for nearby upgraders. | Slower voluntary signing. In-range attempts remain possible. |
| crewSample | 11 | Every 11. Measure remote crew turns and align ledger samples. | Fewer CPU samples, noisier comparisons. Transfers are still counted. |
| report | 100 | Every 100. Console summary and initialization error cadence. | Less output and slower operator feedback. |
| alert | 100 | Every 100 for an unchanged error. Changed errors emit immediately. | Less repeated logging, longer gaps between reminders. |

The 1,000-tick remote resize hysteresis (`remoteResizeInterval`) limits capacity changes. Increasing it delays mine resizing and reduces churn. Economic windows, reservation lead time, threat expiry, route failure cooldowns, market order lifetimes, movement reuse and game constants remain independent. No synthetic 500-tick strategic pass was added. The bot already has separate funding, ranking, allocation and investment decisions.

## Scaling and safety

At 20 and 24 rooms the default goals are 220 and 260 with a 260 allocation. Preserve room for bursts. Check individual hot rooms before raising any limit. Compare per-tick contribution and execution count together. A high forced count usually calls for inspecting the input changes before lengthening a period. Run a longer ordinary sample if a short profile is dominated by cold terrain or construction work. Compare income, controller progress, replacement gaps, lost vision, response latency and the oldest retry alongside CPU.

Stable room phases distribute planning, assessments, survey work and replacement decisions. Supply and market start at different phases. At most one of supply, market evaluation or ranking starts per tick. A collision retries on the following tick. The scheduler persists three regional last ticks, one scope signature, mission identity and bounded pending work. Counts and static derived results are disposable. Each derived cache holds at most 81 rooms. Activity history holds at most 1,024 keys. A reset re-derives missing data and retains due retries. Cold derivations can coincide, as can real changes to several inputs.

Only advisory or unchanged inputs are reused. New ownership, RCL, spawn count or claim mission changes trigger a coalesced regional review. Delivery noise does not. On a threat, death, route failure or cash change the immediate layer still checks actual workers, reservations, orders, paths, inventory, sites and hostiles before acting. Funding uses current stock and commitments each tick. A budget refusal cannot disable defense, evacuation, mining access, critical replacement, downgrade protection or event accounting.

## Owned-room defense (#151)

Threat checks, emergency refueling and combat run every tick. Read `defenseReport()` for current decisions and `cpuReport().profile` for an already-active sample. The exclusive ledger separates `defenseAssessment` (target and tower estimates), `defenseCoordination` (force and sponsor selection), `defenseDispatch` (incident and remote decisions), `defense-supply` (emergency carrier turns) and `defense` (tower, guard, evacuation and defender execution). Path searches remain under `routes`.

The frozen `core.config.defense` settings include a six-sponsor shortlist, two accepted spawns, 50 useful ticks after arrival, a 25-tick fighter lifetime reserve and a five-tile staging distance. Among viable teams of equal recruit count, 100 energy trades against one tick of arrival time. The focus tie margin is two ticks. The emergency, recovery and routine tower thresholds are 20, 10 and 50 shots.

Full decisions are disposable. The planner recomputes tower state, threats, usable parts, defenders, sponsorship and arrivals each tick. It caches up to 128 body sets and 128 spawn route estimates per VM. Successful estimates expire after ten ticks and recheck room status, exits, transit safety and visible structures. A failed search retries after three ticks or sooner on changed visibility, exits, safety or structure counts. Moving fighters check a complete path independently. Review `SEARCH_LIMIT` and `NO_ROUTE` alongside actual travel. A busy exit can change before the next estimate.

### Repeated work under #148

- `intervals.guardRetry` starts at 5 ticks and doubles to `intervals.guardRetryMax` (20). Only failed travel to a different room by a spawn guard qualifies. An armed contact or current threat at either end bypasses the wait. A change in origin tile or destination post starts a fresh attempt. A corridor opening elsewhere can take up to 20 ticks to discover. Inspect the creep's `guardRetry.next` and `guardRetry.failures`. After `guardLocalAfterFailures` (3) a ready local spawn may replace the stranded guard. A sponsor in the failed origin room cannot repeat that trip while the same failure remains active, including near expiry. A changed position or post invalidates that evidence.
- `intervals.buildProof` (5 ticks) caps reuse of a builder's successful static site check. Site order, emergency priorities, movement and collisions remain live. The previous move must have succeeded and reduced range to the same site.
- Source terrain reuse requires consecutive observations. No new survey timer or permanent terrain data in Memory. Fresh structures are checked on every sighting.

## Identifying repeated searches (#156)

In a disposable world, set `Memory.enclave.profileRoom = "E41S17"` before arming a new window with `Memory.enclave.profileTicks = 30`. Use the room you want to inspect. Delete `Memory.enclave.profileRoom` before starting an unrestricted window. This setting filters the actor ranking only. Whole-shard accounting stays active for the same window. The profiler stops automatically and keeps a single frozen report. No creep memory is written by these diagnostics.

These console expressions read the latest sample without arming the profiler or issuing intents.

```js
cpuReport().profile?.actors?.filter(a => a.role === 'spawnGuard')
cpuReport().profile?.actors?.filter(a => a.caller.endsWith('/worker.reachable'))
cpuReport().profile?.actors?.filter(a => /mining\.|yield\.move/.test(a.caller))
cpuReport().profile?.actors?.filter(a => /defense|defender/.test(a.caller))
```

Each row groups an actor, physical room, role, caller and operation. Spawn estimates and other work without a creep are shared. The instrumented paths include territory routing, defense dispatch and travel, local work, remote travel, mining assignments, traffic swaps and worker reachability. Uninstrumented paths remain in the parent ledger.

- `routes` counts map searches. `tiles` measures explicit tile searches. `reach` covers static access checks. `intent` measures movement commands including any pathfinding hidden inside native `moveTo`. An accepted command does not prove that the creep moved.
- `calls` excludes cache hits. `hits` includes avoided calls such as guard backoff. `opsSamples` counts results providing an operation count. APIs such as `findPathTo` omit it. `incomplete` includes failed searches and rejected movement codes. `repeated` counts consecutive failures for the same recorded request signature. A successful request clears that signature. Long signatures beyond `failureKeyLimit` and calls without a signature are excluded from repeat detection.
- Actor CPU already appears in the exclusive section ledger. Never add actor rows or inclusive job timings to that ledger. `overhead` measures timer and ranking bookkeeping. Compare matching private worlds with profiling off and on for wall-clock impact.
- Only the top `actorLimit` rows (24 by default) survive each tick, ordered by exclusive CPU, call count and stable identity. When `truncated` is true, evicted rows can re-enter with fresh counts. Treat this as a shortlist. Narrow the next window to one room to find less expensive actors. The window survives a global reset through serialized Memory.


## CPU pressure and recovery (#157)

Read `cpuReport().pressure` for the rolling average, early reserve, reporting tail and recovery latch. Early admission subtracts both reserves and preserves the existing shard ceiling. Late planners reserve just the tail. Overdue planning can borrow a single bounded slice subject to the bucket and hard headroom. Planning slots remain staggered by room. Room visuals rotate through the available headroom after mandatory work, including observation. A single call can overrun its allowance.

Use `cpuReport().schedule` for each scheduled job's latest inclusive CPU cost (`lastCpu`), reason, wait age and next eligible tick. Job measurements restart on a global reset. The pressure estimates and pending job ages survive it. A deferred visual stays optional regardless of age. A partial draw records `VISUAL_PARTIAL` and the first undrawn index. The next admitted draw starts there, wraps around and clears its wait after a complete pass. `VISUAL_PRESSURE` indicates rolling or bucket suppression, `VISUAL_LIMIT` the current tick cutoff, `MANDATORY_RESERVE` protected work and `EARLY_LIMIT` the early shard ceiling.
