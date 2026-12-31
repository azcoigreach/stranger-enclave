# Deterministic tests and regression gates

Use the Node version in `.node-version` and install the locked development dependencies with `npm ci --ignore-scripts`. Run `npm run validate` before activating game-code changes or submitting a PR. It runs:

1. Root-module syntax/import validation and strict JSDoc static checking.
2. Behavioral tests, fixture replays, and mutation checks through Node's test runner.
3. A separate-process replay comparison across timezones, insertion orders, and runtime resets.

The GitHub Actions workflow runs the same command on pushes and PRs targeting `dev` or `main`. The job is named `Deterministic regression`. The workflow must be committed and pushed before it can run remotely. Requiring that job for merges is a separate repository branch-protection setting; this change does not configure or claim that protection. Human review still owns approval and merging.

## What is controlled

Each harness instance owns a new VM, module cache, `Game`, and `Memory`. Tests specify `Game.time`, CPU readings, room objects, energy, and action return codes. Runtime code has no Node/network imports in the harness. Ambient `Math.random()`, `Date.now()`, `Date()`, and `new Date()` calls fail and are recorded, so a fault boundary cannot silently hide nondeterministic behavior from the replay assertions. If a future subsystem needs randomness, introduce an explicit reproducible seed and fixture expectations.

The replay fixtures supply tick inputs and expected outcomes; tests never derive expected outcomes from the implementation. After each fixture tick, memory is JSON-serialized and restored. A second mode also recreates the VM and reloads every game module, rebinding worker memory to the serialized state. This catches accidental dependence on disposable globals or stale memory references.

`npm run test:determinism` runs both fixtures in independent processes: UTC with ordinary insertion/order, and America/Phoenix with reversed fixture/worker insertion order and resets between ticks. It compares canonical traces containing intents, intent targets, spawn names/bodies, tasks, logs, and complete persisted memory. Object-key order is normalized; array order and values remain significant. It prints a diagnostic SHA-256 of the matching trace, not a golden digest to update blindly.

Execution-duration measurements in test output are not compared. Game CPU values are supplied by the fixture; no wall-clock performance thresholds decide whether these tests pass.

## Fixture scenarios

| Fixture | Behavior protected |
| --- | --- |
| `tests/fixtures/bootstrap-replay.json` | Initial rescue spawning, pending-spawn accounting, insufficient energy, full/empty worker transitions, action range errors followed by movement, failed-spawn retry, worker extinction, and dead-memory cleanup. |
| `tests/fixtures/priority-replay.json` | Delivery reservations shared within a tick and cleared on the next tick, upgrade/build allocation, urgent downgrade protection, and essential work under low CPU bucket. |
| `tests/fixtures/memory-v1.json` | Existing territory, colony state, worker memory, and counters survive schema migration. |

Replay input ticks can skip time. They are supplied observations, not an engine simulation. Successful action return codes do not automatically spend energy, complete movement, create creeps, or resolve construction. Each next-state change is explicit fixture data. Movement/path mocks and the constant subset are deliberately limited. Local engine scenarios remain required for real intent resolution, pathfinding, combat, CPU behavior, and sustained colony progression.

## Proving the assertions detect bugs

`tests/mutation.test.js` substitutes four faulty implementations in the test VM: oversized recovery bodies, disabled downgrade protection, duplicate delivery allocation, and falsely successful spawn reporting. Each must fail its intended behavior assertion. Syntax failures, missing source anchors, or unrelated runtime errors do not count as successfully detecting the bug.

Mutations never modify repository game files, including in this live-synchronized workspace. When a refactor changes a mutation's target, review and update that small sentinel explicitly. It must not silently stop running. These checks sample critical regressions; they are not a complete mutation-coverage claim.

## Rules for future changes

- For a bug fix, capture a minimal failing example before changing behavior, then keep that example as a regression test.
- Add assertions for observable outcomes and important failure paths. Prefer focused invariants over snapshots of incidental implementation details.
- When behavior intentionally changes, explain any fixture or expectation changes in the PR. Do not regenerate expectations from current bot output just to make tests pass.
- Keep fixtures independent of the active localhost world, network availability, wall time, unseeded randomness, and prior test execution.
- Preserve saved-memory fixtures when adding migrations. Compare behavior with and without a global reset for stateful systems.
- Add a saved local-server scenario when mock behavior cannot represent the bug accurately. Record engine/mod versions, code revision, seed where controllable, interventions, and outcomes.
- Stage changes outside the watched script directory. A passing unit suite is required evidence, not permission to skip appropriate local-server validation.

## Current evidence

On November 21, 2026, `npm run validate` passed all 47 tests and the separate-process trace comparison in both staging and the installed repository on `feature/core-bootstrap` (uncommitted work based on `ab1a8fe1485a15a957888bfe82678f8fbca0b7e4`). Both runs produced replay digest `81c738ba119bad671e0d4883b7b6eb34738e311346dbfe4b84ff34eb16a195af`. The four deliberately faulty variants were rejected by their intended assertions. All 12 game modules still matched the previous deployment manifest. The workflow was prepared locally; no remote CI result or protected-branch enforcement is claimed.

The subsequent [economy and controller-traffic validation](validation/2026-11-21-economy-throughput.md) expands installed checks to 66 passing tests across 19 game modules. `tests/throughput.test.js` covers measured-demand staffing, completed-event accounting, partial deliveries, and controller stations. `tests/controller-traffic.test.js` reproduces enclosed carriers and verifies coordinated escape, route exclusion, resets, fatigue, terrain/connectivity, and territory constraints. Its explicit position transitions do not substitute for the real engine. The replay digest after additive economy metrics is `b4ae49040f90cc0ef6031484830f1dc8a44bd473059e62462f304a16b0ac8adf`; fixture expected outcomes were not regenerated from runtime output.

The [tower refill correction](validation/2026-11-21-tower-refill.md) brings staging and installed validation to 72 passing tests. New cases reproduce both partial-fill cutoffs and cover capacity-derived top-ups, reset behavior, spawn/extension priority, full-tower fallback, shared reservations, and ownership.

[Mining-slot validation](validation/2026-11-21-mining-slots.md) expands staging and installed checks to 83 tests across 20 game modules. It covers one-slot contention for both mining roles, traveling reservations, occupancy, topology/connectivity changes, released slots, replacement staging/counting, and reset/insertion-order stability. Existing replay expectations and mutation assertions remain unchanged; the tower-ordering mock now supplies the real structure fields `id` and `pos` needed by geometry inspection.

The [controller corridor correction](validation/2026-11-21-controller-routing.md) raises staging and installed validation to 86 tests. A captured terrain fixture and independent eight-way search reproduce the 34-step detour, check a direct approach of at most 12 steps, and verify short delivery paths to eight occupied stations. Earlier fixed-square/range-two assertions were deliberately replaced by occupied-tile protection and legal upgrade-range assertions; trapped-carrier swap and reset checks remain.

[Building reconstruction](validation/2026-11-21-building-reconstruction.md) adds deterministic destruction/rebuild scenarios and brings validation to 97 tests across 21 game modules. Coverage includes saved-tile reconstruction after resets, last-spawn loss with continued mining, observation under low CPU, missing vision, site removal/deduplication, failed requests, RCL/threat/site/CPU gates, ownership, and rejected new placements. Existing replay expected actions remain unchanged.

### Expansion fixtures

`tests/expansion.test.js` covers storage placement and delivery priorities, observed intel and mining slots, complete-route admission, block restrictions, scouting targets across resets, optional-spawn budgets, remote crew sequencing, reservation actions, pause/retreat transitions, and resolved delivery accounting. The hostile fixture in `economy.test.js` now includes a real creep-body shape because intelligence observes hostile capabilities; its tower-before-worker outcome is unchanged. Partial storage delivery has a captured failing return-mode regression. Fixture movement and spawn calls are mocked; passing these tests does not prove engine travel or sustained remote income.

`tests/storage-buffer.test.js` reproduces storage starvation from continuous worker top-ups. It covers buffered deposits, low-worker refills followed by deposits across ticks/resets, demand-limited withdrawals, spawn/tower/builder/downgrade priorities, unavailable storage, and shared delivery reservations. Test actions remain mocked; live stored energy is checked separately after activation.

Storage distribution coverage also verifies autonomous distributor replacement/pending counts, source-drop-independent withdrawals, retained cargo between refills, storage loss, and shared tower/worker delivery priority. `controller-traffic.test.js` includes distributor escape from an enclosed upgrading formation. See [storage distribution evidence](validation/2026-11-21-storage-distribution.md).


### Perimeter, links, and defense budgets

`fortification.test.js` checks the minimum-cut solver against an independent exhaustive oracle, including diagonal lanes and the maximum-interior tie break. Captured terrain plus anonymized building/source positions test hostile exclusion, friendly exits, RCL 4 gating, reserve gating, saved coordinates and interrupted-search/global-reset behavior. `rcl5-economy.test.js` covers link cooldown/capacity and worker withdrawals, combined placement, rampart emergencies, tower attack priority, engineer reserves/replacement and shared strength tiers. `remote-budget.test.js` covers multi-operation migration, per-source delivery attribution, resize hysteresis, retirement, construction-time replacements, capacity diagnostics and frontier survey priority. Live engine observations remain separate from these mocked intent tests.

The RCL 5 terrain regression also reproduces a link-adjacent formation forcing a carrier detour. It requires five usable stations, at least one next to the receiver, a short through-route and identical station selection after reset. Engineers share existing carrier station avoidance and enclosed-formation recovery, covered by a separate regression.

`mature-envelope.test.js` verifies full future capacity, lab reaction distances, safe interior reservations, explicit wall/exit setbacks, construction rejection outside the allowed area, and layout regeneration across ticks, resets, and object insertion order. `yield-access.test.js` covers ranged-worker yielding, swaps, fatigue, reset behavior, and receiver approach. `perimeter-migration.test.js` exercises approval identity, clearance-policy checks, outer strength gates, funded engineer proximity, failed demolition, construction sequencing, unrelated-wall preservation, threat/ownership/CPU/reserve/backlog gates, and observed completion across resets. These are mocked safety transitions; they do not simulate engine combat or prove completed live migration. See [RCL 5 live evidence](validation/2026-11-21-rcl5-defense-links.md).

`layout-wall-policy.test.js` reproduces old-wall resurrection after manual deletion. It verifies approved/adopted perimeter filtering across resets, new off-plan wall observation, planned-wall and spawn reconstruction, unmatched approval protection, and wall-to-rampart type changes. The follow-up validation passes 196 tests.

The same reconstruction policy now covers ramparts: four additional tests check off-plan deletion before/after migration and resets, observation filtering, continued reconstruction of planned ramparts, and type matching. All 200 tests pass; the replay digest is unchanged.

`complete-route.test.js` uses captured oxygen-side terrain obstacles and an independent eight-way connectivity oracle. Supplied incomplete-search outcomes reproduce movement toward a dead end. Tests require a complete retry route, no movement for incomplete retries, cache/reset/fatigue behavior, retained boundary/occupied-worker restrictions, and recovery when vacant reservations plus displaced workers disconnect the route. The existing engineer formation test now inspects explicit search options and still verifies that normal movement cannot override escape. All 207 tests pass; the replay digest remains unchanged. See [oxygen-side routing evidence](validation/2026-11-21-oxygen-routing.md).

The engineer transit follow-up adds regressions for a distant temporary blocker, next-step occupancy and release, safe ranged-worker yielding without overridden intents, static fallback boundary/structure costs, and loaded movement capacity in engineer spawn requests at 300/550/800/1800 energy. All 212 tests pass; replay expectations and digest are unchanged. `tools/observe-local.py` now exposes actual fatigue and the last movement reason to distinguish expected waits from path failures.

See [engineer transit live evidence](validation/2026-11-21-engineer-transit.md) for the sampled movement outcomes and the distinction between existing fatigue-limited bodies and the tested new spawn design.

`defense-scale.test.js` verifies RCL 4–8 targets, actual hit caps, shared strength milestones, reserve-limited spending, active measured income, existing-engineer funding pauses, emergency bypass, and reset equivalence. Remote regressions cover profitable routes beyond the former cutoff, unprofitable routes, spawn headroom, and existing-route reevaluation. Scout regression rejects incomplete routes while preserving authorized destinations and threat retreat. The intentionally changed historical assertions now use the new RCL 5 goal/floor and a route beyond the new maximum; four distinct ramparts replace an impossible same-tile fixture, and zero delivery expects zero net income. Startup remotes cannot fund repairs before a measured delivery window. Staged and installed validation pass 226 tests.


`traffic-progress.test.js` reproduces controller-station transit reversal, remote crews accepting incomplete paths, opposing engineer blockage, and stalled carrier retries. Additional cases protect immobile/work-position occupants, verify holds across resets and check blocked cached-path rerouting. Existing movement tests now inspect checked-path options and explicit path destinations, with the same simulated search outcomes reinstalled after a global reset. Parking/reset and two-tile oscillation recovery add two further cases. Validation passes 234 tests; replay expectations were not regenerated. The new replay digest reflects persisted movement-goal diagnostics.

See [traffic progress live evidence](validation/2026-11-21-traffic-progress.md) for the observed controller oscillation, remote recovery, and final movement sample.


Link-starvation regressions reproduce continuous spawn deficits suppressing distributor hub refills. They cover the persisted 400/800 combined-buffer refill cycle, spawn recovery, tower emergencies, storage reserves, missing infrastructure/haulers, and shared link delivery reservations while source haulers keep spawn priority. Staged and installed validation pass 237 tests with the previous deterministic replay digest unchanged.

See [link feeding evidence](validation/2026-11-21-link-feeding.md) for observed sender/receiver energy and controller progress.


Remote reservation scheduling adds three regressions: an unreserved second operation precedes extra hauling in the first; banked reservation defers replacement until expiry approaches without duplicating pending reservers; missing essential remote transport/mining beats optional reservation across rooms. The existing sequence assertion intentionally changes to first hauler → miner → reserver → additional haulers. Staged and installed validation pass 240 tests; deterministic replay digest is unchanged. See [reservation evidence](validation/2026-11-21-remote-reservation.md).


`version.test.js` covers one banner per runtime, repeated banners after global reset, persistence through Memory serialization, visibility on initialization failure and use of the deployed version module. Metadata checks reject mismatched runtime/package/lock versions. Operational replay excludes only `[enclave:startup]` banners because their frequency intentionally depends on reset frequency; all other logs and prior expected game actions remain compared.


### Mobile defense

`mobile-defense.test.js` covers observed boosts/active parts, affordable bodies, tower support, interception deadlines and lifetime, home/remote priority, shared spawn arbitration, accepted spending and loss caps, pending names, safe fallbacks, partial/forbidden routes, civilian work preemption, combat/escort actions, original-health fitness, dead-memory cleanup, and return after fresh vision. A 32-tick replay compares full defense/evacuation memory with and without serialization/global resets and reversed insertion order. Existing tower-before-worker assertions remain unchanged; their tower mock now exposes `isActive()`, and the intel fixture supplies the real hostile identity/position fields required by richer observations.

The optional `node tools/check-defense-engine.js /path/to/node_modules/@screeps/engine` executes installed engine attack, healing, tower, body damage and movement processors against an in-memory world. Its fixture-only driver provides constants and no-op notifications, with no database/network API. It never connects to the running world. It clears transient `_oldHits` between fixture ticks to reproduce the engine's fresh object loading. Fixed combat positions and supplied evacuation paths make this a processor integration check, not a live raid or whole-world movement/CPU test. See [recorded evidence](validation/2026-11-22-mobile-defense.md).

### Early remote mining, reserve recovery and claim funding (#63, #64)

The disposable two-room fixture in `bootstrap-priorities-world.py` supports `early-remote`, `reserve-recovery`, and `claim-ready`. Run each with `tools/run-private-world.py` using a new directory and unused port pair. On December 9, 2026, engine 4.3.0-beta ran the following scenarios against the feature branch. Observations were sampled every 25 ticks. All four runs logged one driver error parsing initial room-status data and proceeded through the requested final tick. Sampled bot alerts were empty at the endpoints.

| Scenario | Duration | Observed outcome |
| --- | ---: | --- |
| RCL 3, 800 spawn capacity, no storage | 1,800 ticks | 2,700 remote energy delivered at home. Controller gained 24,578 progress. |
| RCL 5, two home sources, empty storage, GCL capped, dev baseline `97261d9` | 4,600 ticks | 250 stored, zero remote sources, 61,206 controller progress. |
| Same RCL 5 setup, feature branch | 4,600 ticks | 53,947 stored, 32,667 confirmed remote energy delivered, 24,427 controller progress. First sample above 50,000 was tick 3,350. |
| RCL 5, 47,000 starting energy, account granted a free GCL slot at the first sample | 1,800 ticks | Storage first sampled above 50,000 at tick 200. Mission visible by tick 350. Neighbor owned by tick 400. First-spawn support still active at tick 1,800. |

The baseline and updated RCL 5 runs started with the same seeded structures and workforce. Over the 4,600 ticks, source-hauler deposits increased from 36,670 to 71,827. Distributor withdrawals increased from 36,189 to 44,000. Storage also received remote imports, and other withdrawals can affect its balance. These scenarios exercise resolved engine intents. The claim fixture uses a seeded workforce and tests acquisition and support startup. Child independence and sustained official-shard results require separate evidence.

### Planned defenses and neutral passages (#73)

In the disposable RCL 5 `defense-start` scenario, the home started with 9,900 stored energy, both links and a saved two-tile perimeter. Both the wall and the rampart existed by the tick 75 sample, with 8,550 energy still in storage. In the `passage-world.py` variant `survey-access`, the observer revealed a neutral controller behind 48 walls. The passage worker opened one wall by tick 24. The other 47 retained their initial hit points through tick 100. Both game runs recorded the launcher's initial room-status parse error and completed with empty bot alerts.

### Walled remote entrances (#81)

In the disposable `passage-world.py` variant `open-entrance`, a miner starts inside a disconnected border pocket. The hauler and reserver start in the sponsor room. Run through tick 160, then run `node tools/check-passage-world.js <samples.jsonl> open-entrance` to verify escape, arrival at the source, a resolved storage transfer, controller reservation and intact walls. The sealed-wall variant separately checks a single dismantle and reuse of the opening.

### Scout exit recurrence (#85, follow-up to #57)

Run `python3 tools/run-private-world.py <server> scout-exit-world.py <new-directory> survey <unused-port> 60` with two free consecutive ports. The scout starts at (0,25) in a neutral neighbor with the owned room visible and all other targets blocked for 500 ticks. Check `samples.jsonl` for an interior position by tick 2, continued residence in the neutral room and empty alerts. The fixture sets the initial assignment once and runs the full bot each tick.

With stock engine 4.3.0 and no mods, baseline `3d18565` crossed the exit on all 29 transitions through tick 30. The repair moved to (1,26) by tick 2 and stayed there through tick 60. The deterministic suite covers CPU deferral, all four edges, retreat, path rejection, retry expiry and resuming surveys after a global reset.

### Scouting after an Invader core expires (#99)

Run `python3 tools/run-private-world.py <server> scout-core-world.py <new-directory> survey <unused-port> 65`. The two-room fixture starts with the scout at home and an expired core warning for its neutral neighbor. The room has one source and no remaining core. On stock engine 4.3.0, baseline `c5d748e` kept the same home position and stale observation for all 65 ticks. The repaired scout entered the neighbor on tick 9, observed the source and cleared the NPC flag. The final observation was current at tick 65 and bot alerts were empty. The regression suite also exercises an occupied room, retreat, resuming an established mine and routing through a neighboring sponsor after a reset.

### Scout handoff at abandoned walls (#102)

Run `python3 tools/run-private-world.py <server> scout-wall-world.py <new-directory> live-strength <unused-port> 9600`, then `node tools/check-passage-world.js <new-directory>/samples.jsonl scout-wall`. The four rooms contain a separate survey west of home and a campaign survey beyond an abandoned barrier to the east. The scout starts inside the blocked entrance. The colony has no observer. The checker requires a visit to the western survey before work finishes, multiple paid workers, one cleared wall, unchanged hits on the other 47 walls, and a scout reaching the eastern survey through the opening.

### Territorial controller signs (#84)

Run `python3 tools/run-private-world.py <server> room-signs-world.py <new-directory> signs <unused-port> 1100`. The fixture starts with empty signs, an upgrader near the owned controller and a reserver next to an unreserved mining controller. It seeds a single active remote assignment and runs the full bot. The console observer samples the resolved controller signs, reservation and bot alerts.

With stock engine 4.3.0 and no mods, the colony wrote 🟢 ◇ at tick 1, 🟢 🔶 at tick 301, and 🟢 🔷 at tick 619. The remote gained a reservation, wrote 🟢 ◇ at tick 2, then 🟢 🔶 at tick 1001. Both sign timestamps held through tick 1100. The final sample still showed an active reservation and all sampled bot alert maps were empty. A browser rendering of the installed Steam client’s controller-properties template using the resolved sign samples showed legible circles and all three quota diamonds at the normal sidebar width. [Controller panel captures](validation/room-signs-84.png)

### First-spawn guard interception (#91)

Run `tools/run-private-world.py` with `spawn-guard-world.py`, variant `intercept`, two free ports and 60 ticks. A single RANGED_ATTACK/MOVE guard starts beside a 780-progress spawn site. A MOVE-only player scout crosses the room toward the site. The observer checks that the guard moves immediately, damages the scout before it gets within three tiles of the site, clears the room, and returns to post with the site intact.

On stock engine 4.3.0, the previous guard lost the site on fixture tick 37. With interception, the first hit resolved 18 tiles from the site, the scout was gone on tick 28, and the guard returned on tick 39. A separate replay using the E41S17 terrain and the scout's recorded approach from shard0 ticks 79796668–79796708 gave a first hit at 19 tiles, clearance on fixture tick 30, and return on tick 43.

### Owned-room industry (#40, #42, #43, #44)

Use `python3 tools/run-private-world.py <server> industry-world.py <new-directory> <variant> <unused-port> <ticks>` with two free consecutive loopback ports. Run `node tools/check-industry-world.js <new-directory>/samples.jsonl` to check the resolved structures, deposits, receipts and reset. The fixture seeds two owned RCL 6 rooms and an adopted footprint. Each tick runs the full bot. These stock engine 4.3.0 runs used no mods.

| Variant | Setup and result |
| --- | --- |
| `unassisted`, limit 32,000 | Started with 800,000 storage energy, two sources and zero industry buildings at home. The supplier terminal started stocked. Workers completed all five sites at full construction cost by tick 15,460. By tick 15,757 storage held 20 UH2O, the miner had delivered 40 O, and confirmed receipts totaled 40 H and 20 U. |
| `funding`, limit 8,500 | Started with 99,500 storage energy against a 100,000 floor. The colony saved for the 105,000 extractor threshold, placed the first site by tick 571 and delivered 24 O by tick 989. Site progress was unassisted. |
| `construction`, 1,300 | The fixture fast-forwards each accepted site's progress to 500 remaining. Builders must clear occupied sites and finish them. The home starts without industry creeps. All five structures completed, and the colony spawned its mining and hauling crews, imported reagents and deposited 20 UH2O. |
| `progression`, limit 5,000 | The fixture advances the controller from RCL 5 through 8 and fast-forwards site progress to 500 remaining. The bot placed zero industry sites at RCL 5, completed three, six and ten labs at successive levels, built its factory at RCL 7, and finished the observer and power spawn at RCL 8 by tick 1,093. |
| `batch`, limit 10,000 | The home starts with 500 of each parent reagent in its input labs, raw stock for another batch and an order for 1,000 UH2O. The checker requires the first 500 units to accumulate in an output lab across an unarmed hostile visit and a runtime reset, production of both intermediates for the next batch, and all 1,000 units deposited in storage. |
| `operations`, 600 | Seeded industry creeps, an extractor and three labs with 10 Z contaminating one input. The supplier stages minerals and fee energy from storage. The fixture downgrades home to RCL 5 after the first harvest and restores RCL 6 after a resolved storage deposit. After depletion, it shortens the regeneration timer once. The miner restarted and stopped at target, the hauler drained 10 Z, and finished stock reached 20 UH2O. |
| `fees`, 100 | The supplier holds 40 H and one energy in its terminal, with storage at its 100,000 energy floor. It sends 30 H to the adjacent room, confirms the receipt across a runtime reset, and waits for more fee energy. |

The observer requests a runtime restart on the first site or shipment, or during the first production run in the batch scenario. Each checked run reached generation two with empty bot alerts. Deterministic tests cover disconnected and alternate suppliers, market action contention, a full destination, insufficient fees, failed dispatch, a lost courier, boost-lab exclusion, unavailable outputs and the RCL 5–8 build limits. The unmodified private runtime exercises its standard terminal rules. Network outages use a fixture for the official room-pair API.

### Neighbor relief and terminal defense

Run the stock private launcher with `python3 tools/run-private-world.py <server> colony-relief-world.py <new-directory> <variant> <unused-port> <ticks>`. Each variant uses a funded donor, a relocated spawn saved in the neighboring room, and ordinary engine costs. In `relief` (4,000 ticks), check that a sponsored generalist arrives and that the young room finishes its tower. In `ground` (700 ticks), check that a carrier delivers into the RCL 5 room's empty storage and returns for another load. In `raid` (220 ticks), a twelve-ATTACK raider advances on the recipient's terminal. Check the transaction receipt, empty tower refill, attacker damage and removal, terminal hits and incident clearance. Compare the donor's stored energy with its floor throughout.

### Regional growth, claim handoff and energy trading (#106)

Use a new disposable directory and two unused consecutive loopback ports for each row. Run `python3 tools/run-private-world.py <server> <fixture> <directory> <variant> <port> <ticks>`, then `python3 tools/check-regional-growth.py <variant> <directory>/samples.jsonl`.

| Fixture | Variant | Ticks | Outcome checked |
| --- | --- | ---: | --- |
| regional-growth.py | regional | 8,500 | A frontier mine finances an enclosed terminal colony and its pre-storage neighbor. Check three creep lifetimes of remote deliveries and crew costs, actual terminal and ground receipts, progress in all original rooms, a route interruption, a reset, and the claimed mine's completed first spawn. |
| remote-buffer.py | buffer | 2,300 | A pre-storage room with completed essential buildings and a recorded slow unloading window builds its own container. Remote haulers deliver to it and the controller progresses. |
| growth-market.py | purchase | 1,300 | The buyer starts with zero terminal energy, stages the fee and buys from a real second player's standing sell order. Compare settled energy, transport fee, credits and effective price. |
| growth-market.py | bid | 1,000 | A second player fills the colony's finite bid in installments. Check the full purchase cost including the listing fee, zero remaining obligation and one accounting entry per fill across a reset. |
| growth-market.py | sale | 1,200 | The seller stages native mineral stock from storage, sells the surplus and retains its 3,000-unit target. Compare sale receipts, fees and credits. |

The regional scenario seeds a working mine and charges its two initial bodies against the three-cycle result. A ten-tick visitor interrupts the mine at tick 900. The fixture enables the next GCL slot after tick 4,600. Building and controller progress use ordinary engine costs. The buffer fixture starts from a saved 500-tick unloading sample. The market fixture seeds a price history and account funds. Counterparty orders and deals run through the engine. These scenarios use the stock terminal network. Disconnected counterparties and an order book changing between scans are exercised by deterministic fixtures.

On stock engine 4.3.0 the regional mine delivered 19,553 energy against 13,750 of crew costs in the first 4,500 ticks. The new room had a completed spawn at the tick 6,100 sample. By tick 8,500 the interior room had received 63,520 through its terminal, delivered 3,105 to its pre-storage neighbor and recovered from a low of 99,150 in storage to 109,078. The donor used both income and accumulated stock, staying above its reserve floor at every sample. All three original rooms recorded controller and building progress. The donor still had a negative operating balance and remained ineligible to sponsor another claim.

In the separate buffer scenario, remote haulers deposited 3,348 energy in the new container and controller progress reached 14,993. The direct market purchase settled 4,822 energy, consumed 159 energy for the deal and cost 433,980 credits. The standing bid settled all 5,000 units for 603,750 credits including its listing fee. Two sales of surplus hydrogen earned 360,000 credits, used 60 energy for fees and left 3,000 hydrogen in the colony.

### Expansion economy baseline (#108, #109)

Use the same fixture wrapper with the merged #107 game modules and the reporting build. The launcher creates a new database for each run. From the reporting worktree, set `server` to the installed private server directory and `lab` to a new scratch directory. Use unused loopback port pairs.

```sh
lab=$(mktemp -d)
git worktree add --detach "$lab/base" 7c8eb243fb5790825ae8cfb4a2d54c63a3b25945
cp tests/fixtures/{regional-growth.js,regional-growth.py,block-observation.py} "$lab/base/tests/fixtures/"
python3 "$lab/base/tools/run-private-world.py" "$server" regional-growth.py "$lab/base11" footprint 33210 4500
python3 tools/run-private-world.py "$server" regional-growth.py "$lab/candidate11" footprint 33212 4500
python3 tools/check-economy-baseline.py "$lab/base11/samples.jsonl" "$lab/candidate11/samples.jsonl"
```

Repeat the pair with variant `observation` for #107's three-colony fixture, using new database directories. Run the `purchase` scenario and checker above to verify actual paid energy, credits and fees against a second player's sale. The baseline checker compares starting RCLs, reset, interruption, CPU, spawn occupancy and donor deliveries. It reconciles the three contiguous 1,500-tick reports with the engine observations. Record the engine and runtime versions, revisions, CPU limit and tick range alongside the output. Compare policy on identical replay inputs. Separate engine runs can diverge through path choices and optional CPU gating.

The eleven-room fixture reflects shard0 at tick 79,911,761. It preserves the relative positions, 18 local sources, two RCL 2, three RCL 3, three RCL 4 and three RCL 6 colonies. E43S18 maps to W7N6, E42S18 to W8N6 and E43S17 to the interrupted W7N7 mine. Three other historical mining destinations are available. Workers, infrastructure, reserves, terrain and room connections are fixture inputs. Both builds start with the same funded miner and hauler, which cost 1,550 energy before the observation. The reset is requested at 600, the ten-tick visitor at 900 and the experiment stops before the GCL increase at 4,600.

The [recorded comparison](validation/2026-12-22-expansion-economy.md) includes the three measured windows, CPU peaks, spawn utilization, stock trends and retained Memory size.

To investigate differences between independent runs, the footprint wrapper also records the accepted spawn tick, cost, reason and remaining reservation for each seeded mine purchase. Compare repeated 4,500-tick runs of the *same* build as a control. Net for this fixture is the original operation’s delivered counter less its accepted spawn spend and the two seeded bodies (1,550 energy).

For a same-input comparison, the stock 4.3.0 runner can also capture the inputs to those purchases, the reset, the interruption and window transitions. From the reporting worktree, with the `server`, `lab` and instrumented `$lab/base` checkout created above, run:

```sh
here=$(pwd)
git worktree add --detach "$lab/original117" 913d0f1
mkdir "$lab/inputs"
COMPARE_WORLD="$lab/traced107" COMPARE_INPUTS="$lab/inputs" \
  NODE_OPTIONS="--require=\"$here/tools/capture-economy-ticks.cjs\"" \
  python3 "$lab/base/tools/run-private-world.py" "$server" regional-growth.py "$lab/traced107" footprint 33520 4500
"$server/resources/node" --no-node-snapshot tools/compare-economy-intents.cjs \
  "$server" "$lab/traced107" "$lab/inputs" "$lab/base" "$lab/original117" "$here"
```

The replay runs each build in a fresh engine isolate on the same terrain, room objects, event logs, markets, bucket and serialized Memory. Fixed CPU readings of 10 and 220 exercise both sides of the 210-CPU optional-work gate. It compares the complete native intent list and all Memory except the observation ledger. Replay outputs stay offline. The unmodified CPU readings in the independent runs measure actual workload.

### Shadow growth policy (#110)

Run `npm run validate` for the policy fixtures, including RCL1–8, blocked and interrupted sources, startup and receipt accounting, import capacity and serialized resets. Use two fresh footprint worlds and the stock-server path described above for the native comparison.

```sh
here=$(pwd)
lab=$(mktemp -d)
git worktree add --detach "$lab/base" 736c80d202f92e40db50859591522fce819a72a4
mkdir "$lab/inputs"
COMPARE_WORLD="$lab/baseline" COMPARE_INPUTS="$lab/inputs" \
  NODE_OPTIONS="--require=\"$here/tools/capture-economy-ticks.cjs\"" \
  python3 "$lab/base/tools/run-private-world.py" "$server" regional-growth.py "$lab/baseline" footprint 33630 4500
python3 tools/run-private-world.py "$server" regional-growth.py "$lab/candidate" footprint 33632 4500
python3 tools/check-economy-baseline.py --shadow-policy "$lab/baseline/samples.jsonl" "$lab/candidate/samples.jsonl"
"$server/resources/node" --no-node-snapshot tools/compare-economy-intents.cjs \
  "$server" "$lab/baseline" "$lab/inputs" "$lab/base" "$here"
"$server/resources/node" --no-node-snapshot tools/compare-economy-intents.cjs --policy-parity \
  "$server" "$lab/baseline" "$lab/inputs" "$lab/base" "$here"
```

The first replay exercises the actual version transition. The second supplies the baseline version module to both builds so both see the identical mature observation ledger. It calls the public room and regional reports, verifies byte-identical serialized Memory across the calls, then compares native intents and the complete resulting Memory including the ledger. To check an advisory-only review correction, pass the reviewed policy checkout between the baseline and the candidate in both commands. The report replay also compares each owned room’s desired source equivalents between the two policy builds on every captured input. Both modes exercise the high CPU deferral gate. The live fixture measures the extra regional policy computation and all room computations separately after the bot's normal turn every 100 ticks. The checker reconciles the policy rates with the underlying retained observation windows.

### Mine investment and reserve recovery (#111)

Run `npm run validate` from the topic checkout. The investment, remote-budget, industry and claim-mission regressions cover migration, funding gaps, disjoint cash, real body and reservation costs, revalidation, expiry and repayment. The recovery fixture starts with an established RCL4 workforce, 1,300 spawn capacity, a 20,000 emergency floor and a 75,000 target. The ordinary and tight seeds have 24,500 and 21,500 storage energy. The control removes the neighboring source. The engine resets at tick 600 and introduces a hostile at 1,900. The eleven-room case retains the existing intervention at 900.

Use two disposable worktrees. The harness on both sides must be identical. Each launcher needs two unused loopback ports. Set `server` to the local stock launcher directory.

```bash
here=$(pwd)
lab=$(mktemp -d)
git worktree add --detach "$lab/base" 153265aa5204b7f7370fa9e8d73a8820fd5b9542
cp tests/fixtures/{regional-growth.js,mine-investment.py,mine-investment.js} "$lab/base/tests/fixtures/"
mkdir "$lab/inputs"
python3 "$lab/base/tools/run-private-world.py" "$server" regional-growth.py "$lab/base11" footprint 33500 4500
COMPARE_WORLD="$lab/head11" COMPARE_INPUTS="$lab/inputs" NODE_OPTIONS="--require=$here/tools/capture-economy-ticks.cjs" \
  python3 tools/run-private-world.py "$server" regional-growth.py "$lab/head11" footprint 33502 4500
for variant in recovery tight; do
  python3 "$lab/base/tools/run-private-world.py" "$server" mine-investment.py "$lab/base-$variant" "$variant" 33504 6000
  python3 tools/run-private-world.py "$server" mine-investment.py "$lab/head-$variant" "$variant" 33506 6000
done
python3 tools/run-private-world.py "$server" mine-investment.py "$lab/control" control 33508 6000
python3 tools/check-mine-investment.py --footprint "$lab/base11" "$lab/head11" \
  --recovery "$lab/base-recovery" "$lab/head-recovery" "$lab/base-tight" "$lab/head-tight" --control "$lab/control"
"$server/resources/node" --no-node-snapshot tools/compare-economy-intents.cjs --report-isolation \
  "$server" "$lab/head11" "$lab/inputs" "$here" "$here"
```

The stock replay runs the candidate twice on each captured input at ordinary and deferred CPU levels. One copy additionally queries every room and regional report. All native intents and the full serialized Memory must match. The verifier reconciles accepted crew purchases with the settled observation ledger, checks the minimum recovery-room bank on every tick, and requires actual delivery and repayment after investment. For repeatability checks, add independently seeded footprint directories to `--footprint`.

### Regional scouting and intelligence coverage (#123)

Run `node --test tests/regional-scout.test.js` for sponsorship, accepted spawn visibility, exclusive assignments, reset recovery, fair rotation, alternate approaches, pressure and read-only reporting. Existing expansion tests cover former cores and passage safety.

Use two isolated checkouts and new disposable directories. Copy `tests/fixtures/regional-survey.{py,js}` from the candidate into the control checkout. Run the same fixture from each checkout, using distinct free loopback ports and the stock launcher. A complete comparison uses 4,500 consecutive samples from both worlds.

```sh
python3 tools/run-private-world.py "$server" regional-survey.py "$control_world" regional 23140 4500
python3 tools/run-private-world.py "$server" regional-survey.py "$candidate_world" regional 23144 4500
python3 tools/check-regional-survey.py "$control_world/samples.jsonl" "$candidate_world/samples.jsonl"
```

The first command runs from the control checkout and the others from the candidate. The `interrupted` variant adds a neutral campaign objective and a productive mine awaiting vision in W7N5. Run for 1,800 ticks on each build and compare actual room visibility. Run the 9,600-tick abandoned-wall scenario above to verify independent surveys, paid opening work and reuse by a scout. The multi-scout check compares actual scout positions with the room's current survey tick.

For the #124 review rerun, the regional fixture gives every sponsor five 50-energy extensions and two viable bootstrap workers. Their lifetime is held constant across the comparison. The fixture isolates scouting and ranking from local economic demand. The spawn arbitration regression exercises the real coordinator with a higher-priority local request. Use the same fixture files on both branches.

Run the following additional variants on the corrected checkout, each with its own new world directory and unused port. Check each result with `python3 tools/check-scout-recovery.py <variant> <world>/samples.jsonl`.

| Variant | Ticks | Outcome checked |
| --- | ---: | --- |
| `split` | 3,300 | Repeated complete sweeps across three disconnected components of different sizes |
| `stranded` | 1,800 | Original sponsor captured, one replacement after the grace period, surviving scout reaches the healthy sponsor through a reopened route |
| `campaign-only` | 800 | Independent reconnaissance, one purchase and repeated visits separated by cooldowns |
| `campaign-capacity` | 80 | Three routine scouts and a leased probe at startup. The missing sponsor makes one accepted purchase while the probe is still assigned. |
| `corner-recovery` | 120 | Restore a southbound reversal at (1,48). Only the southbound edge cools and the native scout travels west. |
| `campaign-danger` | 1,450 | Native armed encounter, progressive retries, survival and fresh observation after the hostile leaves |
| `interrupted` | 1,800 | First observation, subsequent 500-tick compliance and longest return interval for the productive mine |

Retain the full-bot 9,600-tick abandoned-wall test as well. The paired 4,500-tick checker reports worst age after discovery, independent complete sweeps, per-sector freshness over the last 1,500 ticks and the number of long-distance priority assignments. Owned rooms are excluded from freshness compliance. A room with no observation fails its age objective.

### Highway transit (#133)

Run `node --test tests/highway.test.js tests/regional-scout.test.js` for deterministic route, threat, boundary, cooldown, lease and cancellation checks. These tests supply positions and PathFinder results. For native crossing and reset evidence, use three new directories and six unused loopback ports. Set `server` to the stock launcher installation. Run from an isolated candidate worktree.

```sh
lab=$(mktemp -d)
git worktree add --detach "$lab/base" 37257d35547c695c77cd9cf1a36d83e534462926
cp tests/fixtures/highway.{py,js} "$lab/base/tests/fixtures/"
python3 "$lab/base/tools/run-private-world.py" "$server" highway.py "$lab/dev" comparison 29342 1500
python3 tools/run-private-world.py "$server" highway.py "$lab/candidate" comparison 29344 1500
python3 tools/run-private-world.py "$server" highway.py "$lab/recall" recall 29346 210
python3 tools/check-highway.py "$lab/dev" "$lab/candidate" "$lab/recall"
```

The comparison runs the complete bot tick with the same seeded colony and scout. Both worlds request a runtime restart at tick 70. Only the separate recall scenario replaces the scout's assignment at tick 71 with an orphaned supply role. The checker compares observations to resolved positions, checks the return and reports CPU and serialized Memory. See [fixture scope and results](validation/2026-12-25-highway.md).

### Local mining access (#139)

Run `node --test tests/mining-access.test.js tests/mining-slots.test.js tests/throughput.test.js` for deterministic swaps, handoffs, pickup and staffing. The mock resolves reciprocal steps explicitly. Use the stock engine to verify real positions, harvest events, deliveries and replacement spending.

Run from the candidate worktree with `server` set to the stock launcher directory. Choose unused loopback ports. The control runs the same fixture with unchanged #146 game modules.

```sh
lab=$(mktemp -d)
git worktree add --detach "$lab/base" 960bdc8a348d5db72f74ad9da895ebb1ae6dc985
cp tests/fixtures/mining-access.{py,js} "$lab/base/tests/fixtures/"
python3 "$lab/base/tools/run-private-world.py" "$server" mining-access.py "$lab/dev-blocked" blocked 32170 3501
python3 tools/run-private-world.py "$server" mining-access.py "$lab/fixed-blocked" blocked 32180 3501
python3 "$lab/base/tools/run-private-world.py" "$server" mining-access.py "$lab/dev-healthy" healthy 32174 3501
python3 tools/run-private-world.py "$server" mining-access.py "$lab/fixed-healthy" healthy 32184 3501
python3 tools/run-private-world.py "$server" mining-access.py "$lab/reverse" reverse 32194 65
python3 tools/check-mining-access.py "$lab"/{dev-blocked,fixed-blocked,dev-healthy,fixed-healthy,reverse}
```

The observer requests a VM restart after tick 400. The short reverse case changes the miner name to sort before the haulers. Keep the final sample to measure 3,500 resolved ticks. See [scope, measurements and limitations](validation/2026-12-25-mining-access.md).

### Whole-bot CPU (#148)

Run `node --test tests/cpu.test.js` for deterministic operation limits, dispatch viability, nested accounting, serialized reset continuity and scheduling. The full validation suite also exercises changed exits, route threats, blocked tiles, clearances and emergency work. Host timing is reported separately from CI.

Run the stock launcher in new directories with unused loopback ports. Use an absolute path for `server`. Both revisions read the same candidate fixture. The wrapper calls the bot once per tick. It excludes its own measurements and fixture setup from the timed interval. No official-server access is needed.

```sh
lab=$(mktemp -d)
fixture="$PWD/tests/fixtures/cpu-world.py"
git worktree add --detach "$lab/base" 3f986f11db3184feb4901b99402da4cb14c03fc0
python3 "$lab/base/tools/run-private-world.py" "$server" "$fixture" "$lab/control" normal 35600 1500
python3 tools/run-private-world.py "$server" "$fixture" "$lab/candidate" normal 35602 1500
python3 tools/check-cpu.py --paired "$lab/control" "$lab/candidate"
python3 "$lab/base/tools/run-private-world.py" "$server" "$fixture" "$lab/before" trace 35604 220
python3 tools/run-private-world.py "$server" "$fixture" "$lab/after" trace 35606 220
python3 tools/run-private-world.py "$server" "$fixture" "$lab/profile" profile 35608 105
python3 tools/run-private-world.py "$server" "$fixture" "$lab/quiet" quiet 35610 220
python3 tools/run-private-world.py "$server" "$fixture" "$lab/poll" poll 35612 220
python3 tools/check-cpu.py "$lab/before" "$lab/after" "$lab/profile" "$lab/quiet" "$lab/poll"
```

For historical controls substitute `37257d3` and `960bdc8` as detached bases and compare the first 220 normal ticks. The 12-room seed has five remote crews, 85 remembered rooms and an unseen objective behind a highway. A hauler occupies the only walkable tile beside one source. The observer requests a reset after tick 600, introduces an attacker after tick 900 and a ranged attacker and healer after tick 1,000. GCL is deliberately below the seeded owned count. The exercise tests claim ranking and the cap, without authorizing a new claim.

`trace` wraps selected functions in the disposable VM and records exclusive CPU and operation counts. `profile` uses the deployed-code profiler for the first 100 ticks. `quiet` skips the dedicated remote CPU timing calls only. `poll` times a serialized scout report and all room policy queries outside the loop every 100 ticks. It makes no external calls. Compare totals, gameplay, deferrals and bucket intervals with the [reference results](validation/2026-12-25-cpu.md). Investigate any gap or alert before comparing runs.

### Phase 1 defense and 15-room traces (#148)

The paired check uses the modules stored in each private launcher's database to identify regional defense. Before #152 the siege had to produce `NO_AFFORDABLE_COUNTER`. For the current 12-room seed, require `PROTECT_ASSETS` on contact, attack events after both injections, clearance verification and a later safe route. The event counter covers the whole simulated world. It cannot identify a specific tower or prove a kill. Run `python3 -B tests/test_cpu_replay.py` to test missing responses, incorrect ordering and legacy behavior.

For a separate short comparison at the live room count, use the same candidate fixture on both sides. Use a detached baseline at `58b0593` (0.2.152) in `$lab/base` and a detached candidate at `46303e8` (0.2.170) in `$lab/subject`. The instrumented trace is a diagnostic. The 1,500-tick paired acceptance run above still uses the 12-room workload and normal mode. The 15-room trace adds three RCL4 rooms with a low-stock receiver in the original block.

```sh
fixture="$PWD/tests/fixtures/cpu-world.py"
python3 "$lab/base/tools/run-private-world.py" "$server" "$fixture" "$lab/base15" trace-15 35614 120
python3 "$lab/subject/tools/run-private-world.py" "$server" "$fixture" "$lab/subject15" trace-15 35616 120
python3 tools/check-cpu.py "$lab/base15" "$lab/subject15"
```

### Processing schedules (#148)

See [CPU tuning](CPU_TUNING.md) and [validation](validation/2026-12-25-schedules.md). Use a stock launcher path, fresh private directories and unused loopback ports. The base and topic must both run the topic fixture. No live connection is required.

```sh
npm run validate
node --test tests/{cpu,scheduling,economic-passage}.test.js
lab=$(mktemp -d)
fixture="$PWD/tests/fixtures/cpu-world.py"
git worktree add --detach "$lab/base" f57a40b3ea06a3eb4fade6c4788068b4dabb74cc
compare_cpu() {
  python3 "$lab/base/tools/run-private-world.py" "$server" "$fixture" "$lab/base-$1" "$1" "$2" "$3" &
  baseline_pid=$!
  python3 tools/run-private-world.py "$server" "$fixture" "$lab/topic-$1" "$1" "$(($2+2))" "$3"
  wait "$baseline_pid"
}
compare_cpu normal-13 36930 1500
python3 tools/check-cpu.py --paired "$lab/base-normal-13" "$lab/topic-normal-13"
compare_cpu trace-13 36938 220
compare_cpu profile-13 36942 105
compare_cpu normal-20 36946 120
compare_cpu normal-24 36950 120
python3 tools/check-cpu.py "$lab"/{base,topic}-{trace-13,profile-13,normal-20,normal-24}
```

The 13-room variant adds a low-stock terminal receiver and a thirteenth colony. The larger variants add established rooms and their workforces. Unsuffixed variants retain the original 12-room population. The checker keeps the original full-run gates, requires matching room counts and duration, and checks actual internal receipts in the new full pair. It also reports median, per-room CPU, serialized length, sampled heap, section totals and per-category active room counts. The CPU wrapper excludes diagnostic calls after the loop. Short scale runs cover startup and initial supply. They end before the reset and combat events. Report any timing variance, dropped ticks or alerts.

### Coordinated owned-room defense (#151)

The deterministic fixture in `tests/regional-defense.test.js` reproduces the production positions, tower stores, active bodies and neighboring energy pools. It checks actual mocked attack, transfer, withdrawal, spawn and movement calls, limited spending, reset recovery and the console snapshot. The legacy maximum-falloff case now places the tower at range 20, and the protected-target case places the rampart on its target. The old range-five and adjacent-rampart placements no longer establish those conditions. Two sponsorship fixtures now include recovery workers, miners and carriers so they represent economically eligible sponsors.

Run outside the synchronized checkout. Set `server` to the standalone Screeps server directory. Use unused loopback ports and a new directory for each launch. Both revisions must load the topic fixture by absolute path.

```sh
npm run validate
node --test tests/{regional-defense,mobile-defense,spawn-guard,storage-buffer,cpu}.test.js
node tools/check-defense-engine.js "$server/package/node_modules/@screeps/engine"
lab=$(mktemp -d)
fixture="$PWD/tests/fixtures/regional-defense.py"
git worktree add --detach "$lab/base" dca71c81e72e40e7190d67dea0aab176a5bb41fa
compare_defense() {
  python3 "$lab/base/tools/run-private-world.py" "$server" "$fixture" "$lab/base-$1" "$1" "$2" 1500 &
  baseline_pid=$!
  python3 tools/run-private-world.py "$server" "$fixture" "$lab/topic-$1" "$1" "$(($2+2))" 1500
  wait "$baseline_pid"
  python3 tools/check-regional-defense.py "$lab/base-$1" "$lab/topic-$1"
}
compare_defense raid 37420
compare_defense pair 37424
compare_defense peaceful 37428
```

The checker requires ticks 1–1,500 without gaps, 13 rooms, cold starts at 1 and 31, and no console errors or bot alerts. Compare first damage, energy, arrivals, structure losses, hostiles, economic totals, CPU and Memory with the [recorded outcomes and limits](validation/2026-12-26-regional-defense.md). A disappearance at tick 1,041 is expiry. The fixture makes no connection to the active game.

For the PR #152 review comparison, use `dc1c7e48a76d6e98cb49193bab9fcffbe0417ac2` as the baseline. Run the same launcher commands with the `trio` and `falloff` variants for 150 ticks per revision. The short runs use the same reset at tick 30. Inspect `samples.jsonl` for defender tasks, hostile hits, spending and damage to initial assets. The 1,500-tick checker above is for the full scenarios. Both short variants should start in `COMBINED_COVER`, spend zero spawn energy and eliminate both hostiles before tick 150.

Run `node --test tests/defense-volleys.test.js` for the deterministic combat traces. The optional `node tools/check-defense-engine.js "$server/package/node_modules/@screeps/engine"` command above checks the same traces against the installed tower, attack, heal and creep tick processors. It also compares 5,760 single-tick combinations against the creep tick processor using already accumulated raw damage and healing. The shared fixture is `tests/fixtures/defense-volleys.js`. Preserve the per-tick hit and shot expectations unless a processor comparison demonstrates a change.

For medic survivability, run `node --test tests/defense-medic.test.js` and the optional engine command above. Use the same launcher with the topic fixture and variant `medic-focus` for 165 ticks on `92ee08c` and the revised branch. Check the medic's hits, the archers' tasks and the incident reason at tick 2 and across the reset. Compare hostile removals and asset damage with the [recorded results](validation/2026-12-26-regional-defense.md#medic-survivability).

### Defense arrival and stalled movement (#164)

Run `node --test tests/regional-defense.test.js tests/mobile-defense.test.js`. The delayed pair starts with one local fighter and a second responder whose path costs 90. Hold the traveler still until offset 60, including a VM reset. Check the original 45-tick ETA, the five-attempt stall threshold, scheduled retries, no additional spending, the difference between accepted and resolved fire, and clearance on offset 86. Separate cases cover fatigue, interrupted observations, the room border, rejected shots, funding shortfalls, sponsor rejections, recovery and tower handoff.

For the 13-room pair fixture, compare identical seed data across revisions. Capture the first log-confirmed damage separately from the first engagement task and from the first observed drop in hostile health. Compare funded requests, actual arrivals, losses, spawn energy, tower energy, clearance, deliveries and CPU. Keep host timings separate from official after-visuals CPU.

### Unattended CPU retention (#174)

Run `node --test tests/cpu-history.test.js` and `python3 -B -m unittest discover -s tests -p 'test_cpu_history.py'`. The JS fixture compares 1,500 known readings with an independent full sort, resets mid-window, rolls over 14 complete windows and exercises interrupted profiles. The Python fixture checkpoints at tick 502, disconnects, recovers overlapping reports, then checks stale data, gaps and build changes.

For a short comparative smoke test, run the normal 12-room CPU fixture described above for 120 ticks on each build. Use `tools/check-cpu.py` without `--paired` for short runs. Compare colony outcomes and serialized Memory as well as wall time. This smoke test does not establish phase-level performance or cover later raids.

### Assignment recovery (#158)

Run `node --test tests/assignments.test.js`. Use the same topic fixture for both private runs. Reserve free loopback ports 38500–38502 and 38504–38506. The third port in each group allows local storage to run where Unix sockets are unavailable. Run from the candidate checkout root with the pre-change dev commit available locally. The example uses the Linux Steam installation. For another installation, set `SCREEPS_SERVER_DIR` to the absolute path containing `resources/node` and `package/node_modules/@screeps/launcher`. The launcher injects the fixture's observation wrapper only in the disposable databases.

```sh
set -e
server="${SCREEPS_SERVER_DIR:-$HOME/.local/share/Steam/steamapps/common/Screeps/server}"
lab=$(mktemp -d)
base="$lab/base"
git worktree add --detach "$base" de94b3345260dfbeccfc1d834bdf8a13e097a434
fixture="$PWD/tests/fixtures/assignment-world.py"
python3 tools/run-private-world.py --tcp-storage --bot-root "$base" "$server" "$fixture" "$lab/control" salvage 38500 36
python3 tools/run-private-world.py --tcp-storage "$server" "$fixture" "$lab/subject" salvage 38504 36
python3 tools/check-assignments.py "$lab/control" "$lab/subject"
git worktree remove "$base"
```

The seed starts two unfed workers closer to the same container, with one load in each of two containers. It restarts the VM after tick four. The checker counts static target probes separately from actual movement and uses settled transfer events to exclude passive spawn energy. Repeat the normal 12-room CPU smoke scenario under #148 with the profiler off to check overhead in colonies that already have haulers.

### Worker travel (#159)

Run `node --test tests/worker-travel.test.js` for competing sites, changes in priority, shared work, resets, starvation, depletion, lost access, expiry and recovery. Run the two-container scenario above as well. Its checker now expects two completed withdrawals followed by two completed refills, with no stock held during the return trips.

For the focused replay, run these commands from the topic checkout with the previous dev commit available. Each directory must be new. The fixture calls the real worker dispatcher with a shared coordinator and deliveries map. It isolates workers from spawning, tower actions and new site placement. The private server settles the actions. The VM restarts after tick 4.

```sh
set -e
server="${SCREEPS_SERVER_DIR:-$HOME/.local/share/Steam/steamapps/common/Screeps/server}"
lab=$(mktemp -d)
git worktree add --detach "$lab/base" 5930328b9e62c46e210497279dc80cdae84af568
fixture="$PWD/tests/fixtures/worker-world.py"
python3 tools/run-private-world.py --tcp-storage --bot-root "$lab/base" "$server" "$fixture" "$lab/before" normal 38500 36
python3 tools/run-private-world.py --tcp-storage "$server" "$fixture" "$lab/after" normal 38504 36
python3 tools/check-worker-travel.py "$lab/before" "$lab/after"
git worktree remove "$lab/base"
```

Count consecutive same-action target changes separately from task transitions. Count static worker reachability probes separately from the engineer's local work path searches. The salvage measure is the highest observed energy carried by the initially empty collector. Compare event totals for repair, build and transfer, plus actual controller progress. Run the 12-room whole-bot smoke check separately to cover scheduling, deliveries and CPU.

### Carrier and miner continuity (#160)

Run `node --test tests/carrier-trips.test.js tests/mining-access.test.js tests/mining-slots.test.js tests/throughput.test.js tests/expansion.test.js tests/regional-defense.test.js`. The carrier fixture serializes Memory and resets the VM between dispatches. It tests reverse order, partial capacity, replacement, death, destruction, source changes, expiration, remote retreat, resumption and station handoff. The idle coordinator test parks its miner because approaching a station now creates a trip.

For the short #139 stock-engine access check, run both dispatch orders in new private databases. Each seed starts six haulers at a single accessible source station. The checker verifies the swap, actual harvest and subsequent deliveries. This short check does not cover a full replacement cycle.

```sh
set -e
server="${SCREEPS_SERVER_DIR:-$HOME/.local/share/Steam/steamapps/common/Screeps/server}"
lab=$(mktemp -d)
for variant in blocked reverse; do
  python3 tools/run-private-world.py --tcp-storage "$server" mining-access.py "$lab/$variant" "$variant" 38510 65
done
python3 - "$lab" <<'PY'
from pathlib import Path
import sys, runpy
check = runpy.run_path('tools/check-mining-access.py')
for variant in ('blocked', 'reverse'):
    rows = check['read'](Path(sys.argv[1]) / variant, 65)
    check['recovered'](rows)
    print(variant, sum(r['harvest'] for r in rows), sum(r['delivered'] for r in rows))
PY
```

For #148 compare the same normal 12-room CPU fixture on dev commit `256980386444276f81972ffa2dc397913095df73` and the candidate. Use 120 ticks for the short smoke check and omit `--paired` for that length. On slower machines pass `--observer-timeout 360` to the private launcher for both runs. This changes only the wall-clock watchdog. Compare carrier deliveries, harvesting, controller progress, builds, Memory and replacement counts alongside elapsed CPU. Keep the official 1,500-tick comparisons in #181.

### Interruptible room missions (#161)

Run `node --test tests/mission-assignments.test.js tests/regional-defense.test.js tests/regional-scout.test.js tests/spawn-guard.test.js`. The fixtures separate a lease, a settled crossing, physical arrival and an observation. They exercise cancellation, creep name reuse, updated intel, a dangerous crossing, a completed tower, recovery under fire and a donor recall during transit. Check the old destination receives no further move after recall and the defender shoots the local attacker that tick.

Repeat the scout exit and guard interception scenarios above. For #148 compare the normal 12-room world for 120 ticks against dev at `67434aa` (0.3.185). Keep the official 1,500-tick windows in #181 separate. On shard0 compare saved lease destinations, arrivals and observation ages, including when an observer refreshes a room ahead of the scout.

### Cargo reservation accounting (#160, #187)

Run `node --test tests/carrier-trips.test.js` for local and remote dispatch. The tick's issued map and the coordinator's pending totals partition the reservations. `outstanding()` excludes dispatched carriers. `track()` records their next-tick jobs and removes their previous pending share. Every successful cargo dispatch also commits its share to the issued map. Adding it back to pending totals would subtract that amount twice from availability.

With three 50-capacity carriers and 70 energy, the first two claim 50 and 20. After a serialized reset with stock increased to 110, they claim 50 each and the third gets 10. In-memory checks of adding dispatched amounts back to pending totals left 20 unused on new trips or 50 unused on renewed trips. Both changes failed the local and remote tests.

### Movement cost per resolved creep (#162)

Run `node --test tests/movement-cache.test.js tests/complete-route.test.js tests/highway.test.js`. The capacity regression fills all 256 route slots with distinct directed exclusions, inserts one more and expects every newer route to remain usable. The displacement regressions verify the direction actually issued to an engineer and a remote traveler.

Use a clean disposable directory per run. From the candidate checkout, use the same fixture with the previous game code and then the candidate. Replace the paths in the environment variables with the private server directory, previous checkout and a new output directory.

```bash
python3 -B tools/run-private-world.py --tcp-storage --observer-timeout 360 --bot-root "$previous" "$server" cpu-world.py "$out/before" movement 38500 120
python3 -B tools/run-private-world.py --tcp-storage --observer-timeout 360 "$server" cpu-world.py "$out/after" movement 38504 120
python3 -B tools/check-cpu.py "$out/before" "$out/after"
```

The private `movement` variant times the outermost calls to local move, remote travel, approach, entry and parking, and defensive move, flee and disengage. It counts each requesting creep once per tick, then checks whether the same ID changed tile or room on the next tick. The numerator includes stalled work. The denominator counts resolved displacements of those actors. A successful return code alone does not count. A swap can also move a requester. No causal attribution to a specific intent is implied. The last tick and transitions across global resets lack matching samples and are excluded. A run with no resolved movement reports null for the ratio. Compare the normal scenario separately for total CPU and colony outcomes. Instrumentation stays in the fixture.

### Split-room recovery (#153)

Run `node --test tests/highway.test.js tests/regional-scout.test.js tests/economic-passage.test.js tests/mission-assignments.test.js`. The E41S14 regression models the exit sets reported in #153. The western scout at (1,22) can reach only E40S14. The scout at (27,28) can use north, east and south. The fixture supplies path responses and checks both actor orders with new and legacy cooldowns, resetting the VM between ticks. Check the actual requested exits and leases. Also exercise a closed return, a newly unsafe crossing, passage clearance, stationary retries and campaign probes.

Direction and loop tests now check the failing scout's private exclusions and require the shared map to stay clear. The regional `corner-recovery` observer records both maps for the same reason. Its checker still requires the western detour and exactly one loop. Regenerate samples using the corresponding fixture before running that checker.

The split-room cases mix legacy safety and approach records and advance past the reverse cooldown after a reset. Campaign checks inspect the border costs, verify directed detours and count searches on lease acquisition and the following tick. The passage fixture expects opening a wall to clear private failures while retaining an unclassified shared warning on the same exit.

Highway tests also restore a sponsor mid-return across a reset, introduce danger on the recorded hop and check that an impassable first step toward home stops further searches until the route changes. The regional roster tests exercise both expiry orders before scout cleanup.

### Enclosure test timing (#191)

Run both `tests/mature-envelope.test.js` and `tests/mature-construction.test.js`. The first checks generation and reset behavior. The second checks construction and setbacks. Each gets the same ten-second file timeout and uses a fresh world for every scenario. Both share the original planner loop in `tests/mature-fixture.js`.

### Inbound energy (#163)

Run `node --test tests/inbound-cargo.test.js tests/mining-access.test.js tests/carrier-trips.test.js`. The fixtures reverse dispatch order, serialize Memory and reload the modules. They cover partial loads, loss of an owner, a full or inactive receiver, a mining swap, attack and idle spawn recovery.

For a matched comparison, run `node tools/replay-inbound.cjs /path/to/previous-checkout` and `node tools/replay-inbound.cjs .` from the candidate. The 120-turn simulation starts with a loaded carrier on the way to the spawn. Its empty teammate enters on turn two. Movement is one horizontal step per turn on separate lanes. The replay counts energy reaching the spawn by carrier, empty steps, changes of destination before completing a trip, and storage withdrawals.

The separate dispatch benchmark uses six carriers, six workers and 40 extensions over 1,500 calls after 100 warm-up calls. The first or last ten extensions need a refill. It exercises repeated selection without resolving movement. The extension counts measure free-capacity queries including rehydration. Host CPU time includes snapshot and assignment work. Compare medians across alternating runs. Host timings are not CI thresholds or live shard CPU.

### Controller staffing (#114)

Run `node --test tests/surplus-upgrading.test.js` for receipt history, recovery, spare capacity and mine demand checks. Run `node tools/check-upgrading-engine.js "$server/package/node_modules/@screeps/engine"` for an isolated comparison using the installed controller processor. It writes no game data.

The fixture holds the five existing workers, controller geometry, local production (20/tick), running costs (4/tick) and refill capacity (20/tick) constant. Remote and import variants add 8 net energy/tick. The fixture applies the selected spawn body at the outset and charges its energy cost. The bot places workers and runs their controller decisions. The stock processor resolves 300 ticks of upgrades. The tool reports progress, energy consumed, idle WORK-ticks and modeled storage change. Delivery histories, refills and income are scripted. This does not measure real travel, service delays, replacement timing or shard CPU.

### Storage traffic regression (#207)

Use a disposable server installation and two source roots. Run from the candidate checkout with `SERVER` pointing to the Screeps server installation, `BASE` to the .206 checkout and `RUNS` to a fresh directory.

```bash
for side in base candidate; do
  root="$PWD"
  if [ "$side" = base ]; then root="$BASE"; fi
  mkdir -p "$RUNS/$side"
  for variant in blocked reverse healthy; do
    python3 tools/run-private-world.py "$SERVER" storage-queue.py "$RUNS/$side/$variant" "$variant" 38510 51 --bot-root "$root"
  done
done
python3 tools/check-storage-queue.py "$RUNS/base" "$RUNS/candidate"
```

The RCL6 fixture isolates the storage approach, one controller worker and one incoming load. It scripts the next room, traffic outside the approach, the industry hauler's departure and controller consumption. It exercises local pathfinding, remote travel, carrier delivery, distributor service and both links. A restart follows tick 5. The checker compares resolved positions, event receipts, link balances and controller progress over 50 elapsed ticks. Compare CPU on the same engine and host. This test does not measure empire-wide CPU or authorize a live upload.
