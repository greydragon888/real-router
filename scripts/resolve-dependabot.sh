#!/bin/bash
# Resolve a CONFLICTING Dependabot PR with a rebase + squash, keeping master
# linear (no merge commit — see IMPLEMENTATION_NOTES "Squash-resolve …").
#
# Rebases the PR branch onto origin/master, auto-resolves package.json conflicts
# via scripts/resolve-dep-conflicts.mjs (three ways, key by key: master's changes
# stay, the PR's bumps land, and the newer version wins where both moved one),
# regenerates the lockfile, re-applies the updates the PR's Dependabot commits
# name, each at the version the PR's own lockfile reached, and checks that each
# survived (scripts/dependabot-updates.mjs), validates,
# then STOPS for review and prints the exact force-push + squash-merge commands.
# Nothing destructive (force-push / merge) happens unless you pass --merge.
#
# It works in a worktree of its own, .claude/worktrees/dependabot-<PR> of the
# main checkout, so the checkout it is typed in stays as it was, whether the run
# succeeds or stops. Its `pnpm install` and `pnpm update` run under the
# release-age gate Dependabot built the PR with, the cooldown of the
# workspace's entry in .github/dependabot.yml (scripts/dependabot-release-age.mjs),
# so a transitive dependency published inside the cooldown stays out of the
# lockfile, as it stayed out of Dependabot's. `pnpm dedupe` runs without it:
# under the gate it resolves master's own entries younger than the cooldown to
# older releases, and without it it picks among the versions the lockfile holds.
# A direct dependency the PR's lockfile resolves lower than master's goes back to
# master's release (scripts/lockfile-downgrades.mjs), and one that stays lower
# stops the run.
#
# Three workspaces, three lockfiles: the root's, examples/'s and
# cross-router-bench/'s. Each step runs in the workspace the PR touches;
# the root validates with `pnpm build`, the examples by building every example
# against the npm releases their manifests pin — what someone who copies an
# example gets — and the cross-router bench by an n=1 smoke of its matrix.
#
# Usage:
#   pnpm resolve:dependabot <PR_NUMBER> [--merge]
#   bash scripts/resolve-dependabot.sh <PR_NUMBER> [--merge]
set -euo pipefail

PR=""
DO_MERGE=0
for arg in "$@"; do
  case "$arg" in
    --merge) DO_MERGE=1 ;;
    ''|*[!0-9]*) echo "❌ Expected a numeric PR number, got: $arg" >&2; exit 2 ;;
    *) PR="$arg" ;;
  esac
done
if [ -z "$PR" ]; then
  echo "Usage: pnpm resolve:dependabot <PR_NUMBER> [--merge]" >&2
  exit 2
fi

for tool in gh pnpm node git; do
  command -v "$tool" >/dev/null 2>&1 || { echo "❌ '$tool' is required but not found." >&2; exit 1; }
done

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "=== Resolving Dependabot PR #$PR (rebase + squash) ==="
git fetch origin master

BRANCH="$(gh pr view "$PR" --json headRefName --jq .headRefName)"
[ -n "$BRANCH" ] || { echo "❌ Could not resolve head branch for PR #$PR." >&2; exit 1; }
echo "📦 PR head branch: $BRANCH"

# Guard: only operate on Dependabot branches (#814). The branch name comes from
# `gh pr view` on an arbitrary PR number and is attacker-controlled — git-refs
# permit shell metacharacters (; | & $ ( )), which `dependabot/*` never carries.
# Restricting here both closes the injection vector and refuses a wrong-PR run
# before anything is fetched or checked out.
case "$BRANCH" in
  dependabot/*) ;;
  *) echo "❌ PR #$PR head branch is '$BRANCH', not a dependabot/* branch — refusing." >&2; exit 1 ;;
esac

git fetch origin "$BRANCH"
PR_BASE="$(git merge-base origin/master "origin/$BRANCH")"

# The updates the PR carries, off Dependabot's commit metadata. A bump inside a
# `~` range changes no manifest, so a lockfile rebuilt from the manifests drops
# it: each rebuild below re-applies them, and the run ends by checking them.
UPDATES=()
while IFS= read -r spec; do
  if [ -n "$spec" ]; then UPDATES+=("$spec"); fi
done < <(git log --format=%B "origin/master..origin/$BRANCH" | node "$SCRIPT_DIR/dependabot-updates.mjs")
if [ "${#UPDATES[@]}" -gt 0 ]; then
  echo "📋 The PR's updates: ${UPDATES[*]}"
fi

WT="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.claude/worktrees/dependabot-$PR"
if [ -e "$WT" ]; then
  echo "❌ $WT exists: an earlier run for #$PR stopped there, or is still going." >&2
  echo "   Finish it there, or remove it: git worktree remove --force \"$WT\"" >&2
  exit 1
fi
git worktree add --detach "$WT" "origin/$BRANCH"
stopped_in_worktree() {
  local rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "" >&2
    echo "⚠ Stopped in $WT; the checkout you ran this in is as it was." >&2
    echo "   Inspect it there, or remove it: git worktree remove --force \"$WT\"" >&2
  fi
}
trap stopped_in_worktree EXIT
cd "$WT"
echo "📂 Working in $WT"

# The release-age gate of a workspace, into GATE: Dependabot's arguments.
release_age_gate() {
  local text arg
  text="$(node "$SCRIPT_DIR/dependabot-release-age.mjs" "$1")"
  GATE=()
  while IFS= read -r arg; do GATE+=("$arg"); done <<<"$text"
}

# The PR's own lockfile <path> and its base's, where dependabot-updates.mjs
# reads them: Dependabot rewrites a PR's lockfile when it rebuilds the PR, and
# can leave the metadata at the version it opened the PR with.
PR_LOCK="$(git rev-parse --path-format=absolute --git-path dependabot-pr-lock.yaml)"
BASE_LOCK="$(git rev-parse --path-format=absolute --git-path dependabot-base-lock.yaml)"
pr_lockfiles() {
  git show "origin/$BRANCH:$1" > "$PR_LOCK"
  git show "$PR_BASE:$1" > "$BASE_LOCK"
}

# The PR's updates, each at the version its lockfile <path> reached, into BUILT,
# without those the rebuilt <path> has no place for or is already past.
built_updates() {
  local text spec
  pr_lockfiles "$1"
  text="$(git log --format=%B "origin/master..origin/$BRANCH" |
    node "$SCRIPT_DIR/dependabot-updates.mjs" --pr-lockfile "$PR_LOCK" --base-lockfile "$BASE_LOCK" --rebuilt-lockfile "$1")"
  BUILT=()
  while IFS= read -r spec; do
    if [ -n "$spec" ]; then BUILT+=("$spec"); fi
  done <<<"$text"
}

# Each direct dependency the lockfile of <workspace> resolves lower than
# master's, back at master's release. Under GATE, which takes a version named
# with it whatever its age, and keeps the rest of the tree as Dependabot's.
restore_lowered() {
  local text spec
  text="$(node "$SCRIPT_DIR/lockfile-downgrades.mjs" --restore "$1")"
  [ -n "$text" ] || return 0
  LOWERED=()
  while IFS= read -r spec; do LOWERED+=("$spec"); done <<<"$text"
  echo "⬆ Putting back what the PR lowered in $1: ${LOWERED[*]}"
  pnpm --dir "$1" update -r "${LOWERED[@]}" --no-save "${GATE[@]}"
}

rebase_in_progress() {
  [ -d "$(git rev-parse --git-path rebase-merge 2>/dev/null)" ] || \
  [ -d "$(git rev-parse --git-path rebase-apply 2>/dev/null)" ]
}

echo "🔁 Rebasing $BRANCH onto origin/master ..."
git rebase origin/master || true

while rebase_in_progress; do
  CONFLICTED="$(git diff --name-only --diff-filter=U || true)"
  OTHER="$(echo "$CONFLICTED" | grep -vE '(^|/)package\.json$|^(examples/|cross-router-bench/)?pnpm-lock\.yaml$' || true)"
  if [ -n "$OTHER" ]; then
    echo "❌ Non-dependency conflicts need manual resolution:" >&2
    echo "$OTHER" | sed 's/^/    /' >&2
    echo "   The rebase is left in progress in $WT. Resolve, then \`git rebase --continue\`." >&2
    exit 1
  fi

  echo "🧩 Auto-resolving package.json conflicts (three ways, key by key) ..."
  if ! node "$SCRIPT_DIR/resolve-dep-conflicts.mjs"; then
    echo "❌ Resolver could not safely resolve every conflict (see above)." >&2
    echo "   The rebase is left in progress in $WT for manual resolution." >&2
    exit 1
  fi

  for lock in pnpm-lock.yaml examples/pnpm-lock.yaml cross-router-bench/pnpm-lock.yaml; do
    if grep -qx "$lock" <<<"$CONFLICTED"; then
      echo "🔒 Regenerating $lock from merged manifests ..."
      git checkout origin/master -- "$lock"
      release_age_gate "$(dirname "$lock")"
      pnpm --dir "$(dirname "$lock")" install "${GATE[@]}"
      built_updates "$lock"
      if [ "${#BUILT[@]}" -gt 0 ]; then
        echo "↻ Re-applying the PR's updates in $(dirname "$lock"): ${BUILT[*]}"
        pnpm --dir "$(dirname "$lock")" update -r "${BUILT[@]}" --no-save "${GATE[@]}"
      fi
      pnpm --dir "$(dirname "$lock")" dedupe
    fi
  done

  git add -u  # tracked changes only — never sweep in untracked files
  GIT_EDITOR=true git rebase --continue || true
done

# The workspaces this PR touches: examples/ or cross-router-bench/ when a
# changed path is under it, the root when one is under neither. A Dependabot
# block covers one directory.
CHANGED="$(git diff --name-only origin/master...HEAD)"
if [ -z "$CHANGED" ]; then
  echo "❌ Nothing of PR #$PR is left on top of origin/master: close the PR." >&2
  exit 1
fi
WORKSPACES=""
if grep -qvE '^(examples|cross-router-bench)/' <<<"$CHANGED"; then WORKSPACES="."; fi
if grep -q '^examples/' <<<"$CHANGED"; then WORKSPACES="$WORKSPACES examples"; fi
if grep -q '^cross-router-bench/' <<<"$CHANGED"; then WORKSPACES="$WORKSPACES cross-router-bench"; fi

# The amend below runs the pre-commit hook, and the hook runs the root's tools.
# The reconcile installs the root when the PR touches it; otherwise the root's
# lockfile is master's, and a frozen install puts its tools in the worktree.
case " $WORKSPACES " in
  *" . "*) ;;
  *)
    echo "📦 Installing the root's tools for the hooks ..."
    pnpm install --frozen-lockfile
    ;;
esac

# Normalize each lockfile to the final rebased manifests (covers clean-rebase case
# and any residual dedupe), folding the result into the (single) dep-bump commit.
for dir in $WORKSPACES; do
  echo "🔒 Reconciling the lockfile in $dir ..."
  release_age_gate "$dir"
  pnpm --dir "$dir" install "${GATE[@]}"
  restore_lowered "$dir"
  pnpm --dir "$dir" dedupe
done
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  git add -u  # tracked changes only — never sweep in untracked files
  git commit --amend --no-edit >/dev/null
fi

for dir in $WORKSPACES; do
  echo "✅ Verifying dedupe in $dir ..."
  pnpm --dir "$dir" dedupe --check
done
echo "✅ Verifying that no direct dependency went lower ..."
node "$SCRIPT_DIR/lockfile-downgrades.mjs"
if [ "${#UPDATES[@]}" -gt 0 ]; then
  for dir in $WORKSPACES; do
    echo "✅ Verifying the PR's updates in $dir ..."
    pr_lockfiles "$dir/pnpm-lock.yaml"
    git log --format=%B "origin/master..origin/$BRANCH" |
      node "$SCRIPT_DIR/dependabot-updates.mjs" --pr-lockfile "$PR_LOCK" --base-lockfile "$BASE_LOCK" --check "$dir/pnpm-lock.yaml"
  done
fi

for dir in $WORKSPACES; do
  case "$dir" in
    examples)
      echo "🏗️  Validating (every example against the npm releases) ..."
      pnpm --dir examples -r --no-bail run --if-present build
      ;;
    cross-router-bench)
      # Builds and drives every app once, and writes nothing to results/.
      echo "🏗️  Validating (an n=1 smoke of the cross-router matrix) ..."
      pnpm --dir cross-router-bench exec playwright install chromium
      (cd cross-router-bench && BENCH_SMOKE=1 node run-all.mjs 1)
      ;;
    *)
      echo "🏗️  Validating (pnpm build) ..."
      pnpm build
      ;;
  esac
done

echo
echo "=== Resolved. Version changes vs origin/master: ==="
git diff origin/master -- '**/package.json' | grep -E '^[+-]\s+"' | grep -vE '^[+-]{3}' || echo "  (none)"
echo

# Printed as copy-paste hints in the review path below; in --merge they're run
# directly with quoted args, never via eval (#814). The resolved commit is the
# worktree's detached HEAD, so the push names the PR's branch on the remote.
PUSH_CMD="git -C \"$WT\" push --force-with-lease origin \"HEAD:refs/heads/$BRANCH\""
MERGE_CMD="gh pr merge $PR --squash --delete-branch"
REMOVE_CMD="git worktree remove --force \"$WT\""

if [ "$DO_MERGE" -eq 1 ]; then
  echo "🚀 --merge: force-pushing and squash-merging ..."
  git push --force-with-lease origin "HEAD:refs/heads/$BRANCH"
  gh pr merge "$PR" --squash --delete-branch
  git worktree remove --force "$WT"
  echo "✅ PR #$PR squash-merged."
else
  echo "🛑 Stopping for review (no force-push, no merge)."
  echo "   Inspect the rebased commit in $WT, then run:"
  echo "     $PUSH_CMD"
  echo "     $MERGE_CMD"
  echo "     $REMOVE_CMD"
fi
