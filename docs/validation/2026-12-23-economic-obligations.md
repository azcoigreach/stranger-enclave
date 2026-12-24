# Economic obligations after PR #119

The control is deployed v0.2.120, merge `3e173e5`. The candidate is v0.2.122, with initial correction `4a8f04a`, version stamp `9746f35`, and reviewed runtime `22d0946`. The five targeted test files with the corrected fixtures produced seven failures and 192 passes against the control. The initial seven failing tests were committed separately in `6172c79`. The candidate passed all 585 repository tests, type and module checks, and both deterministic fixtures in fresh processes.

## Review matrix

| PR #119 discussion | Status and corrective commit | Reproduction and regression evidence | Scope of the evidence |
| --- | --- | --- | --- |
| [Engineer affordability](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093496) | Confirmed, `4a8f04a` and `22d0946` | With an independently funded lab and a short mine pledge the old staffing gate assigned zero WORK. The candidate assigned two WORK in the native fixture and built 25 progress. A forwarding provision alone now stops ordinary staffing. The last paid load still targets the lab when a rampart site competes. See `rcl5-economy.test.js`. | Staffing still requires sustainable income. Immediate defense and recovery retain their existing precedence. |
| [Forwarding](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093600) | Confirmed, `4a8f04a` and `22d0946` | The old junior capital cap omitted the development buffer. At 103,200 stored, a 100,000 floor, 2,000 development, 1,200 forwarding and a 2,650 mine, the forwarding threshold fell from 104,000 to 102,000. The native snapshot and `investment.test.js` leave exactly 1,200 for forwarding. | Tests the financial allowance. A carrier, safe route, demand and destination space are separate requirements. |
| [Hauler refill](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093710) | Confirmed, `4a8f04a` and `22d0946` | A one-energy spawn deficit disabled storage protection for a full mixed load. Two native distributors withdrew 500 total on the control and one on the candidate. With 20 independently free, the test permits 21. `rcl5-economy.test.js` also exercises hostile, downgrade and focused-building exemptions. | Shared reservations cover the current tick. Priority includes eligible spawn, extension and tower deficits. |
| [Delayed spawn replenishment](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093798) | Confirmed, `4a8f04a` and `22d0946` | A native 600-energy purchase prematurely increased optional cash by 600. The candidate retained the refill liability across a global reset. A resolved 200-energy direct transfer released exactly 200. Both retained 2,050 of the original 2,650 crew quote. `remote-budget.test.js` checks a rejected request followed by an accepted request and two partial refills. | Storage-backed remote purchases use the observed room pool. A pickup still in transit remains protected until replenishment is visible. |
| [Shadow affordability](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093896) | Confirmed, `4a8f04a` | The full unpaid quote counted as cash. `economy-policy.test.js` checks one prospective source with 100,500 stored, floor 100,000, bill 2,650 and shortfall 2,150. Affordable sources fell from one to zero and return to one with full funding. | A point-in-time advisory estimate. The desired source-equivalent calculation and operational cap remain separate. |
| [Industry pickup ownership](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093985) | Confirmed, `4a8f04a` and `22d0946` | A junior pledge blocked and then erased an assigned storage-energy haul. In the native fixture a courier withdrew zero on the control and 100 on the candidate. `industry.test.js` covers an unstaffed pass, reset, unrelated pickups, partial delivery and terminal target satisfaction. `investment.test.js` covers the competing startup. | Only the outstanding storage leg reserves cash. Delivered and in-flight quantities are reconciled separately. A minimum replacement courier can use the job’s allocation once, with a corresponding reduction of the delivery budget and protection for the spawn refill. |
| [Startup viability](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037094081) | Previously resolved, `ef9750e` in #120 | Both builds refused the newly uneconomic pledge. The 850-tick reprice worlds each revised the 2,650 bill at tick 821, reconciled at 825 with zero spent and later admitted a fresh purchase at 847. The unchanged arbitration tests cover negative yield, excessive payback, promoted reservation owners and actual spawn acceptance. | The reprice fixture deliberately changes one admission. Later independent admissions are allowed. |
| [Deferred project](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037094213) | Confirmed, `4a8f04a` and `22d0946` | The bootstrap planner deleted the project before reaching a placement attempt. In the native backlog case a 5,000-energy extractor provision disappeared on the control and survived on the candidate. `industry.test.js` retains it through CPU deferral, reset and a failed placement, then releases it after successful placement. | The provision covers pending placement. Visible industrial work is budgeted by remaining site progress. |

## Follow-up review on the corrective PR

Sixteen cases in the initial follow-up suite failed against `af1445a`. The test-first commit is `3013190`. The runtime correction is `22d0946`. Two fixtures were refined while testing the successful path. Reproposing an explicitly canceled extractor requires new funding, and the spawn coordinator needs a storage fixture with the native capacity accessors.

| Discussion | Correction and observed result |
| --- | --- |
| [Repeated forwarding](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041105758) | A rejected pickup preserves 1,200. An accepted pickup debits it. A reset with 104,650 remaining cannot authorize a second load from the mine. Regional reassignment accounts for loaded cargo and existing obligations. |
| [Industry-funded engineer](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041105803) | An accepted dedicated pickup marks the engineer's cargo. At the floor it builds the funded lab ahead of an ordinary authorized rampart repair. An engineer using recovery funds still repairs that rampart. |
| [Independent distributor obligations](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041105836) | A 900-energy pickup, project, or forwarding obligation independently limits the distributor to the one-energy priority deficit. Hostile, downgrade and focused-building cases pass. |
| [Refill in recovery forecast](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041105867) | At 252,500 stored against a 250,000 target and 2,650 crew bill, converting 600 to a refill retains the 150-energy recovery gap. Replenishment clears it. |
| [Occupied terminal](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041105898) | The 900-energy assignment survives free capacities of 10, zero and 900 across resets. Actual pickups are 10, zero and 50 for the 50-capacity carrier. |
| [Funding through dispatch](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041105931) | The assigned recipient, resource, payload and fee identify the authorized send. The native donor delivered 871 energy and paid a 29 fee from the 900 set aside. Reconciliation releases canceled or unsafe staging. |
| [Expired market stage](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041105971) | Expiry or a changed resource releases the unpaid storage leg. The loaded courier still delivers its 50 energy. |
| [Empty courier recovery](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041105994) | At 99,500 stored against a 100,000 floor, the empty courier takes a terminal-to-storage recovery job once its outbound pickup is unfunded. A transfer already in flight retains its delivery assignment. |
| [Missing courier](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041106017) | With 900 assigned and zero ordinary headroom, a rejected purchase leaves 900. An accepted 100-energy courier leaves 800 assigned and a 100 refill liability through reset. The combined newly available startup cash is zero. |
| [Invalid industry position](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041106059) | An unsafe reserved tile releases the proposal. CPU deferral and a temporary construction-site rejection retain the same 5,000-energy pledge. |
| [Settled shipment before arbitration](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041157178) | At 102,650 stored, a completed 900-energy terminal leg leaves 2,650 for the mine during the early financial check. Reading availability preserves Memory. |
| [Rejected hauler withdrawal](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041157228) | A distant distributor's `ERR_NOT_IN_RANGE` leaves both reservation counters available. The adjacent carrier withdraws the one outstanding energy. |
| [Legacy job at upgrade](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5041157284) | Partial and completed transfers of 350 and 900 are attributed to the matched courier and terminal exactly once. The upgrade calculation ignores unrelated actors. An identical-input engine replay independently contained a 300-energy transfer against a legacy 433-energy job. |

The terminal settlement fixture seeds the same two owned rooms in both builds. It inserts a junior 2,650-energy quote after the donor assigns 900 and before the first withdrawal. The fixture forces a global reset. At tick 45 the control had delivered zero and retained 100,900 in storage. The candidate had delivered exactly one shipment, retained the 100,000 storage floor and preserved the full outstanding crew quote. The recovery and migration cases use actual persisted Memory shapes. Raw remote extraction and local replacement-only body costs remain unavailable as distinct totals in the production ledger.

## Additional review of mixed loads, claims and mature planning

The 17 new scenarios in `54055a7` produced 12 failures against `4b87864`. The five controls passed. A further assertion in `8bf841d` reproduced a rejected engineer withdrawal reserving 50 energy. Runtime correction `90294ff` passed all 602 tests, the 75-module and TypeScript checks and both deterministic fixtures.

| Discussion | Reproduction and verified result |
| --- | --- |
| [Mixed engineer load](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5042270214) | A 50-energy load draws 40 from a lab pledge when ordinary cash is 10. The engineer builds the lab after settlement and reset. The tests also cover drawing one pledged energy, an earlier pickup, an entirely ordinary load, an urgent rampart and a rejected withdrawal followed by a successful peer pickup. |
| [Claim and displaced-income collateral](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5042349861) | At 123,850 stored, the 19,800 claim is 600 short. A separate mining colony also refuses the income bridge when it owes the refill. In each case a 200-energy refill leaves 400 due, the final 400 clears it, and an unpaid 75-energy pickup requires its own cash. Continuing claims preserve their seniority over junior crew capital. |
| [Failed mature layout](https://github.com/azcoigreach/stranger-enclave/pull/122#discussion_r5042349909) | A renewed footprint with no room for the labs releases the pledge on the planning tick. After reset, all five definitive failure cases release the 5,000 placement pledge even with a full site queue. Visible industry still reserves its own 200. Both resumable states and a valid waiting plan retain their pledge. |

On this runtime the 25-tick and 45-tick native scenarios passed the settled withdrawal, construction, shipment and refill checks against v0.2.120. The 850-tick mine repricing replay canceled the revised startup at tick 825 with zero spent. The same-input comparison matched all 34 spawn intents and 572 desired-source comparisons and reproduced the single 133-energy courier withdrawal at high CPU described below. All 52 report-isolation pairs preserved intents and Memory.

## Staged energy and courier loss

The [review of 43c6ed0](https://github.com/azcoigreach/stranger-enclave/pull/122#pullrequestreview-6492183714) closed the three findings above and identified two interactions for closer inspection. Three regressions in `014dfa8` failed on that head. Correction `36e9a35` passed all 605 repository tests, module and type checks and deterministic replays.

| Scenario | Before | After |
| --- | --- | --- |
| Two short rooms, with 900 terminal energy assigned to the second | The allocator treated the stock as flexible and placed the 500-energy bid in the room that already had supply. | The 818-energy payload covers its assigned receiver. The first room places the 500-energy bid. |
| A mineral shipment holds 100 energy for its fee | The allocator discounted an unrelated room's energy shortage. | The unrelated buyer retains its full 500-energy bid. |
| No courier, 850 staged, 50 owed on the pickup | The 45-tick stock-engine donor sent zero. | The receiver obtained 823 in one shipment, with a 27 fee. The donor retained 100,050 in storage and the independent 2,650 crew pledge across reset. |

A staffed or independently fundable courier still finishes its job. A rejected partial send keeps the pickup and terminal assignment available for retry. The market forecast credits the intended receiver with the payload already present in the sender's terminal. A pending shipment and its preceding stage are counted once. The 52 identical-input comparisons preserved all 34 spawn intents and 572 desired-source counts. The only v0.2.120 intent difference remained the 133-energy courier pickup.

To reproduce the courier loss, run the current `tests/fixtures/funded-terminal.py` with variant `partial` for 45 ticks in both `43c6ed0` and the corrected checkout. Pass the two disposable world directories to `tools/check-economic-obligations.py --partial-shipments` alongside the existing control and candidate accounting worlds.

## Last-tick delivery during an upgrade

The [review of 9f9b81d](https://github.com/azcoigreach/stranger-enclave/pull/122#pullrequestreview-6492292427) identified a receipt that the original legacy migration could miss. The native courier transferred 350 energy with one tick of life remaining and expired in the same engine tick. Following a global reset, its saved assignment was pruned before the legacy job was reconciled. With 17 originally in the terminal, both worlds observed 367 there after the transfer.

| Runtime | Cash available to a startup | Still owed on the 900-energy pickup | Terminal target |
| --- | ---: | ---: | ---: |
| Prior head `9f9b81d` | 1,750 | 900 | 1,267 |
| Correction `0a600ee` | 2,100 | 550 | 917 |

Three regressions in `9659610` failed before the correction. The tests cover partial and complete transfers, two expired couriers alongside a surviving courier, unrelated jobs and events, and a job with an existing absolute target. Repeated initialization and serialized resets produce the same balance. The migration matches the owned tombstone to the saved courier name and assignment, then checks the transfer actor, destination and resource. When matching evidence is unavailable it leaves the legacy amount intact.

To reproduce the native comparison, use the current `tests/fixtures/legacy-courier.py` with variant `expiry` and 20 ticks in each checkout. The tick-12 sample records the post-transfer terminal balance, cash, remaining pickup and target. The full suite passed 610 tests with deterministic replays.

## Same-input comparison

Each of 26 saved eleven-room stock-engine inputs ran at injected CPU readings of 10 and 220. They include purchases, a global reset and window transitions. All 572 room-level desired-source comparisons and all 34 native spawn intents matched the v0.2.120 control. At the low CPU reading every intent matched. At the high reading the sole difference was a 133-energy withdrawal by the W7N6 industry courier at tick 588. Its 433-energy legacy job already had a resolved transfer of 300 to that terminal. The previous candidate attempted 300 more. The corrected runtime uses the 133 still due. A separate replay of the candidate main loop with and without console reports produced identical intents and Memory on all 52 input pairs.

The median serialized Memory delta on identical inputs was +56 bytes at low CPU and zero at high CPU. The respective maxima were +175 and +350 bytes. Mean native CPU for the control/candidate pair was 110.42/113.88 and 118.08/122.96 respectively. This comparison includes fresh isolate startup and instrumentation. The long-run CPU figures below measure the colony during normal execution.

## Long stock-engine runs

For the earlier reviewed runtime `22d0946`, the eleven-room footprint ran for 4,500 ticks per world, with two independent runs per build. The tight sponsor ran for 6,000 ticks per build. Every recorded window was contiguous, internal energy transfers balanced at both ends, the scheduled global reset occurred and all bot alert and engine error checks passed.

| Build / run | Local harvest | Remote delivered | Remote crew | Remote net | Region surplus | Upgrade | Construction | Mean CPU | End Memory B | Spawn busy |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| v0.2.120 A | 405,198 | 31,651 | 15,000 | 16,651 | -55,653 | 104,837 | 254,879 | 27.79 | 226,793 | 10.42% |
| v0.2.120 B | 401,802 | 28,842 | 16,300 | 12,542 | -57,432 | 100,389 | 254,320 | 29.61 | 226,708 | 10.42% |
| v0.2.122 A | 403,158 | 28,698 | 16,300 | 12,398 | -53,928 | 106,287 | 248,446 | 30.60 | 226,787 | 10.23% |
| v0.2.122 B | 400,968 | 28,798 | 16,300 | 12,498 | -52,325 | 103,800 | 247,674 | 30.51 | 226,759 | 10.34% |
| v0.2.120 tight | 60,000 | 27,451 | 10,550 | 16,901 | 31,253 | 33,498 | 0 | 4.35 | 25,912 | 12.98% |
| v0.2.122 tight | 60,000 | 27,441 | 10,550 | 16,891 | 31,243 | 33,498 | 0 | 5.27 | 25,901 | 12.98% |

The control's remote net ranged from 12,542 to 16,651 energy. The candidate ranged from 12,398 to 12,498. Each footprint world had two delivering sources. The variation between independent runs of unchanged v0.2.120 prevents a reliable estimate of a production income effect from these four worlds. The controlled withdrawal, settled shipment and same-input replay establish specific behavioral differences.

Both tight sponsors spent their first 600 at tick 922, commissioned the full 2,650 crew at 1,025, received the first delivery at 1,038 and repaid the purchase by 1,472. After the hostile interruption and subsequent replacements, each had spent 10,550. Storage finished at 44,234 on the control and 44,238 on the candidate. The minimum in each was 21,500 against the 20,000 floor.

Mean footprint CPU was 27.79–29.61 on the control and 30.51–30.60 on the candidate. The tight sponsor measured 4.35 and 5.27 respectively. The launcher measurements include concurrent validation load and differences in routes, work and purchases across worlds. All long worlds ended with a full CPU bucket.

## Decision for #112

Collect through the official stop tick and inspect exact coverage. Compare per-source deliveries after replacement and reservation costs across 1,500-tick periods, alongside storage floors, stalled operations, forwarding, spawn occupancy and CPU. Use the corrected shadow affordability calculation when interpreting partially funded quotes in v0.2.120 data. The four-source ceiling remains in force. A fifth/sixth source experiment belongs to the subsequent issue after human review of these funding corrections.


## Reproduction

Use separate checkouts of the control and candidate and fresh disposable directories. The controlled fixtures use the real financial, spawn, terminal and courier entry points. Their checks use settled engine receipts. The long fixtures run the bot's normal tick loop. The wrappers and their reset, threat and storage-loss hooks belong only to the disposable worlds.

```sh
fixture="$candidate/tests/fixtures/economic-obligations.py"
python3 "$base/tools/run-private-world.py" "$server" "$fixture" "$runs/base-boundary" accounting 29440 25
python3 "$candidate/tools/run-private-world.py" "$server" "$fixture" "$runs/new-boundary" accounting 29442 25
ship="$candidate/tests/fixtures/funded-terminal.py"
python3 "$base/tools/run-private-world.py" "$server" "$ship" "$runs/base-shipment" audit 29450 45
python3 "$candidate/tools/run-private-world.py" "$server" "$ship" "$runs/new-shipment" audit 29452 45
python3 "$candidate/tools/check-economic-obligations.py" "$runs/base-boundary" "$runs/new-boundary" --shipments "$runs/base-shipment" "$runs/new-shipment"

# Repeat the following with each checkout and unique output directories / ports.
python3 "$candidate/tools/run-private-world.py" "$server" regional-growth.py "$runs/new-regional" footprint 29444 4500
python3 "$candidate/tools/run-private-world.py" "$server" mine-investment.py "$runs/new-tight" tight 29446 6000
python3 "$candidate/tools/run-private-world.py" "$server" mine-investment.py "$runs/new-reprice" reprice 29448 850

node="$server/resources/node"
"$node" --no-node-snapshot "$candidate/tools/compare-economy-intents.cjs" --funding-audit "$server" "$footprint" "$inputs" "$base" "$candidate" > "$runs/funding.jsonl"
python3 "$candidate/tools/check-economic-obligations.py" "$runs/base-boundary" "$runs/new-boundary" --intent-log "$runs/funding.jsonl"
"$node" --no-node-snapshot "$candidate/tools/compare-economy-intents.cjs" --report-isolation "$server" "$footprint" "$inputs" "$candidate" "$candidate"
```

The `footprint` and `inputs` arguments refer to the preserved full eleven-room world and its serialized engine inputs from the startup-authorization replay. [Capture procedure and fixture provenance](2026-12-23-startup-authorization.md)
