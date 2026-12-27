## Change

Describe the problem and resulting behavior. Feature PRs normally target `dev`; release preparation targets `release/<version>`, and release promotions target `main`.

Tracking issue: Refs #…

Version/changelog impact:

## Validation

- `npm run validate` result:
- Regression reproduced or new behavior covered:
- Fixture/expectation changes and why (if any):
- Local-server scenario evidence, or why it is unnecessary for this change:

## Activation

Note any live synchronization, memory migration, or rollback implications. Human review owns approval and merging.

## CPU impact

- Identify work added or removed per tick, per room and per creep. For changes with no runtime impact, say why.
- For hot paths, compare the same workload before and after. Include CPU or operation counts, cache invalidation, retry limits and colony outcomes. Identify any live evidence still needed.
- Link the measurement or tracking issue. See the [CPU comparison procedure](https://github.com/azcoigreach/stranger-enclave/blob/dev/docs/RELEASING.md#cpu-comparison).
