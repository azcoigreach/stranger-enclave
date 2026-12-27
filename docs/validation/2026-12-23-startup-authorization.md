# Remote startup authorization after PR #119

## Funding a shared reserver after its startup route fails

On `ae96889`, a saved route failure and a failed same-tick refresh each promoted a productive peer and authorized its 1,300-energy reserver using the only 1,300 held for the startup. With an interrupted route, arbitration also reduced the startup commitment to zero before reconciliation. The test-only commit `6c95338` reproduced these failures. Commit `74e1909` adds controls for ordinary productive replacements and partially funded startups. The final test-only commit `26a3a3a` checks the one-energy boundary on earmarked funds. Run `node --test tests/remote-budget.test.js` there to reproduce all 13 failures against the reviewed runtime. [Discussion 5039378252](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5039378252)

| Scenario | Verified outcome |
| --- | --- |
| Previously failed route, same-tick path failure, or interrupted startup | After a global reset, repeated arbitration holds the full 1,300. A spare 1,299 cannot authorize the peer. A spare 1,300 permits one reserver request. The same-tick failure takes one path search. |
| Extra 1,300 assigned to another source, the peer’s hauler, an aggregate replacement balance, or a queued industry pickup | Each obligation blocks spending that energy on the promoted reserver. Losing storage before reconciliation also blocks the draw. |
| Fully funded provision for the peer’s own reserver | The peer can draw its provision when the startup has saved either zero or 500 of its 1,300 bill. In each case, one energy below the combined funded balances blocks the purchase. A merely recorded provision cannot claim the same 1,300 already backing the startup. A funded alternate can cover the room when the preferred owner lacks funds in either iteration order. |
| Valid original owner or ordinary productive replacement | The funded startup retains the request while its route is valid. An established owner with no startup commitment keeps its normal replacement priority at a low storage balance. |
| Rejected and accepted spawn intents | The spawn coordinator records zero spend on rejection. A subsequent success charges the productive peer exactly 1,300 and draws its reserver provision once when present. Repeated arbitration, a VM reset and the pending creep becoming visible produce no second purchase. Normal reconciliation releases the canceled startup. |

All 106 remote-budget cases passed. `npm run validate` passed all 560 tests, TypeScript, syntax/import checks for 75 game modules and both isolated-process deterministic fixtures. The fixtures matched across time zones, reversed order and a runtime reset with SHA-256 `986e5e728ca606b9d1fd48cfc74ef5d9e5a85570624e312da1d339b5f183bc84`.

The native engine replay used identical inputs from 26 eleven-room ticks at CPU usage 10 and 220. Across all 52 comparisons against `ae96889`, intents and Memory matched, including 17 spawn intents at each CPU level. All 572 room-level desired-source results matched. Separate replays of the corrected build with and without console reporting also matched on intents and Memory in all 52 pairs.

## Physical route failure during startup arbitration

On reviewed commit `1b07761`, both a previously invalid route and a failed tick-119 path refresh produced an unconstrained 1,300-energy quote after a hauler arrived. With 4,550 available above the protected floor, arbitration reduced the existing 2,500 commitment and requested the competing 3,250 startup. Both cases failed in the test-only commit `ef89d90`. Reproduce with `node --test tests/remote-budget.test.js` on that commit. [Review discussion 5039103935](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5039103935)

Arbitration now checks the current route before accepting a lower unconstrained quote. Both failed routes hold 2,500, block the competing request and release their commitments during ordinary reconciliation. On a failed route, losing the remaining crew raises the protected bill to 3,250. An eligible route releases 1,200 and admits the competing source. That revaluation leaves the last progress at tick 19 and the stalled investment expires at tick 1,520.

All 91 remote-budget cases and all 545 repository tests passed, along with TypeScript and syntax/import checks on 75 game modules. Both deterministic fixtures matched across processes, including reset and reversed order. Native replays compared the correction to `1b07761` on 26 saved eleven-room ticks at CPU usage 10 and 220. All 52 comparisons matched on intents and Memory, and all 572 room-level desired-source results matched. Separately, calling the console reports produced identical intents and Memory in all 52 pairs on the corrected build.

## Seven review corrections on PR #120

The reviewed revision was `cc7a4c0`. Commits `7ff1bc5` and `e1bc075` implement the seven requested corrections. Three related follow-up conversations arrived during verification. Commit `f67e86a` covers all three. With the regression file at `1b07761`, the reviewed runtime fails 26 of 87 remote-budget cases. The corrected runtime passes all 87, including every case from the original authorization fix. The first review test commit `0dc3e9c` introduced 14 failures before game-code edits. Later tests cover competing savings candidates, stalled commitments, handoff, detours and capacity-driven recovery. The existing productive-replacement fixture now identifies a real surveyed second source and retains its original financial assertions.

| Copilot thread | Reviewed behavior | Corrected behavior and regression |
| --- | --- | --- |
| [5038618483](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038618483) | A delivered but invalid peer reduced another room's provision from 1,700 to 400 after a reserver purchase. | The other room retains all 1,700 for a failed path, an unavailable source, lost slots and an expired interruption. Eligible productive reservations still draw their own sampled provision after reset. See `an invalid delivered peer cannot debit another room for a reserver`. |
| [5038618796](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038618796) | Two unpaid sources with miners and haulers excluded the same missing reserver and requested 1,300 at the protected floor. | One owner carries the 1,300 requirement. At the floor the gap is 1,300 and there is no request. Funding permits one purchase. Long reservations defer it, expiring reservations restore the cost, failed purchases retain cash and pending/visible bodies count once. See `two fully staffed unpaid sources cannot order an unfunded shared reserver`. |
| [5038618743](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038618743) | A competing startup used the old 2,050 balance after hauler loss increased the outstanding cost to 3,250. | Live repricing blocks the competitor, then restores eligibility when a returning hauler lowers the bill to 2,050. Increasing a route's travel from 25 to 50 produces a 4,250 remaining bill, preserves the original quote of 3,250 and leaves 3,050 after a 1,200 purchase. Repricing alone preserves the progress timestamp. See `a competing startup protects the live pledge after hauler death and releases a real cost decrease`. |
| [5038618701](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038618701) | Losing capacity from 1,800 to 1,200 left a reserved 12-CARRY target in force and requested transport above the neutral six-CARRY target. | The staffed six-CARRY startup requests nothing after the loss. Restoring capacity gives a 1,900 outstanding bill for six more CARRY/MOVE pairs and a reserver. Banked reservation time supports the higher yield only if it spans a conservative commissioning lead and a working lifetime. Both transitions require zero path searches. Reachable marginal routes can recover on economic changes while failed paths wait for a successful survey. See `capacity loss and restoration reprice hauling without another path search`. |
| [5038618591](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038618591) | After storage destruction or loss of ownership, the surviving budget prevented all undelivered mines from accessing the pre-storage queue. | The outstanding pledge blocks immediate spending. After reconciliation and a runtime reset, a safe, profitable route can request its hauler through the pre-storage queue. Rebuilt storage reinstates cash checks. RCL, route safety and profitability remain gates. See `a reconciled absent storage restores pre-storage mining across reset` and its unowned-storage counterpart. |
| [5038618543](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038618543) | A completed tick-119 search retained the old checked timestamp of 19 once CPU headroom closed. | Both a valid distance and a completed failure persist with `checked=119` through a busy-spawn tick. A detour still awaiting CPU resumes its unfinished search. See `update persists an exhausted same-tick path even for a busy spawn`. |
| [5038618635](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038618635) | Two due startups ran two searches even though the first consumed the remaining optional CPU. | Exactly one search runs. The ready productive replacement wins arbitration, and the deferred route updates after CPU recovers on tick 120. See `CPU exhaustion defers only fresh searches and an established replacement still wins`. |

Two further regressions were committed at `2fb5eb6` after failing against `e1bc075`.

- A rejected starter retained the exclusive right to order the room's reserver. The productive peer now buys one only when it can cover the cost independently of the rejected pledge. At the protected floor plus the 1,300 pledge, the test records zero requests. An additional 1,300 permits the productive purchase. The rejected pledge stays intact until reconciliation. See `a rejected reservation owner yields to an independently funded productive reserver`. [Follow-up 5038944650](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038944650)
- Restoring serialized Memory created a new operation object and lost the deferred detour. The runtime now identifies unfinished work by home, destination and source, validates the anchor and route geometry, and expires it at the 100-tick path-check horizon. The serialized test completes the detour at distance 27 with one direct search. Replacing storage forces a fresh direct search from the new anchor. A global VM reset discards this optional cache. See `a deferred detour resumes after serialized Memory and invalidates when its storage anchor changes`. [Follow-up 5038944723](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038944723)

- A later comment independently identified premature release when a rejected quote becomes cheaper. The regression `a constrained pledge holds its prior balance or a larger live bill until reconciliation` fails on `e1bc075` and passes on the tested game code at `f67e86a`. The old balance stays at 2,500 when the live rejected bill falls to 1,300, then rises to 3,250 after crew losses. The competing source can spend after reconciliation cancels the pledge. [Follow-up 5038993607](https://github.com/azcoigreach/stranger-enclave/pull/120#discussion_r5038993607)

Run the red/green procedure below using `cc7a4c0` as the red worktree revision. One local run concurrent with five stock-engine worlds hit the existing 10-second timeout in the mature-envelope suite. All eight envelope cases passed on their own. The subsequent full `npm run validate` passes all 541 tests, syntax/import checks on 75 game modules and TypeScript. The separate-process deterministic replay passes both fixtures with SHA-256 `986e5e728ca606b9d1fd48cfc74ef5d9e5a85570624e312da1d339b5f183bc84`.

### Native replay of the reviewed and corrected builds

The input set contains 26 saved ticks from the eleven-room footprint. On all 26 inputs at simulated CPU use 10, every native intent matched `cc7a4c0`. At CPU use 220 the corrected build restored eight remote crew orders previously suppressed by the blanket optional-work gate. For each input, the engine comparison requires the complete restored spawn intent to equal that tick’s normal-CPU baseline order. Every other intent must match the reviewed build at the same CPU level. All 572 room-level desired-source comparisons matched.

A separate 52-pair replay of the candidate with and without calls to the console reports produced identical intents and Memory. Across builds, the new provisions and live quote fields intentionally change financial Memory. Evidence of report isolation comes from comparing the same build in the two reporting modes.

```sh
node="$server/resources/node"
"$node" --no-node-snapshot tools/compare-economy-intents.cjs --startup-authorization "$server" "$footprint" "$inputs" "$reviewed" "$candidate"
"$node" --no-node-snapshot tools/compare-economy-intents.cjs --report-isolation "$server" "$footprint" "$inputs" "$candidate" "$candidate"
```

### Stock-engine review runs

The launcher loaded all 75 corrected game modules byte-for-byte in each disposable world. In the reprice fixture v0.2.119 spent 600 before tick-825 cancellation. The correction spent zero and produced zero native spawning creeps from that admission. The next authorized purchase occurred at tick 847.

| RCL4 fixture over 6,000 ticks | First spend | First delivery | Repayment | Delivered | Crew spending | Storage minimum |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tight | 922 | 1,038 | 1,472 | 27,451 | 10,550 | 21,500 |
| Recovery | 822 | 938 | 1,372 | 28,331 | 10,550 | 23,700 |
| No remote source | — | — | — | 0 | 0 | 21,083 |

Both productive worlds crossed a runtime reset and a hostile interruption. The checkers compare resolved home deliveries with accepted body costs, inspect the reset generation and verify the operating floor. For the regional run use `regional-growth.py` with variant `footprint` for 4,500 ticks. For the RCL4 worlds use `mine-investment.py` with variants `tight`, `recovery` and `control` for 6,000 ticks. The reprice comparison uses the 850-tick fixture below.

```sh
python3 tools/check-mine-investment.py --footprint "$runs/footprint" --recovery "$runs/recovery" "$runs/tight" --control "$runs/control"
python3 tools/check-startup-authorization.py --reprice "$runs/base-reprice" "$runs/reprice" --tight "$runs/base-tight" "$runs/tight"
```

The eleven-room world completed 4,500 ticks with 2 productive remote sources, 28,197 delivered energy and 16,300 in crew costs. Every sampled alert map was empty. The stock-engine investment and startup-authorization checkers both passed.

### Scope and remaining risks

The original pledge records its admission price. The remaining bill is the live cost of missing bodies. The funded portion is the remaining bill less its gap, and `spawnEnergy` records accepted purchases. A legacy aggregate replacement balance can remain conservatively held until the next 25-tick reconciliation establishes ownership. There is at most one provision entry per productive source with a missing body. An unpriceable pledge can defer competing startups while reconciliation or a due path search supplies current evidence.

An individual engine path search can consume the remaining optional headroom. Later uncached searches defer. The existing low-bucket emergency guard continues to apply. Unknown physical access after a reset still needs current evidence. These finite private tests exercise the requested lifecycle transitions and cannot predict long-run live yield. The seven separate post-merge #119 findings remain linked below.

## Original v0.2.119 comparison

The original correction below compares the v0.2.119 merge `a2a467c` with the first v0.2.120 game modules at `5b5a283`. The first settled delivery distinguishes a productive operation from an unfinished startup. Merely installing a miner can exempt an operation from a construction wait, but cannot authorize another startup body.

### Reproduction and correction

Fund an adjacent source with a 25-tick route, 12 CARRY parts and a room reservation. Its initial 3,250-energy quote covers a 1,200-energy hauler, a 750-energy miner and a 1,300-energy reserver. Add settled receipts of one energy per tick for a comparable active mine. The revised quote returns `UNPROFITABLE_REMOTE` at −2.58 net energy/tick. In `main.loop()` fresh intel and local budget updates precede spawning. Remote state updates and investment reconciliation follow spawning. An accepted intent has already committed the body by then.

The request now validates the unpaid operation against its current quote, accessible source, home capacity and available cash. When the 100-tick route check is due, arbitration and the later update share the path result. State reconciliation still owns route persistence, retirement and release of the pledge. The arbiter continues to the next eligible source after a rejection.

| Reproduction | v0.2.119 | v0.2.120 |
| --- | --- | --- |
| Reprice the first hauler between reconciliations or just before a scheduled one, including a global reset | Requests 1,200 and an accepted intent debits it before reconciliation | Zero intents or spend. The full 3,250 stays pledged until tick 25, then becomes available |
| Lengthen the route to 125, require 59 CARRY and project gross 9.95 | Requests a hauler despite positive net and payback over 3,000 ticks | Rejects `PAYBACK_TOO_LONG` |
| Install a 750-energy miner, then reprice before delivery, with or without a surviving pledge | Requests more transport | Keeps the prior 750 expenditure and declines further bodies |
| Tie a rejected startup with a profitable productive source | The rejected source wins the room-name tie | The productive source gets its replacement hauler |
| Record a failed route, lose all harvest slots or adjacency, or fail a due path search | Prior `ACTIVE` status still permits a hauler | Declines the startup before the state update |
| Lose RCL eligibility or storage ownership, lose storage entirely, or reach the no-progress deadline | A body can be ordered immediately before cancellation | Declines it, allowing existing reconciliation to cancel the pledge |
| Give a second legacy startup only the owner's pledged 3,250 in liquid funds | The second source can spend against the first | Waits until independently funded. With a further 3,250 available it can spawn |
| Give that legacy source enough free cash and an unrelated 1,700 replacement reserve | Buying a 1,200 hauler reduces replacement funds to 500 | Both the 1,700 replacement reserve and the owner's 3,250 pledge survive |

The 57-case remote-budget suite produced 17 failures and 40 passes against the merged runtime, then 57 passes with the correction. The first test-only commits are `cf43d55`, `0d9c64f` and `27de393`. The destroyed-storage case was added at `a023286` before its fix. To run the entire red suite from a candidate checkout, use a disposable baseline worktree and copy only the current regression file into it.

```sh
git worktree add --detach /tmp/enclave-119-red a2a467c
cp tests/remote-budget.test.js /tmp/enclave-119-red/tests/
node --test /tmp/enclave-119-red/tests/remote-budget.test.js
node --test tests/remote-budget.test.js
npm run validate
```

### Lifecycle review

- `main.js`, `operations.remote.js` and `operations.ranking.js` establish the order, sponsor and independent per-source arbitration. The full-loop tests hold local production demand satisfied, run the real spawn coordinator and record the amounts immediately before real reconciliation on ticks 24 and 25.
- `economy.investment.js` and `economy.funding.js` calculate quote, payback and free cash. An alternate startup must leave the other source's pledge intact. Existing tests cover industry pickups and claim, campaign, replacement, bridge and forwarding commitments.
- `economy.remotecrew.js` counts a room's viable or pending reserver across sources. The accepted-but-not-visible body and the visible spawning creep represent one purchase. Legacy singleton migration and JSON/global resets retain source identity.
- `economy.budget.js` computes operating reserves and productive replacement demand. `economy.spawn.js` records remote body costs only on an accepted spawn. Full-loop controls issued one 1,200-energy request each. With `OK`, spending reached 1,200 and the pledge fell to 2,050. With `ERR_NOT_ENOUGH_ENERGY`, spending stayed at zero and the pledge stayed at 3,250.

### Stock-engine comparison

Both builds ran the same fixtures in disposable engine 4.3.0 worlds. In the **reprice** variant the wrapper lowers the admitted source's projected gross yield to one immediately after the tick 821 funding decision. The revision applies to that admission only. The scenario records both bot spending and the engine's visible spawning creep.

| Repriced startup | v0.2.119 | v0.2.120 |
| --- | --- | --- |
| Initial pledge, tick 821 | 2,650 | 2,650 |
| Purchases from that pledge before cancellation | 600-energy hauler at tick 822, visible in the engine | 0 energy, no spawning creep |
| Cancellation | Tick 825 | Tick 825 |
| First purchase after repricing | Tick 822 on the rejected investment | Tick 847, after a fresh profitable admission |

The **tight** variant starts with 21,500 stored. Both runs experienced a runtime restart after tick 600 and a hostile interruption after tick 1,900. The recorded initial shortfall was 450 energy. Both first purchased at tick 922, completed the 2,650-energy workforce at tick 1,025, delivered at tick 1,038 and repaid it at tick 1,472.

| Tight funding control over 6,000 ticks | v0.2.119 | v0.2.120 |
| --- | ---: | ---: |
| Energy delivered to home | 27,445 | 27,439 |
| Accepted crew purchases | 10,550 | 10,550 |
| Delivered energy less crew purchases | 16,895 | 16,889 |
| Minimum storage balance | 21,500 | 21,500 |

The independent simulations differed by six delivered energy. Same-input replay below checks parity without conflating simulation timing with policy changes.

Use the candidate fixture wrapper in both checkouts. Set `server` to the installed Screeps server directory, `base` and `candidate` to the two checkouts, and `runs` to a scratch directory. Each world directory must be new.

```sh
fixture="$candidate/tests/fixtures/mine-investment.py"
python3 "$base/tools/run-private-world.py" "$server" "$fixture" "$runs/base-reprice" reprice 34120 850
python3 "$candidate/tools/run-private-world.py" "$server" "$fixture" "$runs/fix-reprice" reprice 34122 850
python3 "$base/tools/run-private-world.py" "$server" "$fixture" "$runs/base-tight" tight 34124 6000
python3 "$candidate/tools/run-private-world.py" "$server" "$fixture" "$runs/fix-tight" tight 34126 6000
python3 "$candidate/tools/check-startup-authorization.py" --reprice "$runs/base-reprice" "$runs/fix-reprice" --tight "$runs/base-tight" "$runs/fix-tight"
```

### Validation and limits

`npm run validate` passed syntax and root imports for all 75 modules, TypeScript, 511 tests and both independent-process deterministic fixtures. The replay digest was `986e5e728ca606b9d1fd48cfc74ef5d9e5a85570624e312da1d339b5f183bc84`.

Native replay used the 26 archived inputs from the #119 eleven-room footprint at simulated CPU usage 10 and 220. All 52 matched pairs produced identical native intents and operational Memory with the observation build identifier held constant. The repeated baseline and candidate matched on all 572 room-level desired-source comparisons. The low-CPU run emitted 17 spawn intents, including eight remote crew intents. At high CPU, nine spawn intents were issued, all for other roles. These are controls from a finite footprint. The separate reprice fixture exercises the intended divergence.

## Separate follow-up findings

Copilot submitted its review of #119 at 18:45:44 UTC, after the 18:41:52 merge on December 23. It independently identified the stale quote. The following other comments concern the ownership or reporting of funds across different subsystems. They remain open follow-up leads from that review. The validation covers startup authorization. The linked comments identify separate spending and reporting paths for future investigation. [Merged PR review](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037094081)

- Construction staffing and retention of a project provision when placement is deferred. [Engineer staffing](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093496) and [project pledge](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037094213)
- Forwarding collateral and a queued industry haul's ability to draw its provision. [Forwarding buffer](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093600) and [industry haul](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093985)
- Storage refill after an authorized purchase and mixed hauler loads that combine priority and optional demand. The accepted body consumes spawn/extension energy. The follow-up concerns who may use storage before the later refill. [Delayed refill](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093798) and [mixed pickup](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093710)
- Advisory affordability when part of a startup quote is still unfunded. [Shadow report](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093896)
