# Versioning and release procedure

Every new PR takes the version `MAJOR.MINOR.PR`. For example, PR #123 in the 0.2 series becomes 0.2.123. This applies to game changes, documentation, tooling, release promotions, and back-merges. Published versions and tags keep their original numbers. Memory and planner schemas have their own identifiers.

## Open and stamp a PR

1. Track the work in a GitHub issue and commit it in an isolated topic worktree. Add user-visible changes under `Unreleased` in `CHANGELOG.md`.
2. Run `npm run pr:open -- --title "..." --body-file /path/to/pr.md` with authenticated GitHub CLI access. It defaults to targeting `dev`. Pass `--base main` or the release branch for other targets. The command pushes the new topic branch, opens the PR, reads its assigned number, stamps the files, commits the version, and pushes the numbered revision. GitHub assigns the PR number after the initial topic push. Rerunning the command resumes an open PR on the current branch.
3. For a PR opened another way, run `npm run pr:stamp` in its worktree and commit the resulting changes. The stamper preserves the current major/minor series by default. Set `PR_VERSION_SERIES=0.3` for the open command, or run `npm run pr:stamp -- 0.3`, when intentionally starting that series.
4. Review the runtime version, package metadata, both root lockfile entries, changelog section and release notes. The stamper uses pending changelog entries or the PR title and links the PR. Include deployment details, compatibility and limitations where relevant. On a promotion PR, summarize the changes since the last published release in its notes; the publisher uses that file as the release description.
5. Run `npm run validate`. GitHub's **PR build number** check validates the proposed merge against the actual PR number and target version. Merge concurrent PRs into each target in increasing version order. If a newer same-series PR lands first, open a replacement PR for the older work on a fresh branch from the updated target and stamp its newly assigned number.

Enable the local pre-push check once per clone with `git config --local core.hooksPath .githooks` (integrate it with any existing custom hooks). It checks the outgoing commit against open same-repository PRs. Fetch the current base if your clone lacks its commit. The server-side check also covers forks and other clients.

## Review and promote

Integrate normal PRs into `dev`. Cut `release/<version>` from validated dev and target preparation PRs there. For promotion, branch from the validated release tip and open a numbered PR against `main`. For back-merging, branch from published main and open a numbered PR against `dev`. These topic branches carry the new PR metadata while humans review and merge into the shared branches. The release branch name identifies its starting version; the promotion PR supplies the published build number.

## Publication and recovery

The workflow runs only on `main` (push or manual dispatch), with publication dependent on validation. A retry skips an already-published release without moving its tag or replacing its assets. If a tag exists without a release, its commit must match the validated commit; otherwise publication fails rather than attaching mismatched files. Tags are immutable. Fix a published problem with a new version.

GitHub must allow the workflow's `contents: write` permission. If publication fails after merge, fix its reported cause and rerun the same workflow/commit; do not retag a different revision. The [GitHub CLI release command](https://cli.github.com/manual/gh_release_create) creates a missing tag at the explicit commit and supports verification of existing tags. See [workflow triggers](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) for push/manual behavior.

Only root JavaScript files are deployed to Screeps. Deploy a compatible set; this workspace synchronizes root edits immediately. Install new dependencies before modules requiring them or use atomic upload where available. Preserve Memory for compatible updates. A code rollback does not reverse prior building demolition, construction, or incompatible memory migrations. Record the release, revision and observed outcome in the tracking issue.
