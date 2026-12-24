# Economic obligations after PR #119

The control is deployed v0.2.120, merge `3e173e5`. The candidate is v0.2.122, runtime correction `4a8f04a` and version stamp `9746f35`. The five targeted test files with the corrected fixtures produced seven failures and 192 passes against the control. The initial seven failing tests were committed separately in `6172c79`. The candidate passed all 568 repository tests, type and module checks, and both deterministic fixtures in fresh processes.

## Review matrix

| PR #119 discussion | Status and corrective commit | Reproduction and regression evidence | Scope of the evidence |
| --- | --- | --- | --- |
| [Engineer affordability](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093496) | Confirmed, `4a8f04a` | With an independently funded lab and a short mine pledge the old staffing gate assigned zero WORK. The candidate assigned two WORK in the native fixture and built 25 progress. A forwarding provision alone now stops ordinary staffing. The last paid load still targets the lab when a rampart site competes. See `rcl5-economy.test.js`. | Staffing still requires sustainable income. Immediate defense and recovery retain their existing precedence. |
| [Forwarding](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093600) | Confirmed, `4a8f04a` | The old junior capital cap omitted the development buffer. At 103,200 stored, a 100,000 floor, 2,000 development, 1,200 forwarding and a 2,650 mine, the forwarding threshold fell from 104,000 to 102,000. The native snapshot and `investment.test.js` leave exactly 1,200 for forwarding. | Tests the financial allowance. A carrier, safe route, demand and destination space are separate requirements. |
| [Hauler refill](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093710) | Confirmed, `4a8f04a` | A one-energy spawn deficit disabled storage protection for a full mixed load. Two native distributors withdrew 500 total on the control and one on the candidate. With 20 independently free, the test permits 21. `rcl5-economy.test.js` also exercises hostile, downgrade and focused-building exemptions. | Shared reservations cover the current tick. Priority includes eligible spawn, extension and tower deficits. |
| [Delayed spawn replenishment](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093798) | Confirmed, `4a8f04a` | A native 600-energy purchase prematurely increased optional cash by 600. The candidate retained the refill liability across a global reset. A resolved 200-energy direct transfer released exactly 200. Both retained 2,050 of the original 2,650 crew quote. `remote-budget.test.js` checks a rejected request followed by an accepted request and two partial refills. | Storage-backed remote purchases use the observed room pool. A pickup still in transit remains protected until replenishment is visible. |
| [Shadow affordability](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093896) | Confirmed, `4a8f04a` | The full unpaid quote counted as cash. `economy-policy.test.js` checks one prospective source with 100,500 stored, floor 100,000, bill 2,650 and shortfall 2,150. Affordable sources fell from one to zero and return to one with full funding. | A point-in-time advisory estimate. The desired source-equivalent calculation and operational cap remain separate. |
| [Industry pickup ownership](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037093985) | Confirmed, `4a8f04a` | A junior pledge blocked and then erased an assigned storage-energy haul. In the native fixture a courier withdrew zero on the control and 100 on the candidate. `industry.test.js` covers an unstaffed pass, reset, unrelated pickups, partial delivery and terminal target satisfaction. `investment.test.js` covers the competing startup. | Only the outstanding storage leg reserves cash. Delivered and in-flight quantities are reconciled separately. A haul provision does not fund the body of a new courier. |
| [Startup viability](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037094081) | Previously resolved, `ef9750e` in #120 | Both builds refused the newly uneconomic pledge. The 850-tick reprice worlds each revised the 2,650 bill at tick 821, reconciled at 825 with zero spent and later admitted a fresh purchase at 847. The unchanged arbitration tests cover negative yield, excessive payback, promoted reservation owners and actual spawn acceptance. | The reprice fixture deliberately changes one admission. Later independent admissions are allowed. |
| [Deferred project](https://github.com/azcoigreach/stranger-enclave/pull/119#discussion_r5037094213) | Confirmed, `4a8f04a` | The bootstrap planner deleted the project before reaching a placement attempt. In the native backlog case a 5,000-energy extractor provision disappeared on the control and survived on the candidate. `industry.test.js` retains it through CPU deferral, reset and a failed placement, then releases it after successful placement. | The provision covers pending placement. Visible industrial work is budgeted by remaining site progress. |

## Same-input comparison

The replay used 26 saved eleven-room stock-engine inputs, including purchase ticks, global reset and window rotation. Each ran at injected CPU readings of 10 and 220. The audit holds the reporting version constant between builds. All 572 room-level desired-source comparisons matched, as did all 34 spawn intents. The only differing native action was the W7N6 industry courier's withdrawal at tick 588 on its existing 433-energy terminal assignment. Under low CPU use the control authorized 133 and the candidate 300. Under high CPU use the control issued no withdrawal and the candidate authorized 300. Running the candidate main loop with and without the console reports produced identical intents and Memory on all 52 inputs.

Across those inputs, the median serialized Memory delta was zero bytes at both CPU settings. The largest deltas were 126 and 350 bytes. Long-world CPU and Memory below include different colony trajectories and timing on the local host.

## Long stock-engine runs

The eleven-room footprint ran for 4,500 ticks per world, with two independent runs per build. The tight sponsor ran for 6,000 ticks per build. Every recorded window was contiguous, internal energy transfers balanced at both ends, the scheduled global reset occurred and all bot alert and engine error checks passed.

| Build / run | Local harvest | Remote delivered | Remote crew | Remote net | Region surplus | Upgrade | Construction | Mean CPU | End Memory B | Spawn busy |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| v0.2.120 A | 405,198 | 31,651 | 15,000 | 16,651 | -55,653 | 104,837 | 254,879 | 27.79 | 226,793 | 10.42% |
| v0.2.120 B | 401,802 | 28,842 | 16,300 | 12,542 | -57,432 | 100,389 | 254,320 | 29.61 | 226,708 | 10.42% |
| v0.2.122 A | 402,526 | 28,197 | 16,300 | 11,897 | -57,789 | 96,970 | 262,665 | 32.16 | 226,740 | 10.15% |
| v0.2.122 B | 401,886 | 28,842 | 16,300 | 12,542 | -55,246 | 101,194 | 253,698 | 32.11 | 226,885 | 10.29% |
| v0.2.120 tight | 60,000 | 27,451 | 10,550 | 16,901 | 31,253 | 33,498 | 0 | 4.35 | 25,912 | 12.98% |
| v0.2.122 tight | 60,000 | 27,439 | 10,550 | 16,889 | 31,241 | 33,498 | 0 | 5.60 | 25,897 | 12.98% |

The unchanged footprint control differed by 4,109 remote net energy across repeats. The two candidate results differed by 645. One candidate and one control delivered exactly 28,842 for the same 16,300 crew expenditure. All four footprint runs had two delivering sources. This sample cannot establish a systematic increase or decrease in mining income. The one-tick ownership effects in the review matrix can be reproduced from identical inputs. The differing longer trajectories also reflect asynchronous engine timing, movement and crew replacement.

Both tight sponsors spent their first 600 at tick 922, commissioned the full 2,650 crew at 1,025, received the first delivery at 1,038 and repaid the purchase by 1,472. Each interrupted mining during the hostile fixture, subsequently replaced productive crews, spent 10,550 in total and ended with 44,234 banked. The lowest storage balance was 21,500 against the 20,000 floor.

Measured footprint CPU was 27.79–29.61 on the control and 32.11–32.16 on the candidate. The tight sponsor measured 4.35 and 5.60. These local launcher measurements include concurrent validation load and different world states. In the fresh-isolate comparison on identical inputs, mean native CPU was 161.54 and 156.77 at the low injected reading, and 112.35 and 104.65 at the high reading (control and candidate respectively). Those figures include cold startup and reporting. The observations establish neither a fixed production CPU cost nor a throughput gain. All long worlds ended with a full CPU bucket.

## Decision for #112

Collect through the official stop tick and inspect exact coverage. Compare per-source deliveries after replacement and reservation costs across 1,500-tick periods, alongside storage floors, stalled operations, forwarding, spawn occupancy and CPU. Use the corrected shadow affordability calculation when interpreting partially funded quotes in v0.2.120 data. The four-source ceiling remains in force. A fifth/sixth source experiment belongs to the subsequent issue after human review of these funding corrections.


## Reproduction

Use separate checkouts of the control and candidate and fresh disposable directories. The short fixture calls the real financial and spawning coordinators with controlled inputs, then checks native receipts. The long fixtures run the bot's normal tick loop. The wrappers and their reset, threat and storage-loss hooks belong only to the disposable worlds.

```sh
fixture="$candidate/tests/fixtures/economic-obligations.py"
python3 "$base/tools/run-private-world.py" "$server" "$fixture" "$runs/base-boundary" accounting 29440 25
python3 "$candidate/tools/run-private-world.py" "$server" "$fixture" "$runs/new-boundary" accounting 29442 25
python3 "$candidate/tools/check-economic-obligations.py" "$runs/base-boundary" "$runs/new-boundary"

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
