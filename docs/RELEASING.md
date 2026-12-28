# Versioning and release procedure

Every new PR takes the version `MAJOR.MINOR.PR`. For example, PR #123 in the 0.2 series becomes 0.2.123. This applies to game changes, documentation, tooling, release promotions, and back-merges. Published versions and tags keep their original numbers. Memory and planner schemas have their own identifiers.

## Phase releases

The public version is MAJOR.MINOR. The internal runtime, packages, changelog entries and build notes keep MAJOR.MINOR.PR. A development build such as 0.2.152 belongs to v0.2. Never publish a separate GitHub Release for the patch. Keep existing v0.1.0 and v0.2.0 tags and assets unchanged.

| Milestone | Publish | Next dev builds |
| --- | --- | --- |
| [1 · CPU stabilization and diagnostics](https://github.com/azcoigreach/stranger-enclave/milestone/1) | v0.2 | 0.3.PR |
| [2 · Persistent task management](https://github.com/azcoigreach/stranger-enclave/milestone/2) | v0.3 | 0.4.PR |
| [3 · Movement and pathfinding](https://github.com/azcoigreach/stranger-enclave/milestone/3) | v0.4 | 0.5.PR |
| [4 · Colony logistics and economy](https://github.com/azcoigreach/stranger-enclave/milestone/4) | v0.5 | 0.6.PR |
| [5 · Defense and regional coordination](https://github.com/azcoigreach/stranger-enclave/milestone/5) | v0.6 | 0.7.PR |
| [6 · Intelligence and scouting](https://github.com/azcoigreach/stranger-enclave/milestone/6) | v0.7 | 0.8.PR |
| [7 · Construction, roads and growth](https://github.com/azcoigreach/stranger-enclave/milestone/7) | v0.8 | 0.9.PR |

## Open and stamp a PR

1. Track the work in a GitHub issue and commit it in an isolated topic worktree. Add user-visible changes under `Unreleased` in `CHANGELOG.md`.
2. Run `npm run pr:open -- --title "..." --body-file /path/to/pr.md` with authenticated GitHub CLI access. It defaults to targeting `dev`. Pass `--base main` or the release branch for other targets. The command pushes the new topic branch, opens the PR, reads its assigned number, stamps the files, commits the version, and pushes the numbered revision. GitHub assigns the PR number after the initial topic push. Rerunning the command resumes an open PR on the current branch.
3. For a PR opened another way, run `npm run pr:stamp` in its worktree and commit the resulting changes. For a PR targeting dev, the stamper reads the target version and published GitHub Releases. It advances the minor once after publication. Drafts, prereleases and legacy three-part tags do not advance it. Other targets retain the topic series unless explicitly supplied. Finish promotion and publication before opening next-phase work. Restamp stale dev PRs before merging.
4. Review the runtime version, package metadata, both root lockfile entries, changelog section and release notes. The stamper uses pending changelog entries or the PR title and links the PR. Include deployment details, compatibility and limitations where relevant. On a promotion PR, summarize the changes since the last published release in its notes; the publisher uses that file as the release description.
5. Run `npm run validate`. GitHub's **PR build number** check validates the proposed merge against the actual PR number and target version. Merge concurrent PRs into each target in increasing version order. If a newer same-series PR lands first, open a replacement PR for the older work on a fresh branch from the updated target and stamp its newly assigned number.

Enable the local pre-push check once per clone with `git config --local core.hooksPath .githooks` (integrate it with any existing custom hooks). It checks the outgoing commit against open same-repository PRs. Fetch the current base if your clone lacks its commit. The server-side check also covers forks and other clients.

## Review and promote

Integrate normal PRs into `dev`. Cut `release/<version>` from validated dev and target preparation PRs there. For promotion, branch from the validated release tip and open a numbered PR against `main`. For back-merging, branch from published main and open a numbered PR against `dev`. These topic branches carry the new PR metadata while humans review and merge into the shared branches. The release branch name identifies its starting version; the promotion PR supplies the published build number.

## Publication and recovery

1. Record acceptance evidence against each issue, including the approved live CPU comparison for #148. Review the promotion PR and summarize the complete phase in its build notes. Confirm the selected build on main.
2. After all work has been verified, close the matching milestone. Run **Publish release** manually on main and select its number. Ordinary pushes do not publish. The workflow checks the main revision, closed milestone number and title series. It queries GitHub for at least one closed item and zero open items because milestone summary counters can lag. It rechecks open work before publication. An API error stops publication. Keep milestone numbers and title prefixes stable.
3. Verify the immutable two-part tag, build and commit in the notes, ZIP and checksum. If publication left a draft or prerelease, the workflow stops. Check the intended revision, notes and both assets against the validated build. Restore missing assets and publish the verified draft as a stable release, or clear the incomplete draft after review without deleting a tag. Retry only on the same revision. A conflicting tag must stop publication. Never move it. If a published release needs correction, prepare a new minor through review.
4. Back-merge through a reviewed dev PR. Its new PR number becomes the patch in the next series. Check changelog, package and runtime before merging. Release publication never deploys to Screeps.

GitHub must allow the workflow's `contents: write` permission. If publication fails after merge, fix its reported cause and rerun the same workflow/commit; do not retag a different revision. The [GitHub CLI release command](https://cli.github.com/manual/gh_release_create) creates a missing tag at the explicit commit and supports verification of existing tags. See [workflow triggers](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) for push/manual behavior.

Only root JavaScript files are deployed to Screeps. Deploy a compatible set; this workspace synchronizes root edits immediately. Install new dependencies before modules requiring them or use atomic upload where available. Preserve Memory for compatible updates. A code rollback does not reverse prior building demolition, construction, or incompatible memory migrations. Record the release, revision and observed outcome in the tracking issue.

## CPU comparison

Record a CPU comparison in the tracking issue for each phase and for changes to high-frequency work. Keep private replay results separate from official shard observations. A higher GCL can increase the CPU available to the account. Use the actual shard allocation and the owned-room count for each window.

- **Target** is the smaller of the shard allocation and `20 + 10 × owned rooms`. Record GCL, shard, allocation, rooms, creep count, build and tick range. Split comparisons when room count or allocation changes. At 17 rooms with 260 allocated, the budget is 190. The remaining 70 is headroom for growth and bursts.
- **Compare** the same private workload before and after the change. Use the [CPU replay](TESTING.md#whole-bot-cpu-148) and stable operation counts for hot paths. State how often work runs, what invalidates cached results, and how much a failed search can cost. Keep timing controls in `core.config.js`.
- **Verify** at least 1,500 consecutive live ticks for the phase. Report mean, p95, peak, counts above target and allocation, bucket start/minimum/end, pixel spends, alerts and deferred work. Include CPU per room and budget utilization alongside total CPU. Keep resets, raids and other bursts in the total. Compare harvesting, deliveries, replacement coverage, controller progress, construction, scouting and defense.
- **Label the measurement point**. Economic observations precede visuals. End-of-loop samples include visuals and precede engine serialization. Neither gives exact final engine charges when the bucket is capped. Archive [completed CPU windows](CPU_TUNING.md#recover-an-unattended-run-174) and verify continuity before a deployment. For raw tick diagnostics, archive the rolling 100 samples every 50–75 ticks. Do not combine different windows to calculate a percentile. Keep profiling off during normal comparisons. [#174](https://github.com/azcoigreach/stranger-enclave/issues/174) adds unattended retention.
- **Investigate** sustained budget overruns, falling bucket levels without matching pixel spends, growing deferral ages or worse colony outcomes. Record the cause and follow-up issue before treating higher CPU use as an acceptable tradeoff.

### Phase 1 reference

[Official 0.2.173 observations](https://github.com/azcoigreach/stranger-enclave/issues/148#issuecomment-8124086863) covered 17 rooms on shard0 for 1,500 ticks. The mean before visuals was 160.59 CPU, or 9.45 per room and 84.5% of the 190 budget. The bucket started and ended at 10,000 and bottomed at 9,844. A [separate 836-tick check](https://github.com/azcoigreach/stranger-enclave/issues/148#issuecomment-8125219703) including visuals averaged 159.99 with p95 232.07. The [12-room private replay](https://github.com/azcoigreach/stranger-enclave/issues/148#issuecomment-8111468731) averaged 74.79 against 140. Host timings vary.
