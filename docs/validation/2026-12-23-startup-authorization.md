# Remote startup authorization after PR #119

The baseline is the v0.2.119 merge `a2a467c`. The corrected game modules are v0.2.120 at `5b5a283`. The first settled delivery distinguishes a productive operation from an unfinished startup. Merely installing a miner can exempt an operation from a construction wait, but cannot authorize another startup body.

## Reproduction and correction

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

## Lifecycle review

- `main.js`, `operations.remote.js` and `operations.ranking.js` establish the order, sponsor and independent per-source arbitration. The full-loop tests hold local production demand satisfied, run the real spawn coordinator and record the amounts immediately before real reconciliation on ticks 24 and 25.
- `economy.investment.js` and `economy.funding.js` calculate quote, payback and free cash. An alternate startup must leave the other source's pledge intact. Existing tests cover industry pickups and claim, campaign, replacement, bridge and forwarding commitments.
- `economy.remotecrew.js` counts a room's viable or pending reserver across sources. The accepted-but-not-visible body and the visible spawning creep represent one purchase. Legacy singleton migration and JSON/global resets retain source identity.
- `economy.budget.js` computes operating reserves and productive replacement demand. `economy.spawn.js` records remote body costs only on an accepted spawn. Full-loop controls issued one 1,200-energy request each. With `OK`, spending reached 1,200 and the pledge fell to 2,050. With `ERR_NOT_ENOUGH_ENERGY`, spending stayed at zero and the pledge stayed at 3,250.

## Stock-engine comparison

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

## Validation and limits

`npm run validate` passed syntax and root imports for all 75 modules, TypeScript, 511 tests and both independent-process deterministic fixtures. The replay digest was `986e5e728ca606b9d1fd48cfc74ef5d9e5a85570624e312da1d339b5f183bc84`.

Native replay used the 26 archived inputs from the #119 eleven-room footprint at simulated CPU usage 10 and 220. All 52 matched pairs produced identical native intents and operational Memory with the observation build identifier held constant. The repeated baseline and candidate matched on all 572 room-level desired-source comparisons. The low-CPU run emitted 17 spawn intents, including eight remote crew intents. At high CPU, nine spawn intents were issued, all for other roles. These are controls from a finite footprint. The separate reprice fixture exercises the intended divergence.

## Separate follow-up findings

Copilot submitted its review of #119 at 18:45:44 UTC, after the 18:41:52 merge on December 23. It independently identified the stale quote. The following other comments concern the ownership or reporting of funds across different subsystems. They remain open follow-up leads from that review. The validation covers startup authorization. The linked comments identify separate spending and reporting paths for future investigation. [Merged PR review](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037094081)

- Construction staffing and retention of a project provision when placement is deferred. [Engineer staffing](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093496) and [project pledge](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037094213)
- Forwarding collateral and a queued industry haul's ability to draw its provision. [Forwarding buffer](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093600) and [industry haul](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093985)
- Storage refill after an authorized purchase and mixed hauler loads that combine priority and optional demand. The accepted body consumes spawn/extension energy. The follow-up concerns who may use storage before the later refill. [Delayed refill](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093798) and [mixed pickup](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093710)
- Advisory affordability when part of a startup quote is still unfunded. [Shadow report](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093896)
