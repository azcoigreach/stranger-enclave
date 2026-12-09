#!/usr/bin/env bash
# Publish committed work, obtain the real PR number and push its version metadata.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
branch=$(git branch --show-current)
case "$branch" in ''|main|dev|release/*) echo 'Use a topic worktree.' >&2; exit 1;; esac
[[ -z "$(git status --porcelain)" ]] || { echo 'Commit your changes before opening the PR.' >&2; exit 1; }
if [[ "$(gh pr view --json state --jq .state 2>/dev/null || true)" != OPEN ]]; then
  git push -u origin "HEAD:refs/heads/$branch"
  gh pr create --base dev "$@"
fi
node tools/pr-version.js ${PR_VERSION_SERIES:+"$PR_VERSION_SERIES"}
version=$(node tools/check-version.js)
git add -- version.js package.json package-lock.json CHANGELOG.md "docs/releases/$version.md"
if ! git diff --cached --quiet; then
  git commit -m "Set PR build version $version (#${version##*.})"
fi
git push origin "HEAD:refs/heads/$branch"
